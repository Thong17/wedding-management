"""The platform's library of opening animations (OpeningStyle): image sequences an invitation can open with.

The platform admin makes them (Config → Opening animations): a draft with its settings, then its frames one by
one (converted in the browser to WebP, or JPEG where the browser can't make WebP, a long side of at most 1280,
so a 1.3 GB folder of PNG frames arrives as a few MB), its end scene's layers, and `finish` once every frame is
there. Anyone signed in may list the ready, offered ones (the invite designer's choices); only the platform admin
changes anything.
"""

from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.db import transaction
from django.db.models import Q
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.parsers import JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.uploads import ImageError, image_extension, strip_image_metadata
from events import access

from .config import opening_id_in
from .models import EInvite, OpeningStyle

MAX_FRAMES = 600
FRAME_MAX_BYTES = 1536 * 1024
FRAME_TYPES = ("webp", "jpg")
LAYER_MAX_BYTES = 5 * 1024 * 1024
LAYER_TYPES = ("webp", "png", "jpg")
# The URL path's layer names → the model's fields.
LAYERS = {"background": "background", "left": "left_decor", "right": "right_decor"}
NUMBERS = {"fps": (12, 60), "scroll_screens": (1, 6), "frame_count": (1, MAX_FRAMES), "width": (1, 4096), "height": (1, 4096)}
# Settings fixed once the style is ready (they describe its frames).
FRAME_SETTINGS = ("frame_count", "width", "height")


def _require_platform_admin(user):
    if not access.is_platform_admin(user):
        raise PermissionDenied("Only the platform admin can do this.")


def _url(request, name):
    return request.build_absolute_uri(default_storage.url(name))


def opening_payload(request, style, admin=False):
    """A style as a page plays it: its settings, `frames_url` (with "{n}" for the frame's number, 0 first)
    and its end scene's layers. With `admin`, also its status, whether it's offered and how many invites use it."""
    frames_url = None
    if style.frame_ext:
        # The storage quotes "{" and "}", so the number's place is put in after.
        first = _url(request, style.frame_name(0))
        frames_url = first[: -len(f"f0.{style.frame_ext}")] + f"f{{n}}.{style.frame_ext}"
    data = {
        "id": style.id,
        "name": style.name,
        "playback": style.playback,
        "fps": style.fps,
        "scroll_screens": style.scroll_screens,
        "frame_count": style.frame_count,
        "width": style.width,
        "height": style.height,
        "frames_url": frames_url,
        **{key: (_url(request, getattr(style, field).name) if getattr(style, field) else None) for key, field in LAYERS.items()},
    }
    if admin:
        data.update(status=style.status, active=style.active, in_use=_invites_using(style).count())
    return data


def _invites_using(style):
    return EInvite.objects.filter(Q(draft__animation__sequence=style.id) | Q(published__animation__sequence=style.id))


def usable_opening_ids(*configs):
    """The opening animations a design may use: the ready, offered ones, and a ready one these designs (the
    invite's draft and published ones) already use, even if no longer offered."""
    used = {i for i in (opening_id_in(c) for c in configs) if i is not None}
    return set(OpeningStyle.objects.filter(Q(active=True) | Q(id__in=used), status=OpeningStyle.Status.READY).values_list("id", flat=True))


def openings_for(request, *configs):
    """The opening animations these designs use, id → payload (for the page and the editor's preview)."""
    ids = {i for i in (opening_id_in(c) for c in configs) if i is not None}
    if not ids:
        return {}
    return {str(s.id): opening_payload(request, s) for s in OpeningStyle.objects.filter(id__in=ids, status=OpeningStyle.Status.READY)}


def _settings(data, style):
    """The settings sent ({name, playback, fps, scroll_screens, frame_count, width, height}), checked."""
    changes = {}
    if "name" in data:
        name = data["name"].strip() if isinstance(data["name"], str) else ""
        if not 1 <= len(name) <= 80:
            raise ValidationError({"name": "Give it a name of at most 80 characters."})
        changes["name"] = name
    if "playback" in data:
        if data["playback"] not in OpeningStyle.Playback.values:
            raise ValidationError({"playback": "Choose scroll or tap to play."})
        changes["playback"] = data["playback"]
    for key, (low, high) in NUMBERS.items():
        if key not in data:
            continue
        value = data[key]
        if isinstance(value, bool) or not isinstance(value, int) or not low <= value <= high:
            raise ValidationError({key: f"A whole number from {low} to {high}."})
        if key in FRAME_SETTINGS and style is not None and style.status == OpeningStyle.Status.READY and value != getattr(style, key):
            raise ValidationError({key: "The frames of a finished animation can't change. Make a new one."})
        changes[key] = value
    if "active" in data:
        if not isinstance(data["active"], bool):
            raise ValidationError({"active": "Must be true or false."})
        changes["active"] = data["active"]
    return changes


class OpeningListView(APIView):
    """GET → the library (platform admin: every style, with its status; others: the ready, offered ones).
    POST {name, playback, fps?, scroll_screens?, frame_count, width, height} → a new draft (platform admin)."""

    parser_classes = [JSONParser]

    def get(self, request):
        admin = access.is_platform_admin(request.user)
        styles = OpeningStyle.objects.all()
        if not admin:
            styles = styles.filter(status=OpeningStyle.Status.READY, active=True)
        return Response([opening_payload(request, s, admin) for s in styles])

    def post(self, request):
        _require_platform_admin(request.user)
        changes = _settings(request.data, None)
        for key in ("name", "frame_count", "width", "height"):
            if key not in changes:
                raise ValidationError({key: "Required."})
        style = OpeningStyle.objects.create(created_by=request.user, **changes)
        return Response(opening_payload(request, style, admin=True), status=status.HTTP_201_CREATED)


class OpeningDetailView(APIView):
    """GET / PATCH {settings} / DELETE one style (platform admin). Deleting is refused while an invitation
    (its draft or what guests see) uses it: stop offering it instead (active: false)."""

    parser_classes = [JSONParser]

    def get(self, request, pk):
        _require_platform_admin(request.user)
        return Response(opening_payload(request, get_object_or_404(OpeningStyle, pk=pk), admin=True))

    @transaction.atomic
    def patch(self, request, pk):
        _require_platform_admin(request.user)
        style = get_object_or_404(OpeningStyle.objects.select_for_update(), pk=pk)
        for key, value in _settings(request.data, style).items():
            setattr(style, key, value)
        style.save()
        return Response(opening_payload(request, style, admin=True))

    def delete(self, request, pk):
        _require_platform_admin(request.user)
        style = get_object_or_404(OpeningStyle, pk=pk)
        used = _invites_using(style).count()
        if used:
            raise ValidationError({"detail": f"{used} invitation(s) use this animation. Stop offering it instead."})
        style.delete()  # its files go too (models._delete_opening_files)
        return Response(status=status.HTTP_204_NO_CONTENT)


def _picture(request, field, max_bytes, types):
    """The uploaded picture's bytes without metadata, and its extension, judged by content."""
    upload = request.FILES.get(field)
    if upload is None:
        raise ValidationError({field: "Choose a picture."})
    if upload.size > max_bytes:
        raise ValidationError({field: f"The picture must be {max_bytes // 1024} KB or smaller."})
    ext = image_extension(upload)
    if ext not in types:
        raise ValidationError({field: f"Upload a {' or '.join(t.upper() for t in types)} picture."})
    try:
        return strip_image_metadata(upload.read(), ext), ext
    except ImageError:
        raise ValidationError({field: "This picture could not be read."}) from None


def _store(name, data):
    """Keep `data` as exactly `name` (replacing what's there), so an upload sent twice lands in one place."""
    if default_storage.exists(name):
        default_storage.delete(name)
    default_storage.save(name, ContentFile(data))


class OpeningFrameView(APIView):
    """PUT multipart {"frame"} → keep frame number `n` (0 first) of a draft. WebP or JPEG, every frame the
    same format, up to 1.5 MB. Sending a frame again replaces it."""

    parser_classes = [MultiPartParser]

    @transaction.atomic
    def put(self, request, pk, n):
        _require_platform_admin(request.user)
        style = get_object_or_404(OpeningStyle.objects.select_for_update(), pk=pk)
        if style.status != OpeningStyle.Status.DRAFT:
            raise ValidationError({"frame": "The frames of a finished animation can't change. Make a new one."})
        if not 0 <= n < style.frame_count:
            raise ValidationError({"frame": f"Frame numbers go from 0 to {style.frame_count - 1}."})
        data, ext = _picture(request, "frame", FRAME_MAX_BYTES, FRAME_TYPES)
        if style.frame_ext and ext != style.frame_ext:
            raise ValidationError({"frame": f"Every frame must be {style.frame_ext.upper()}, as the first ones."})
        if not style.frame_ext:
            style.frame_ext = ext
            style.save(update_fields=["frame_ext", "updated_at"])
        _store(style.frame_name(n), data)
        return Response({"n": n}, status=status.HTTP_201_CREATED)


class OpeningLayerView(APIView):
    """PUT multipart {"image"} → set the end scene's background, left or right decoration (WebP, PNG or JPEG,
    up to 5 MB; transparency kept). DELETE → remove it (the background is needed, so only until finished)."""

    parser_classes = [MultiPartParser]

    def _style(self, request, pk, layer):
        _require_platform_admin(request.user)
        if layer not in LAYERS:
            raise ValidationError({"layer": "Choose background, left or right."})
        return get_object_or_404(OpeningStyle.objects.select_for_update(), pk=pk)

    @transaction.atomic
    def put(self, request, pk, layer):
        style = self._style(request, pk, layer)
        data, ext = _picture(request, "image", LAYER_MAX_BYTES, LAYER_TYPES)
        file = getattr(style, LAYERS[layer])
        old = file.name if file else None
        file.save(f"{layer}.{ext}", ContentFile(data), save=False)
        style.save()
        if old:
            default_storage.delete(old)
        return Response(opening_payload(request, style, admin=True))

    @transaction.atomic
    def delete(self, request, pk, layer):
        style = self._style(request, pk, layer)
        if layer == "background" and style.status == OpeningStyle.Status.READY:
            raise ValidationError({"image": "A finished animation needs its background. Upload another instead."})
        file = getattr(style, LAYERS[layer])
        if file:
            file.delete(save=False)
            style.save()
        return Response(opening_payload(request, style, admin=True))


class OpeningFinishView(APIView):
    """POST → a draft with every frame and a background becomes ready (offered in the invite designer)."""

    @transaction.atomic
    def post(self, request, pk):
        _require_platform_admin(request.user)
        style = get_object_or_404(OpeningStyle.objects.select_for_update(), pk=pk)
        if style.status == OpeningStyle.Status.READY:
            return Response(opening_payload(request, style, admin=True))
        try:
            _, files = default_storage.listdir(style.folder)
        except (FileNotFoundError, OSError):
            files = []
        have = set(files)
        missing = [n for n in range(style.frame_count) if not style.frame_ext or f"f{n}.{style.frame_ext}" not in have]
        if missing:
            raise ValidationError({"frames": f"{len(missing)} frame(s) are missing, the first is number {missing[0]}. Upload them again."})
        if not style.background:
            raise ValidationError({"background": "Upload the end scene's background."})
        style.status = OpeningStyle.Status.READY
        style.save()
        return Response(opening_payload(request, style, admin=True))
