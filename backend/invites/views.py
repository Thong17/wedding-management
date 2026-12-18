import logging
import re
import secrets
from datetime import timedelta

from django.core.files.base import ContentFile
from django.db import transaction
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.text import slugify
from rest_framework import status
from rest_framework.exceptions import ValidationError
from rest_framework.parsers import MultiPartParser
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle
from rest_framework.views import APIView

from accounts.uploads import ImageError, audio_extension, image_extension, strip_image_metadata
from events import access
from events.models import Event, Permission

from accounts.alerts import security_alert
from events.invite_qr import is_valid_khqr

from . import bank_qr
from .config import (
    LANGUAGES, bank_qr_ids_in, bank_qrs_of, clean_config, default_config, file_ids_in, legacy_bank_images_in, upgrade,
)
from .models import BankQr, EInvite, InviteImage
from .openings import openings_for, usable_opening_ids
from .svg import MAX_BYTES_WITH_PICTURE as MAX_SVG_UPLOAD_BYTES, SvgError, sanitize_svg

logger = logging.getLogger(__name__)

IMAGE_MAX_BYTES = 5 * 1024 * 1024
AUDIO_MAX_BYTES = 12 * 1024 * 1024
# Files (pictures and songs) per invite, used or not (uploads not yet saved into the design count too).
MAX_IMAGES = 40
# Unused pictures are removed once this old (younger ones may belong to a design not saved yet).
UNUSED_IMAGE_GRACE = timedelta(days=1)
SLUG_PATTERN = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
RESERVED_SLUGS = {"admin", "api", "media", "static", "new", "preview", "e-invite", "invite"}


def _event_for_editing(request, event_pk):
    event = get_object_or_404(Event, pk=event_pk)
    access.require(request.user, event, permission=Permission.INVITE_EDIT)
    return event


def _image_urls(request, invite, ids=None):
    images = invite.images.all() if ids is None else invite.images.filter(id__in=ids)
    return {str(img.id): request.build_absolute_uri(img.file.url) for img in images}


def _bank_qr_files(request, invite, ids=None):
    """Protected bank QR codes, id → {"url": their checked link, "account_name": from the KHQR}."""
    qrs = invite.bank_qr_files.all() if ids is None else invite.bank_qr_files.filter(id__in=ids)
    return {str(qr.id): {"url": bank_qr.signed_url(request, qr), "account_name": bank_qr.account_name(qr.payload)} for qr in qrs}


def _clean(invite, data, event):
    """`clean_config` with this invite's uploads: its pictures, its protected bank QR codes, and the pictures
    already in use as (older, unprotected) bank QR codes, which may stay."""
    files = dict(invite.images.values_list("id", "kind")) if invite.pk else {}
    bank_qr_ids = set(invite.bank_qr_files.values_list("id", flat=True)) if invite.pk else set()
    legacy = legacy_bank_images_in(invite.draft) | legacy_bank_images_in(invite.published) if invite.pk else set()
    openings = usable_opening_ids(invite.draft, invite.published) if invite.pk else usable_opening_ids()
    return clean_config(data, files, event, bank_qr_ids, legacy, openings)


def _ornaments(invite, ids=None):
    """The invite's SVG drawings as markup, id → SVG text: the page builds the mirrored corners from it
    and keeps it with the offline copy of the invitation (no second download, no cross-origin request)."""
    files = invite.images.filter(kind=InviteImage.Kind.SVG)
    if ids is not None:
        files = files.filter(id__in=ids)
    markup = {}
    for svg in files:
        # A file missing from storage (or unreadable) is left out: the page then draws that piece as design A,
        # rather than the whole invitation failing.
        try:
            with svg.file.open("rb") as f:
                markup[str(svg.id)] = f.read().decode("utf-8")
        except (OSError, UnicodeDecodeError):
            logger.warning("Invite %s: SVG drawing %s could not be read", invite.id, svg.id)
    return markup


def _editor_payload(request, event, invite):
    """What the editor needs: the draft, its status and the invite's pictures."""
    can_manage_bank_qrs = access.has_full_access(request.user, event)
    if invite is None:
        return {
            "slug": None, "status": "draft", "has_changes": False, "published_at": None, "revision": 0,
            "draft": default_config(event), "images": {}, "ornaments": {}, "bank_qr_files": {},
            "bank_qrs_locked": True, "can_manage_bank_qrs": can_manage_bank_qrs, "openings": {},
        }
    return {
        "bank_qrs_locked": invite.bank_qrs_locked,
        "can_manage_bank_qrs": can_manage_bank_qrs,
        "slug": invite.slug,
        "status": invite.status,
        "has_changes": invite.has_changes,
        "published_at": invite.published_at,
        "revision": invite.revision,
        "draft": upgrade(invite.draft),
        "images": _image_urls(request, invite),
        "bank_qr_files": _bank_qr_files(request, invite),
        # Only the drawings the draft or the published design use (each can carry a picture of up to 1 MB).
        "ornaments": _ornaments(invite, file_ids_in(invite.draft) | file_ids_in(invite.published)),
        # The library opening animations the draft or the published design use (even ones no longer offered).
        "openings": openings_for(request, invite.draft, invite.published),
    }


def _clean_slug(value, invite):
    slug = (value or "").strip().lower()
    if not SLUG_PATTERN.match(slug) or not 3 <= len(slug) <= 60:
        raise ValidationError({"slug": "Use 3–60 lower-case letters, numbers and dashes, e.g. sokha-dara."})
    if slug in RESERVED_SLUGS:
        raise ValidationError({"slug": "That link is reserved. Choose another."})
    if EInvite.objects.filter(slug=slug).exclude(pk=invite.pk if invite else None).exists():
        raise ValidationError({"slug": "That link is already taken. Choose another."})
    return slug


def _new_slug(config):
    """From the couple's names (Latin letters only, so the English ones first) plus a random tail,
    e.g. sokha-dara-7k2p."""
    text = upgrade(config).get("content", {}).get("text", {})
    base = ""
    for lang in ("en", *LANGUAGES):
        words = text.get(lang) or {}
        base = slugify(f"{words.get('partner1', '')} {words.get('partner2', '')}")[:40].strip("-")
        if base:
            break
    base = base or "wedding"
    while True:
        slug = f"{base}-{secrets.token_hex(2)}"
        if not EInvite.objects.filter(slug=slug).exists():
            return slug


def _remove_unused_images(invite):
    """Delete pictures neither the draft nor the published design uses, past the grace period."""
    used = file_ids_in(invite.draft) | file_ids_in(invite.published)
    old = timezone.now() - UNUSED_IMAGE_GRACE
    stale = invite.images.exclude(id__in=used).filter(created_at__lt=old)
    used_qrs = bank_qr_ids_in(invite.draft) | bank_qr_ids_in(invite.published)
    stale_qrs = invite.bank_qr_files.exclude(id__in=used_qrs).filter(created_at__lt=old)
    for upload in [*stale, *stale_qrs]:
        upload.delete()  # the file goes too (models._delete_image_file)


def _check_revision(request, invite):
    """The editor must send the revision it loaded; someone else saved meanwhile → 409 with theirs."""
    sent = request.data.get("revision")
    current = invite.revision if invite else 0
    if sent != current:
        return Response(
            {"detail": "Someone else changed this invitation.", "current": None},
            status=status.HTTP_409_CONFLICT,
        )
    return None


def _bank_qrs_locked_for(user, event, invite):
    """The invite's bank QR codes are locked and this user isn't the event's owner."""
    return invite is not None and invite.bank_qrs_locked and not access.has_full_access(user, event)


def _bank_qrs_locked_response(detail):
    return Response({"detail": detail, "code": "bank_qrs_locked"}, status=status.HTTP_403_FORBIDDEN)


class InviteView(APIView):
    """GET → the editor's view of the event's invite (defaults if none yet).
    PUT {"draft", "slug"?, "revision"} → save the draft. Guests see nothing of it until it is published."""

    def get(self, request, event_pk):
        event = _event_for_editing(request, event_pk)
        invite = EInvite.objects.filter(event=event).first()
        return Response(_editor_payload(request, event, invite))

    @transaction.atomic
    def put(self, request, event_pk):
        event = _event_for_editing(request, event_pk)
        invite = EInvite.objects.select_for_update().filter(event=event).first()
        conflict = _check_revision(request, invite)
        if conflict:
            conflict.data["current"] = _editor_payload(request, event, invite)
            return conflict
        if invite is None:
            invite = EInvite(event=event)
        draft = _clean(invite, request.data.get("draft"), event)
        # A new invite (not stored yet) starts locked, with no bank QR codes to keep.
        if _bank_qrs_locked_for(request.user, event, invite) and bank_qrs_of(draft) != bank_qrs_of(invite.draft if invite.pk else None):
            return _bank_qrs_locked_response("The bank QR codes are locked by the event's owner.")
        invite.draft = draft
        if request.data.get("slug"):
            invite.slug = _clean_slug(request.data["slug"], invite)
        invite.revision += 1
        invite.updated_by = request.user
        invite.save()
        _remove_unused_images(invite)
        return Response(_editor_payload(request, event, invite))


class InvitePublishView(APIView):
    """POST {"revision"} → make the saved draft what guests see (choosing the link the first time)."""

    @transaction.atomic
    def post(self, request, event_pk):
        event = _event_for_editing(request, event_pk)
        invite = EInvite.objects.select_for_update().filter(event=event).first()
        if invite is None:
            raise ValidationError({"detail": "Save the invitation before publishing it."})
        conflict = _check_revision(request, invite)
        if conflict:
            conflict.data["current"] = _editor_payload(request, event, invite)
            return conflict
        # Bank QR changes not published yet (made by the owner, or before the lock was turned on) go live
        # only when the owner publishes them.
        if (
            _bank_qrs_locked_for(request.user, event, invite)
            and invite.published is not None
            and bank_qrs_of(invite.draft) != bank_qrs_of(invite.published)
        ):
            return _bank_qrs_locked_response("The bank QR codes have changed: only the event's owner can publish that.")
        if not invite.slug:
            invite.slug = _new_slug(invite.draft)
        invite.published = invite.draft
        invite.published_at = timezone.now()
        invite.revision += 1
        invite.updated_by = request.user
        invite.save()
        _remove_unused_images(invite)
        return Response(_editor_payload(request, event, invite))


class InviteUnpublishView(APIView):
    """POST → take the public page down. The draft and the link are kept for publishing again."""

    @transaction.atomic
    def post(self, request, event_pk):
        event = _event_for_editing(request, event_pk)
        invite = get_object_or_404(EInvite.objects.select_for_update(), event=event)
        invite.published = None
        invite.published_at = None
        invite.revision += 1
        invite.updated_by = request.user
        invite.save()
        return Response(_editor_payload(request, event, invite))


class InviteBankQrLockView(APIView):
    """POST {"locked": bool} → lock or unlock the bank QR codes (event owners only). The design is unchanged."""

    @transaction.atomic
    def post(self, request, event_pk):
        event = _event_for_editing(request, event_pk)
        access.require(request.user, event, full=True)
        locked = request.data.get("locked")
        if not isinstance(locked, bool):
            raise ValidationError({"locked": "Must be true or false."})
        invite, _ = EInvite.objects.select_for_update().get_or_create(event=event, defaults={"draft": default_config(event)})
        invite.bank_qrs_locked = locked
        invite.save(update_fields=["bank_qrs_locked", "updated_at"])
        return Response(_editor_payload(request, event, invite))


def _store_upload(request, event, upload, ext, kind, field):
    """Keep an uploaded file for the event's invite (creating the invite if needed) → 201 {"id", "url"}."""
    invite, _ = EInvite.objects.select_for_update().get_or_create(event=event, defaults={"draft": default_config(event)})
    _remove_unused_images(invite)
    if invite.images.count() + invite.bank_qr_files.count() >= MAX_IMAGES:
        raise ValidationError({field: f"This invitation already has {MAX_IMAGES} files. Remove some first."})
    stored = InviteImage(invite=invite, kind=kind)
    stored.file.save(f"{kind}.{ext}", upload, save=False)
    stored.save()
    return Response({"id": stored.id, "url": request.build_absolute_uri(stored.file.url)}, status=status.HTTP_201_CREATED)


class InviteImageView(APIView):
    """POST multipart {"image"} → {"id", "url"}. JPEG, PNG, WebP or GIF up to 5 MB, judged by content."""

    parser_classes = [MultiPartParser]

    @transaction.atomic
    def post(self, request, event_pk):
        event = _event_for_editing(request, event_pk)
        upload = request.FILES.get("image")
        if upload is None:
            raise ValidationError({"image": "Choose a picture."})
        if upload.size > IMAGE_MAX_BYTES:
            raise ValidationError({"image": "The picture must be 5 MB or smaller."})
        ext = image_extension(upload)
        if ext is None:
            raise ValidationError({"image": "Upload a JPEG, PNG, WebP or GIF picture."})
        # Public once stored: kept without its EXIF (GPS, camera) and other metadata.
        try:
            clean = strip_image_metadata(upload.read(), ext)
        except ImageError:
            raise ValidationError({"image": "This picture could not be read. Try another one."}) from None
        return _store_upload(request, event, ContentFile(clean), ext, InviteImage.Kind.IMAGE, "image")


class InviteOrnamentView(APIView):
    """POST multipart {"svg"} → {"id", "url", "markup"}: an SVG drawing for the Custom frame design (a corner,
    the top ornament or a divider). Kept as rebuilt by invites.svg (drawing elements only, up to 100 KB)."""

    parser_classes = [MultiPartParser]

    @transaction.atomic
    def post(self, request, event_pk):
        event = _event_for_editing(request, event_pk)
        upload = request.FILES.get("svg")
        if upload is None:
            raise ValidationError({"svg": "Choose an SVG file."})
        if upload.size > MAX_SVG_UPLOAD_BYTES:  # before reading it into memory
            raise ValidationError({"svg": "The file is too large. Use an SVG up to 100 KB, or a smaller picture."})
        try:
            markup = sanitize_svg(upload.read())
        except SvgError as e:
            raise ValidationError({"svg": str(e)}) from None
        response = _store_upload(request, event, ContentFile(markup.encode("utf-8")), "svg", InviteImage.Kind.SVG, "svg")
        response.data["markup"] = markup
        return response


class InviteAudioView(APIView):
    """POST multipart {"audio"} → {"id", "url"}: background music. MP3, M4A/AAC, OGG or WAV up to 12 MB,
    judged by content."""

    parser_classes = [MultiPartParser]

    @transaction.atomic
    def post(self, request, event_pk):
        event = _event_for_editing(request, event_pk)
        upload = request.FILES.get("audio")
        if upload is None:
            raise ValidationError({"audio": "Choose a song."})
        if upload.size > AUDIO_MAX_BYTES:
            raise ValidationError({"audio": "The song must be 12 MB or smaller."})
        ext = audio_extension(upload)
        if ext is None:
            raise ValidationError({"audio": "Upload an MP3, M4A, OGG or WAV file."})
        return _store_upload(request, event, upload, ext, InviteImage.Kind.AUDIO, "audio")


class BankQrUploadView(APIView):
    """POST multipart {"image", "payload"} → {"id", "url", "account_name"}: a bank QR code for gifts, protected.

    `payload` is the KHQR text the browser read from the picture; its checksum must be right. The picture
    (checked and stripped of metadata like any other) goes to the private storage, and the record keeps the
    text, the file's hash and a seal over both, so GET /api/bank-qrs/<token>/ can tell if either changes.
    """

    parser_classes = [MultiPartParser]

    @transaction.atomic
    def post(self, request, event_pk):
        event = _event_for_editing(request, event_pk)
        invite, _ = EInvite.objects.select_for_update().get_or_create(event=event, defaults={"draft": default_config(event)})
        if _bank_qrs_locked_for(request.user, event, invite):
            return _bank_qrs_locked_response("The bank QR codes are locked by the event's owner.")
        upload = request.FILES.get("image")
        if upload is None:
            raise ValidationError({"image": "Choose a picture of the bank QR code."})
        if upload.size > IMAGE_MAX_BYTES:
            raise ValidationError({"image": "The picture must be 5 MB or smaller."})
        ext = image_extension(upload)
        if ext is None:
            raise ValidationError({"image": "Upload a JPEG, PNG, WebP or GIF picture."})
        payload = str(request.data.get("payload") or "").strip()
        if len(payload) > BankQr._meta.get_field("payload").max_length or not is_valid_khqr(payload):
            raise ValidationError({"payload": "This isn't a bank KHQR code (or it couldn't be read). Use the QR code from your banking app."})
        try:
            data = strip_image_metadata(upload.read(), ext)
        except ImageError:
            raise ValidationError({"image": "This picture could not be read. Try another one."}) from None
        _remove_unused_images(invite)
        if invite.images.count() + invite.bank_qr_files.count() >= MAX_IMAGES:
            raise ValidationError({"image": f"This invitation already has {MAX_IMAGES} files. Remove some first."})
        qr = BankQr(invite=invite, payload=payload, sha256=bank_qr.sha256_of(data))
        qr.file.save(f"bank-qr.{ext}", ContentFile(data), save=False)
        qr.save()  # the id is part of the seal
        qr.seal = bank_qr.seal_of(qr)
        qr.save(update_fields=["seal"])
        return Response(
            {"id": qr.id, "url": bank_qr.signed_url(request, qr), "account_name": bank_qr.account_name(payload)},
            status=status.HTTP_201_CREATED,
        )


class BankQrFileThrottle(AnonRateThrottle):
    rate = "300/minute"


# Bank QR pictures as served: their type from the stored extension, and, opened on their own, unable to run
# or load anything (as Caddy serves the other uploads).
_BANK_QR_TYPES = {"jpg": "image/jpeg", "png": "image/png", "webp": "image/webp", "gif": "image/gif"}


class BankQrFileView(APIView):
    """GET → a protected bank QR picture, for anyone with its link (no login), checked on every request.

    The bytes are sent only if the stored file still has the hash taken at upload and the record still
    carries its seal. Otherwise 409 "Invalid QR code", and a security alert (log, and Telegram when set up):
    a guest is never shown a code that was swapped.
    """

    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [BankQrFileThrottle]

    def get(self, request, token):
        qr_id = bank_qr.qr_id_from_token(token)
        qr = BankQr.objects.select_related("invite").filter(id=qr_id).first() if qr_id else None
        if qr is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        data = bank_qr.verify(qr)
        if data is None:
            security_alert(
                f"bank-qr:{qr.id}",
                f"Bank QR code {qr.id} of event {qr.invite.event_id} (invitation {qr.invite.slug or 'not published'}) "
                f"failed its check and was not shown: {bank_qr.failure_reason(qr)}.",
            )
            return Response({"detail": "Invalid QR code.", "code": "bank_qr_invalid"}, status=status.HTTP_409_CONFLICT)
        etag = f'"{qr.sha256}"'
        # The picture's own type on the 304 too: Django's default (text/html) with nosniff makes browsers
        # block the image when the page is on another origin (Chrome's opaque response blocking).
        content_type = _BANK_QR_TYPES.get(qr.file.name.rsplit(".", 1)[-1].lower(), "application/octet-stream")
        if etag in request.headers.get("If-None-Match", ""):
            response = HttpResponse(status=status.HTTP_304_NOT_MODIFIED, content_type=content_type)
        else:
            response = HttpResponse(data, content_type=content_type)
        response["ETag"] = etag
        # Checked again on every view (a 304 when unchanged), so a swap reaches no one.
        response["Cache-Control"] = "no-cache"
        response["X-Content-Type-Options"] = "nosniff"
        response["Content-Security-Policy"] = "default-src 'none'; style-src 'unsafe-inline'; sandbox"
        return response


class PublicInviteThrottle(AnonRateThrottle):
    rate = "120/minute"


class PublicInviteView(APIView):
    """GET → a published invitation, for anyone with the link (no login).

    Only the published design (in today's shape: fields older designs had are dropped), the files it
    uses, and the event's date and venue (`event`) for the card. Nothing else about the event, its
    guests or its client.
    """

    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [PublicInviteThrottle]

    def get(self, request, slug):
        # A deleted event's invitation is gone too (its link shows "not found").
        invite = EInvite.objects.select_related("event").filter(
            slug=slug, published__isnull=False, event__is_deleted=False
        ).first()
        if invite is None:
            return Response({"detail": "Invitation not found."}, status=status.HTTP_404_NOT_FOUND)
        try:
            config = clean_config(
                invite.published, dict(invite.images.values_list("id", "kind")), invite.event,
                set(invite.bank_qr_files.values_list("id", flat=True)), legacy_bank_images_in(invite.published),
                usable_opening_ids(invite.published),
            )
        except ValidationError:  # stored before a rule tightened: show it as it was
            config = upgrade(invite.published)
        response = Response({
            **config,
            "event": {"date": invite.event.date.isoformat(), "venue": invite.event.venue},
            "images": _image_urls(request, invite, file_ids_in(config)),
            "bank_qr_files": _bank_qr_files(request, invite, bank_qr_ids_in(config)),
            "ornaments": _ornaments(invite, file_ids_in(config)),
            # A library opening animation (style "sequence"): its frames and end scene, else null.
            "opening": openings_for(request, config).get(str(config["animation"].get("sequence"))) if config["animation"].get("style") == "sequence" else None,
        })
        # Browsers may reuse it briefly (the page's early request and the app's share one download) and
        # show a stale copy while fetching a fresh one; a republish reaches guests within a minute.
        response["Cache-Control"] = "public, max-age=60, stale-while-revalidate=600"
        return response
