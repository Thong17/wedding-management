"""The invitation's functions (its design's `features`, see invites/config.py): what guests send, and the
organizer's view of it.

Public (no login, anyone with the invitation's link; each only while the published invitation has that
function switched on, else 404):
    POST /api/public/invites/<slug>/rsvp/              {name, count, token?} → {token, name, count}
    GET  /api/public/invites/<slug>/wishes/?before=<id> approved wishes, newest first
    POST /api/public/invites/<slug>/wishes/            {name, body} → a wish waiting for approval
    GET  /api/public/invites/<slug>/photos/?before=<id> approved photos, newest first
    POST /api/public/invites/<slug>/photos/            multipart {original, display, thumb?, blur?, name, width, height}
                                                       → the photo with its key (kept by the guest's browser)
    POST /api/public/invites/<slug>/photos/mine/       {photos: [{id, token}]} → the guest's own photos, waiting
                                                       or approved (those still there)
    DELETE /api/public/invites/<slug>/photos/<id>/     {token} → the guest deletes their own photo

The organizer's (whoever may design the invitation):
    GET    /api/events/<pk>/invite/rsvps/              replies and their totals
    DELETE /api/events/<pk>/invite/rsvps/<id>/
    GET    /api/events/<pk>/invite/wishes/             every wish, waiting or approved
    PATCH  /api/events/<pk>/invite/wishes/<id>/        {approved}
    DELETE /api/events/<pk>/invite/wishes/<id>/
    GET    /api/events/<pk>/invite/photos/             every photo
    PATCH  /api/events/<pk>/invite/photos/<id>/        {approved}
    DELETE /api/events/<pk>/invite/photos/<id>/
    GET    /api/events/<pk>/invite/photos/<id>/original/  the photo as taken (a download)

Many guests at a wedding share the venue's Wi-Fi (one address), so the throttles are generous; the caps per
invitation keep a flood from filling the storage.
"""

import base64
import binascii
import uuid

from django.db import transaction
from django.db.models import Count, Q, Sum
from django.http import FileResponse
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.parsers import JSONParser, MultiPartParser
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle
from rest_framework.views import APIView

from accounts.uploads import image_extension

from .config import feature_on
from .models import EInvite, InvitePhoto, InviteRsvp, InviteWish
from .richtext import clean_wish
from .views import _event_for_editing

MAX_COUNT = 10
WISHES_PAGE = 20
PHOTOS_PAGE = 24
# Per invitation, waiting or approved (the organizer removing some makes room again).
MAX_WISHES = 1000
MAX_PHOTOS = 300
# The photo as taken: room for a full-resolution photo from the newest phones (a 48 MP JPEG is about 10–15 MB).
ORIGINAL_MAX_BYTES = 25 * 1024 * 1024
# The copy guests see, drawn in the guest's browser (at most 2048 px; WebP, or JPEG where it can't make WebP).
DISPLAY_MAX_BYTES = int(1.5 * 1024 * 1024)
DISPLAY_TYPES = ("webp", "jpg")
# The grid's copy (at most 640 px), and the tiny one shown blurred meanwhile (a data: URL).
THUMB_MAX_BYTES = 300 * 1024
BLUR_MAX_CHARS = 2000
BLUR_PREFIXES = ("data:image/webp;base64,", "data:image/jpeg;base64,")
# HEIC/HEIF and AVIF (an ISO media file, "ftyp" then its brand), which iPhones and newer Android phones take.
HEIF_BRANDS = {
    b"heic": "heic", b"heix": "heic", b"hevc": "heic", b"heim": "heic", b"heis": "heic",
    b"mif1": "heif", b"msf1": "heif", b"avif": "avif", b"avis": "avif",
}
ORIGINAL_TYPES = {"jpg": "image/jpeg", "png": "image/png", "webp": "image/webp", "heic": "image/heic", "heif": "image/heif", "avif": "image/avif"}


class GuestPostThrottle(AnonRateThrottle):
    scope = "invite_guest_post"
    rate = "120/hour"


class GuestPhotoThrottle(AnonRateThrottle):
    scope = "invite_guest_photo"
    rate = "200/hour"


class GuestListThrottle(AnonRateThrottle):
    scope = "invite_guest_list"
    rate = "240/minute"


def _published(slug, feature):
    """The published invitation with function `feature` switched on, else 404."""
    invite = EInvite.objects.filter(slug=slug, published__isnull=False, event__is_deleted=False).first()
    if invite is None or not feature_on(invite.published, feature):
        raise NotFound("Not found.")
    return invite


def _name(value, most):
    if value in (None, ""):
        return ""
    if not isinstance(value, str):
        raise ValidationError({"name": "Must be text."})
    value = " ".join(value.split())
    if len(value) > most:
        raise ValidationError({"name": f"At most {most} characters."})
    return value


def _before(request):
    value = request.query_params.get("before")
    if value in (None, ""):
        return None
    try:
        return int(value)
    except ValueError:
        raise ValidationError({"before": "Must be a number."}) from None


def _wish(wish):
    return {"id": wish.id, "name": wish.name, "body": wish.body, "created_at": wish.created_at.isoformat()}


def _photo(request, photo):
    return {
        "id": photo.id, "name": photo.name, "url": request.build_absolute_uri(photo.display.url),
        "thumb": request.build_absolute_uri((photo.thumb or photo.display).url), "blur": photo.blur,
        "width": photo.width, "height": photo.height, "created_at": photo.created_at.isoformat(),
    }


def _own_photo(request, photo):
    """A photo as its sender sees it: whether it waits for approval."""
    return {**_photo(request, photo), "approved": photo.approved}


def _token(value):
    try:
        return uuid.UUID(str(value))
    except ValueError:
        return None


class _Public(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def get_throttles(self):
        if self.request.method == "GET":
            return [GuestListThrottle()]
        return [GuestPhotoThrottle() if getattr(self, "photos", False) else GuestPostThrottle()]


class PublicRsvpView(_Public):
    parser_classes = [JSONParser]

    @transaction.atomic
    def post(self, request, slug):
        invite = _published(slug, "rsvp")
        name = _name(request.data.get("name"), 100)
        count = request.data.get("count")
        if isinstance(count, bool) or not isinstance(count, int) or not 0 <= count <= MAX_COUNT:
            raise ValidationError({"count": f"A number from 0 to {MAX_COUNT}."})
        reply = None
        token = request.data.get("token")
        if token:
            try:
                reply = InviteRsvp.objects.select_for_update().filter(invite=invite, token=uuid.UUID(str(token))).first()
            except ValueError:
                reply = None
        if reply is None:
            reply = InviteRsvp(invite=invite)
        reply.name, reply.count = name, count
        reply.save()
        return Response({"token": str(reply.token), "name": reply.name, "count": reply.count})


class PublicWishesView(_Public):
    parser_classes = [JSONParser]

    def get(self, request, slug):
        invite = _published(slug, "wishes")
        wishes = invite.wishes.filter(approved=True)
        before = _before(request)
        if before is not None:
            wishes = wishes.filter(id__lt=before)
        page = list(wishes.order_by("-id")[: WISHES_PAGE + 1])
        return Response({"results": [_wish(w) for w in page[:WISHES_PAGE]], "more": len(page) > WISHES_PAGE})

    @transaction.atomic
    def post(self, request, slug):
        invite = _published(slug, "wishes")
        name = _name(request.data.get("name"), 60)
        body = clean_wish(request.data.get("body"))
        if invite.wishes.count() >= MAX_WISHES:
            raise ValidationError({"body": "This invitation can't take more wishes."})
        InviteWish.objects.create(invite=invite, name=name, body=body)
        return Response({"ok": True}, status=status.HTTP_201_CREATED)


def _original_ext(upload):
    """The original's type, by content: JPEG, PNG or WebP (accounts.uploads), or HEIC/HEIF/AVIF; else None."""
    ext = image_extension(upload)
    if ext in ("jpg", "png", "webp"):
        return ext
    head = upload.read(12)
    upload.seek(0)
    if head[4:8] == b"ftyp":
        return HEIF_BRANDS.get(head[8:12])
    return None


def _base64(value):
    try:
        base64.b64decode(value, validate=True)
        return True
    except (binascii.Error, ValueError):
        return False


def _dimension(value):
    try:
        number = int(value)
    except (TypeError, ValueError):
        return 0
    return number if 0 < number <= 4096 else 0


class PublicPhotosView(_Public):
    photos = True
    parser_classes = [MultiPartParser]

    def get(self, request, slug):
        invite = _published(slug, "photos")
        photos = invite.guest_photos.filter(approved=True)
        before = _before(request)
        if before is not None:
            photos = photos.filter(id__lt=before)
        page = list(photos.order_by("-id")[: PHOTOS_PAGE + 1])
        return Response({"results": [_photo(request, p) for p in page[:PHOTOS_PAGE]], "more": len(page) > PHOTOS_PAGE})

    @transaction.atomic
    def post(self, request, slug):
        invite = _published(slug, "photos")
        original, display = request.FILES.get("original"), request.FILES.get("display")
        if original is None or display is None:
            raise ValidationError({"original": "Choose a photo."})
        if original.size > ORIGINAL_MAX_BYTES:
            raise ValidationError({"original": f"The photo must be {ORIGINAL_MAX_BYTES // (1024 * 1024)} MB or smaller."})
        ext = _original_ext(original)
        if ext is None:
            raise ValidationError({"original": "Upload a JPEG, HEIC, PNG or WebP photo."})
        if display.size > DISPLAY_MAX_BYTES or image_extension(display) not in DISPLAY_TYPES:
            raise ValidationError({"display": "This photo could not be prepared. Try another one."})
        thumb = request.FILES.get("thumb")
        if thumb is not None and (thumb.size > THUMB_MAX_BYTES or image_extension(thumb) not in DISPLAY_TYPES):
            raise ValidationError({"thumb": "This photo could not be prepared. Try another one."})
        blur = request.data.get("blur") or ""
        if blur and (not isinstance(blur, str) or len(blur) > BLUR_MAX_CHARS or not blur.startswith(BLUR_PREFIXES)
                     or not _base64(blur.split(",", 1)[1])):
            blur = ""  # only a nicety: a photo without it still shows
        name = _name(request.data.get("name"), 60)
        if invite.guest_photos.count() >= MAX_PHOTOS:
            raise ValidationError({"original": "This invitation can't take more photos."})
        photo = InvitePhoto(
            invite=invite, name=name, original_type=ORIGINAL_TYPES[ext],
            width=_dimension(request.data.get("width")), height=_dimension(request.data.get("height")), blur=blur,
        )
        photo.original.save(f"original.{ext}", original, save=False)
        photo.display.save(f"photo.{image_extension(display)}", display, save=False)
        if thumb is not None:
            photo.thumb.save(f"thumb.{image_extension(thumb)}", thumb, save=False)
        photo.save()
        return Response({**_own_photo(request, photo), "token": str(photo.token)}, status=status.HTTP_201_CREATED)


MAX_MINE = 100


class PublicMyPhotosView(_Public):
    """The guest's own photos, by the keys their browser kept (sent in the body, not the address, so they stay
    out of logs): those still there, waiting or approved, newest first."""

    parser_classes = [JSONParser]

    def get_throttles(self):
        return [GuestListThrottle()]

    def post(self, request, slug):
        invite = _published(slug, "photos")
        sent = request.data.get("photos")
        if not isinstance(sent, list) or len(sent) > MAX_MINE:
            raise ValidationError({"photos": f"A list of at most {MAX_MINE}."})
        wanted = Q(pk__in=[])
        for item in sent:
            if not isinstance(item, dict) or isinstance(item.get("id"), bool) or not isinstance(item.get("id"), int):
                continue
            token = _token(item.get("token"))
            if token is not None:
                wanted |= Q(id=item["id"], token=token)
        photos = invite.guest_photos.filter(wanted).order_by("-id")
        return Response({"results": [_own_photo(request, p) for p in photos]})


class PublicMyPhotoView(_Public):
    """The guest deletes a photo of their own (its key in the body)."""

    parser_classes = [JSONParser]

    def delete(self, request, slug, pk):
        invite = _published(slug, "photos")
        token = _token(request.data.get("token"))
        photo = invite.guest_photos.filter(id=pk, token=token).first() if token else None
        if photo is None:
            raise NotFound("Not found.")
        photo.delete()  # its files too (models._delete_guest_photo_files)
        return Response(status=status.HTTP_204_NO_CONTENT)


# The organizer's side.


def _invite_of(request, event_pk):
    event = _event_for_editing(request, event_pk)
    invite = EInvite.objects.filter(event=event).first()
    return event, invite


class InviteRsvpsView(APIView):
    def get(self, request, event_pk):
        _, invite = _invite_of(request, event_pk)
        if invite is None:
            return Response({"results": [], "coming": 0, "replies": 0, "declined": 0})
        replies = invite.rsvps.all()
        totals = replies.aggregate(coming=Sum("count"), replies=Count("id"), declined=Count("id", filter=Q(count=0)))
        return Response({
            "results": [
                {"id": r.id, "name": r.name, "count": r.count, "updated_at": r.updated_at.isoformat()} for r in replies
            ],
            "coming": totals["coming"] or 0,
            "replies": totals["replies"],
            "declined": totals["declined"],
        })


class InviteRsvpView(APIView):
    def delete(self, request, event_pk, pk):
        _, invite = _invite_of(request, event_pk)
        get_object_or_404(InviteRsvp, pk=pk, invite=invite).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


def _approved(request):
    value = request.data.get("approved")
    if not isinstance(value, bool):
        raise ValidationError({"approved": "Must be true or false."})
    return value


class InviteWishesView(APIView):
    def get(self, request, event_pk):
        _, invite = _invite_of(request, event_pk)
        wishes = invite.wishes.all()[:MAX_WISHES] if invite else []
        return Response({"results": [{**_wish(w), "approved": w.approved} for w in wishes]})


class InviteWishView(APIView):
    def patch(self, request, event_pk, pk):
        _, invite = _invite_of(request, event_pk)
        wish = get_object_or_404(InviteWish, pk=pk, invite=invite)
        wish.approved = _approved(request)
        wish.save(update_fields=["approved"])
        return Response({**_wish(wish), "approved": wish.approved})

    def delete(self, request, event_pk, pk):
        _, invite = _invite_of(request, event_pk)
        get_object_or_404(InviteWish, pk=pk, invite=invite).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


def _admin_photo(request, photo):
    return {**_photo(request, photo), "approved": photo.approved, "original_type": photo.original_type}


class InvitePhotosView(APIView):
    def get(self, request, event_pk):
        _, invite = _invite_of(request, event_pk)
        photos = invite.guest_photos.all() if invite else []
        return Response({"results": [_admin_photo(request, p) for p in photos]})


class InvitePhotoView(APIView):
    def patch(self, request, event_pk, pk):
        _, invite = _invite_of(request, event_pk)
        photo = get_object_or_404(InvitePhoto, pk=pk, invite=invite)
        photo.approved = _approved(request)
        photo.save(update_fields=["approved"])
        return Response(_admin_photo(request, photo))

    def delete(self, request, event_pk, pk):
        _, invite = _invite_of(request, event_pk)
        get_object_or_404(InvitePhoto, pk=pk, invite=invite).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class InvitePhotoOriginalView(APIView):
    def get(self, request, event_pk, pk):
        _, invite = _invite_of(request, event_pk)
        photo = get_object_or_404(InvitePhoto, pk=pk, invite=invite)
        ext = photo.original.name.rsplit(".", 1)[-1].lower()
        response = FileResponse(photo.original.open("rb"), as_attachment=True, filename=f"photo-{photo.id}.{ext}")
        response["Content-Type"] = photo.original_type or "application/octet-stream"
        response["Cache-Control"] = "private, no-store"
        response["X-Content-Type-Options"] = "nosniff"
        return response
