"""The platform's library of opening animations (OpeningStyle): image sequences an invitation can open with.

The platform admin makes them (Config → Opening animations): a draft with its settings, then its frames one by
one (converted in the browser to WebP, or JPEG where the browser can't make WebP, a long side of at most 1280,
so a 1.3 GB folder of PNG frames arrives as a few MB), its end scene's layers, and `finish` once every frame is
there. Anyone signed in may list the ready, offered ones (the invite designer's choices); only the platform admin
changes anything.
"""

import json
import re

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
from .models import EInvite, OpeningScreen, OpeningStyle

MAX_FRAMES = 600
FRAME_MAX_BYTES = 1536 * 1024
FRAME_TYPES = ("webp", "jpg")
LAYER_MAX_BYTES = 5 * 1024 * 1024
LAYER_TYPES = ("webp", "png", "jpg", "gif")
# The URL path's layer names → the model's fields.
LAYERS = {"background": "background", "left": "left_decor", "right": "right_decor", "idle": "idle_loop"}
# Layers that are only ever animations (the intro's idle loop).
ANIMATED_ONLY = ("idle",)
# A layer uploaded as an animation: its frames (see OpeningStyle.layer_frames).
MAX_LAYER_FRAMES = 240
LAYER_FRAME_TYPES = ("webp", "png")
FRAME_MS = (10, 10000)
MAX_LOOPS = 1000
TOKEN = re.compile(r"[0-9a-f]{8,32}")
# How the left and right decorations come and go (OpeningStyle.decor_motion).
DECORS = ("left", "right")
MOTIONS = ("none", "fade", "slide")
DEFAULT_MOTION = "fade"
NUMBERS = {"fps": (12, 60), "scroll_screens": (1, 6), "frame_count": (1, MAX_FRAMES), "width": (1, 4096), "height": (1, 4096)}
# Settings fixed once the style is ready (they describe its frames).
FRAME_SETTINGS = ("frame_count", "width", "height")
# The screens an animation has a version for: the style's own frames and end scene are the phone's; a tablet or
# laptop version (OpeningScreen) is optional.
SCREENS = ("phone", *OpeningScreen.Screen.values)


def _require_platform_admin(user):
    if not access.is_platform_admin(user):
        raise PermissionDenied("Only the platform admin can do this.")


def _url(request, name):
    return request.build_absolute_uri(default_storage.url(name))


def opening_payload(request, style, admin=False):
    """A style as a page plays it: its settings, `frames_url` (with "{n}" for the frame's number, 0 first)
    and its end scene's layers. With `admin`, also its status, whether it's offered and how many invites use it."""
    data = {
        "id": style.id,
        "name": style.name,
        "playback": style.playback,
        "fps": style.fps,
        "scroll_screens": style.scroll_screens,
        # Filling the screen and cropping, or stretched to its corners (OpeningStyle.fit): all its versions.
        "fit": style.fit,
        **_version_payload(request, style),
        **{f"{key}_motion": decor_motion(style, key) for key in DECORS},
        # The tablet and laptop versions with their frames finished (played on a screen closer to their shape).
        "screens": {v.screen: _version_payload(request, v) for v in style.screens.all() if v.frames_token},
    }
    if admin:
        data.update(status=style.status, active=style.active, in_use=_invites_using(style).count())
    return data


def _version_payload(request, target):
    """A version's frames (`frames_url` with "{n}" for the frame's number, 0 first) and end scene: the style's
    own (the phone's) or an OpeningScreen's."""
    frames_url = None
    if target.frame_ext and (not isinstance(target, OpeningScreen) or target.frames_token):
        # The storage quotes "{" and "}", so the number's place is put in after.
        first = _url(request, target.frame_name(0))
        frames_url = first[: -len(f"0.{target.frame_ext}")] + f"{{n}}.{target.frame_ext}"
    return {
        "frame_count": target.frame_count,
        "width": target.width,
        "height": target.height,
        "frames_url": frames_url,
        **{key: (_url(request, getattr(target, field).name) if getattr(target, field) else None) for key, field in LAYERS.items()},
        **{f"{key}_frames": _layer_frames_payload(request, target, key) for key in LAYERS},
        # The overlay in front of the words (see-through), or behind them (OpeningStyle.background_front).
        "background_front": target.background_front,
    }


def _layer_frame_name(style, layer, token, n, ext):
    return f"{style.folder}/{layer}-{token}-f{n}.{ext}"


def _layer_frames_payload(request, style, layer):
    """An animated layer's frames as the page plays them ({frames_url with "{n}", count, durations, loops,
    smooth}); None for a still one."""
    entry = (style.layer_frames or {}).get(layer)
    if not entry:
        return None
    first = _url(request, _layer_frame_name(style, layer, entry["token"], 0, entry["ext"]))
    return {
        "frames_url": first[: -len(f"f0.{entry['ext']}")] + f"f{{n}}.{entry['ext']}",
        "count": entry["count"],
        "durations": entry["durations"],
        "loops": entry.get("loops", 0),
        "smooth": entry.get("smooth", False),
    }


def decor_motion(style, layer):
    """How a decoration comes in and goes: {"enter", "exit"}, each one of MOTIONS."""
    saved = (style.decor_motion or {}).get(layer) or {}
    return {key: saved.get(key, DEFAULT_MOTION) for key in ("enter", "exit")}


def _drop_layer_frames(style, layer, keep=None):
    """Delete the layer's stored frames, except those of the set `keep` (a token)."""
    pattern = re.compile(rf"{re.escape(layer)}-([0-9a-f]+)-f\d+\.[a-z]+")
    try:
        _, files = default_storage.listdir(style.folder)
    except (FileNotFoundError, OSError):
        return
    for name in files:
        match = pattern.fullmatch(name)
        if match and match.group(1) != keep:
            default_storage.delete(f"{style.folder}/{name}")


def _invites_using(style):
    return EInvite.objects.filter(Q(draft__animation__intro=style.id) | Q(published__animation__intro=style.id))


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
    styles = OpeningStyle.objects.filter(id__in=ids, status=OpeningStyle.Status.READY).prefetch_related("screens")
    return {str(s.id): opening_payload(request, s) for s in styles}


def _settings(data, style):
    """The settings sent ({name, playback, fit, fps, scroll_screens, frame_count, width, height}), checked."""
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
    if "fit" in data:
        if data["fit"] not in OpeningStyle.Fit.values:
            raise ValidationError({"fit": "Choose fill and crop, or stretch to fit."})
        changes["fit"] = data["fit"]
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
    POST {name, playback, fit?, fps?, scroll_screens?, frame_count, width, height} → a new draft (platform admin)."""

    parser_classes = [JSONParser]

    def get(self, request):
        admin = access.is_platform_admin(request.user)
        styles = OpeningStyle.objects.prefetch_related("screens")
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


def _screen(screen):
    if screen not in SCREENS:
        raise ValidationError({"screen": "Choose phone, tablet or desktop."})
    return screen


def _layer(request, pk, layer, screen="phone"):
    """The style (locked for the change) and what the layer named in the URL belongs to: the style itself for
    the phone, otherwise that screen's version, which must have its frames first."""
    _require_platform_admin(request.user)
    if layer not in LAYERS:
        raise ValidationError({"layer": "Choose background, left, right or idle."})
    _screen(screen)
    style = get_object_or_404(OpeningStyle.objects.select_for_update(), pk=pk)
    if screen == "phone":
        return style, style
    target = style.screens.filter(screen=screen, frames_token__gt="").first()
    if target is None:
        raise ValidationError({"screen": "Upload this screen's frames first."})
    return style, target


def _set_layer_file(style, layer, data, ext):
    """Keep `data` as the layer's picture (the still one, or an animation's frame 0); the old file goes."""
    file = getattr(style, LAYERS[layer])
    old = file.name if file else None
    file.save(f"{layer}.{ext}", ContentFile(data), save=False)
    return old


class OpeningLayerView(APIView):
    """PUT multipart {"image"} → set the end scene's background, left or right decoration as a still picture
    (WebP, PNG, JPEG or GIF, up to 5 MB; transparency kept); an animation it was goes. PATCH {loops?, smooth?,
    enter?, exit?, front?} → how an animated layer plays (loops 0: forever; smooth: forward then back) and how the
    left or right decoration comes in and goes (none, fade or slide); for the background (the overlay), whether
    it is drawn in front of the words (see-through) or behind them (front: false; kept when it is removed). DELETE → remove it. All three are
    optional: without a background, the end scene shows the animation's last frame.

    On `screens/<screen>/layers/…`, the tablet's or laptop's own end scene (once its frames are there); the
    decorations' motion is the same on every screen, so it is always kept on the style."""

    parser_classes = [MultiPartParser, JSONParser]

    @transaction.atomic
    def put(self, request, pk, layer, screen="phone"):
        style, target = _layer(request, pk, layer, screen)
        if layer in ANIMATED_ONLY:
            raise ValidationError({"image": "The idle loop must be an animation."})
        data, ext = _picture(request, "image", LAYER_MAX_BYTES, LAYER_TYPES)
        old = _set_layer_file(target, layer, data, ext)
        target.layer_frames = {k: v for k, v in (target.layer_frames or {}).items() if k != layer}
        target.save()
        if old:
            default_storage.delete(old)
        _drop_layer_frames(target, layer)
        return Response(opening_payload(request, style, admin=True))

    @transaction.atomic
    def patch(self, request, pk, layer, screen="phone"):
        style, target = _layer(request, pk, layer, screen)
        frames = dict(target.layer_frames or {})
        motions = dict(style.decor_motion or {})
        data = request.data
        if "loops" in data or "smooth" in data:
            if layer not in frames:
                raise ValidationError({"layer": "This layer isn't an animation."})
            entry = dict(frames[layer])
            if "loops" in data:
                loops = data["loops"]
                if isinstance(loops, bool) or not isinstance(loops, int) or not 0 <= loops <= MAX_LOOPS:
                    raise ValidationError({"loops": f"A whole number from 0 (forever) to {MAX_LOOPS}."})
                entry["loops"] = loops
            if "smooth" in data:
                if not isinstance(data["smooth"], bool):
                    raise ValidationError({"smooth": "Must be true or false."})
                entry["smooth"] = data["smooth"]
            frames[layer] = entry
        for key in ("enter", "exit"):
            if key not in data:
                continue
            if layer not in DECORS:
                raise ValidationError({key: "Only the left and right decorations come in and go."})
            if data[key] not in MOTIONS:
                raise ValidationError({key: "Choose none, fade or slide."})
            motions[layer] = {**decor_motion(style, layer), **motions.get(layer, {}), key: data[key]}
        if "front" in data:
            if layer != "background":
                raise ValidationError({"front": "Only the overlay is drawn in front of or behind the words."})
            if not isinstance(data["front"], bool):
                raise ValidationError({"front": "Must be true or false."})
            target.background_front = data["front"]
        target.layer_frames = frames
        target.save()
        if motions != (style.decor_motion or {}):
            style.decor_motion = motions
            style.save()
        return Response(opening_payload(request, style, admin=True))

    @transaction.atomic
    def delete(self, request, pk, layer, screen="phone"):
        style, target = _layer(request, pk, layer, screen)
        file = getattr(target, LAYERS[layer])
        if file:
            file.delete(save=False)
        target.layer_frames = {k: v for k, v in (target.layer_frames or {}).items() if k != layer}
        target.save()
        _drop_layer_frames(target, layer)
        return Response(opening_payload(request, style, admin=True))


def _token(token):
    if not TOKEN.fullmatch(token or ""):
        raise ValidationError({"token": "A set of frames is named by 8 to 32 hex characters."})
    return token


class OpeningLayerFrameView(APIView):
    """PUT multipart {"frame"} → keep frame `n` (0 first) of a layer's new animation, sent as the set `token`
    (one per upload, made by the page). WebP or PNG, up to 1.5 MB. The set is used once finished
    (OpeningLayerFinishView); one never finished is removed by the next finish or a still upload."""

    parser_classes = [MultiPartParser]

    @transaction.atomic
    def put(self, request, pk, layer, token, n, screen="phone"):
        _, target = _layer(request, pk, layer, screen)
        _token(token)
        if not 0 <= n < MAX_LAYER_FRAMES:
            raise ValidationError({"frame": f"An animated decoration has at most {MAX_LAYER_FRAMES} frames."})
        data, ext = _picture(request, "frame", FRAME_MAX_BYTES, LAYER_FRAME_TYPES)
        _store(_layer_frame_name(target, layer, token, n, ext), data)
        return Response({"n": n}, status=status.HTTP_201_CREATED)


def _durations(request):
    try:
        durations = json.loads(request.data.get("durations") or "")
    except ValueError:
        durations = None
    low, high = FRAME_MS
    if (
        not isinstance(durations, list)
        or not 2 <= len(durations) <= MAX_LAYER_FRAMES
        or any(isinstance(d, bool) or not isinstance(d, int) or not low <= d <= high for d in durations)
    ):
        raise ValidationError({"durations": f"Give 2 to {MAX_LAYER_FRAMES} frame lengths, each {low} to {high} ms."})
    return durations


class OpeningLayerFinishView(APIView):
    """POST multipart {token, durations (a JSON list of ms, one per frame), image (frame 0, the still shown
    before the frames load)} → the layer becomes the animation `token`, every frame of which must be there.
    Its loops and smooth are kept from the animation it replaces."""

    parser_classes = [MultiPartParser]

    @transaction.atomic
    def post(self, request, pk, layer, screen="phone"):
        style, target = _layer(request, pk, layer, screen)
        token = _token(request.data.get("token"))
        durations = _durations(request)
        ext = next((e for e in LAYER_FRAME_TYPES if default_storage.exists(_layer_frame_name(target, layer, token, 0, e))), None)
        missing = [n for n in range(len(durations)) if not ext or not default_storage.exists(_layer_frame_name(target, layer, token, n, ext))]
        if missing:
            raise ValidationError({"frames": f"{len(missing)} frame(s) are missing, the first is number {missing[0]}. Upload them again."})
        data, image_ext = _picture(request, "image", LAYER_MAX_BYTES, LAYER_TYPES)
        before = (target.layer_frames or {}).get(layer) or {}
        old = _set_layer_file(target, layer, data, image_ext)
        target.layer_frames = {
            **(target.layer_frames or {}),
            layer: {
                "token": token,
                "count": len(durations),
                "ext": ext,
                "durations": durations,
                "loops": before.get("loops", 0),
                "smooth": before.get("smooth", False),
            },
        }
        target.save()
        if old:
            default_storage.delete(old)
        _drop_layer_frames(target, layer, keep=token)
        return Response(opening_payload(request, style, admin=True))


def _version(request, pk, screen):
    """The style (locked for the change) for a tablet or laptop version named in the URL."""
    _require_platform_admin(request.user)
    if screen not in OpeningScreen.Screen.values:
        raise ValidationError({"screen": "Choose tablet or desktop."})
    return get_object_or_404(OpeningStyle.objects.select_for_update(), pk=pk)


def _version_frame_name(style, screen, token, n, ext):
    return f"{style.folder}/{screen}/f-{token}-{n}.{ext}"


def _drop_version_frames(style, screen, keep=None):
    """Delete the version's stored frames, except those of the set `keep` (a token)."""
    folder = f"{style.folder}/{screen}"
    pattern = re.compile(r"f-([0-9a-f]+)-\d+\.[a-z]+")
    try:
        _, files = default_storage.listdir(folder)
    except (FileNotFoundError, OSError):
        return
    for name in files:
        match = pattern.fullmatch(name)
        if match and match.group(1) != keep:
            default_storage.delete(f"{folder}/{name}")


class OpeningScreenFrameView(APIView):
    """PUT multipart {"frame"} → keep frame `n` (0 first) of a tablet or laptop version's new frames, sent as the
    set `token` (one per upload, made by the page). WebP or JPEG, up to 1.5 MB. Allowed on a ready animation too:
    the set is only played once finished (OpeningScreenFinishView)."""

    parser_classes = [MultiPartParser]

    @transaction.atomic
    def put(self, request, pk, screen, token, n):
        style = _version(request, pk, screen)
        _token(token)
        if not 0 <= n < MAX_FRAMES:
            raise ValidationError({"frame": f"Frame numbers go from 0 to {MAX_FRAMES - 1}."})
        data, ext = _picture(request, "frame", FRAME_MAX_BYTES, FRAME_TYPES)
        _store(_version_frame_name(style, screen, token, n, ext), data)
        return Response({"n": n}, status=status.HTTP_201_CREATED)


class OpeningScreenView(APIView):
    """DELETE → remove a tablet or laptop version: its frames and end scene (that screen then plays the
    closest version left)."""

    @transaction.atomic
    def delete(self, request, pk, screen):
        style = _version(request, pk, screen)
        version = style.screens.filter(screen=screen).first()
        if version:
            version.delete()  # its folder goes too (models._delete_opening_screen_files)
        return Response(opening_payload(request, style, admin=True))


class OpeningScreenFinishView(APIView):
    """POST {token, frame_count, width, height} → the version plays the frames `token`, every one of which
    must be there, in one format. The frames it had are deleted; its end scene stays."""

    parser_classes = [JSONParser]

    @transaction.atomic
    def post(self, request, pk, screen):
        style = _version(request, pk, screen)
        token = _token(request.data.get("token"))
        shape = {}
        for key in ("frame_count", "width", "height"):
            value = request.data.get(key)
            low, high = NUMBERS[key]
            if isinstance(value, bool) or not isinstance(value, int) or not low <= value <= high:
                raise ValidationError({key: f"A whole number from {low} to {high}."})
            shape[key] = value
        ext = next((e for e in FRAME_TYPES if default_storage.exists(_version_frame_name(style, screen, token, 0, e))), None)
        count = shape["frame_count"]
        missing = [n for n in range(count) if not ext or not default_storage.exists(_version_frame_name(style, screen, token, n, ext))]
        if missing:
            raise ValidationError({"frames": f"{len(missing)} frame(s) are missing, the first is number {missing[0]}. Upload them again."})
        version, _ = OpeningScreen.objects.get_or_create(style=style, screen=screen)
        for key, value in shape.items():
            setattr(version, key, value)
        version.frame_ext = ext
        version.frames_token = token
        version.save()
        _drop_version_frames(style, screen, keep=token)
        return Response(opening_payload(request, style, admin=True))


class OpeningFinishView(APIView):
    """POST → a draft with every frame becomes ready (offered in the invite designer)."""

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
        style.status = OpeningStyle.Status.READY
        style.save()
        return Response(opening_payload(request, style, admin=True))
