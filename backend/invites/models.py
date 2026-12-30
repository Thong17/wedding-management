import uuid

from django.conf import settings
from django.db import models
from django.db.models.signals import post_delete
from django.dispatch import receiver

from accounts.storage import private_storage


class EInvite(models.Model):
    """An event's digital invitation: the draft being designed and the snapshot guests see.

    `draft` and `published` hold the whole design as JSON ({"version", "template", "design", "content",
    "animation"}; see invites/config.py), so new templates and options need no migrations. Guests only
    ever see `published`: saving the draft changes nothing for them until it is published again.
    """

    event = models.OneToOneField("events.Event", on_delete=models.CASCADE, related_name="invite")
    # The public link is /e-invite/<slug>. Chosen on first publish unless set before.
    slug = models.SlugField(max_length=60, unique=True, null=True, blank=True)
    draft = models.JSONField(default=dict)
    published = models.JSONField(null=True, blank=True)
    published_at = models.DateTimeField(null=True, blank=True)
    # Bumped on every save and publish; editors send the one they loaded, so two people can't overwrite
    # each other's changes unknowingly.
    revision = models.PositiveIntegerField(default=0)
    # While on, only the event's owner (full access) may change the gift bank QR codes (pictures and labels)
    # or publish a change to them, so someone who may only design the invitation can't swap in their own
    # account. Kept out of the design JSON, which every editor sends.
    bank_qrs_locked = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    updated_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")

    def __str__(self):
        return f"Invite for {self.event}"

    @property
    def status(self):
        return "published" if self.published is not None else "draft"

    @property
    def has_changes(self):
        """Published, and the draft has been changed since."""
        return self.published is not None and self.published != self.draft


def invite_image_path(instance, filename):
    ext = filename.rsplit(".", 1)[-1].lower()
    return f"invites/{instance.invite.event_id}/{uuid.uuid4().hex}.{ext}"


class InviteImage(models.Model):
    """A file for an invite on the public upload storage: a picture (photo, cover, emblem), a song
    (background music) or an SVG drawing for the frames' own ornaments (kept as rebuilt by invites.svg).

    The design refers to files by id. Files are never kept in the database.
    """

    class Kind(models.TextChoices):
        IMAGE = "image", "Picture"
        AUDIO = "audio", "Song"
        SVG = "svg", "SVG ornament"

    invite = models.ForeignKey(EInvite, on_delete=models.CASCADE, related_name="images")
    kind = models.CharField(max_length=8, choices=Kind.choices, default=Kind.IMAGE)
    file = models.FileField(upload_to=invite_image_path)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["id"]

    def __str__(self):
        return self.file.name


def bank_qr_path(instance, filename):
    ext = filename.rsplit(".", 1)[-1].lower()
    return f"bank-qrs/{instance.invite.event_id}/{uuid.uuid4().hex}.{ext}"


class BankQr(models.Model):
    """A bank QR code for gifts, protected against being swapped (see invites.bank_qr).

    The picture is kept on the private storage (never under /media/) and only reaches guests through
    GET /api/bank-qrs/<token>/, which checks it on every request: the file must still have the `sha256`
    taken at upload, and the record must still carry its `seal` (an HMAC with the server's secret key
    over id, invite, hash and KHQR text), so neither the file nor the record can be changed unnoticed.
    """

    invite = models.ForeignKey(EInvite, on_delete=models.CASCADE, related_name="bank_qr_files")
    file = models.FileField(storage=private_storage, upload_to=bank_qr_path)
    # The KHQR text the code holds (decoded in the browser, its checksum verified here).
    payload = models.CharField(max_length=512)
    sha256 = models.CharField(max_length=64)
    seal = models.CharField(max_length=64)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["id"]

    def __str__(self):
        return self.file.name


@receiver(post_delete, sender=InviteImage)
@receiver(post_delete, sender=BankQr)
def _delete_image_file(sender, instance, **kwargs):
    """Remove the stored file too, also when the invite or its event is deleted (cascade)."""
    if instance.file:
        instance.file.delete(save=False)


def opening_layer_path(instance, filename):
    ext = filename.rsplit(".", 1)[-1].lower()
    layer = filename.split(".", 1)[0]
    return f"{instance.folder}/{layer}-{uuid.uuid4().hex[:8]}.{ext}"


class OpeningStyle(models.Model):
    """An opening animation from the platform's library: an image sequence (frames exported from a video,
    converted in the admin's browser) that plays before the invitation, and its end scene (a background with
    optional left and right decorations) that stays behind the invitation once it has played.

    Made by the platform admin (Config → Opening animations), chosen in any event's invite designer
    (as its intro animation: animation.intro = its id). The frames are files only, no rows:
    `openings/<uuid>/f<n>.<ext>` for n in 0..frame_count-1, on the public storage. They're fixed once the
    style is ready (a new sequence is a new style), so browsers may keep them.
    """

    class Playback(models.TextChoices):
        SCROLL = "scroll", "Scroll"  # the guest's scrolling moves through the frames, both ways
        AUTOPLAY = "autoplay", "Tap to play"  # a tap plays it through at `fps`

    class Fit(models.TextChoices):
        COVER = "cover", "Fill and crop"  # fills the screen, cutting off what is past its shape
        STRETCH = "stretch", "Stretch to fit"  # reaches every corner, squeezed to the screen's shape

    class Status(models.TextChoices):
        DRAFT = "draft", "Draft"  # frames still being uploaded
        READY = "ready", "Ready"

    uuid = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    name = models.CharField(max_length=80)
    playback = models.CharField(max_length=8, choices=Playback.choices, default=Playback.SCROLL)
    fps = models.PositiveSmallIntegerField(default=30)
    # Scroll: how many screen heights of scrolling play the whole sequence.
    scroll_screens = models.PositiveSmallIntegerField(default=3)
    # How the frames and the end scene's background and overlay fit a screen of another shape than theirs, for all
    # its versions (phone, tablet, laptop): filling it and cropping, or stretched to its corners. The side
    # decorations keep their shape either way.
    fit = models.CharField(max_length=7, choices=Fit.choices, default=Fit.COVER, db_default=Fit.COVER)
    frame_count = models.PositiveSmallIntegerField(default=0)
    # Every frame has the same format: set by the first one uploaded ("webp" or "jpg").
    frame_ext = models.CharField(max_length=4, blank=True)
    width = models.PositiveSmallIntegerField(default=0)
    height = models.PositiveSmallIntegerField(default=0)
    background = models.FileField(upload_to=opening_layer_path, blank=True)
    left_decor = models.FileField(upload_to=opening_layer_path, blank=True)
    right_decor = models.FileField(upload_to=opening_layer_path, blank=True)
    # The overlay ("background") in front of the invitation's words, so it must be see-through in the middle;
    # False: drawn behind the words instead, over the last frame (any picture, e.g. a full texture).
    background_front = models.BooleanField(default=True, db_default=True)
    # A loop shown on the intro's first screen until the guest scrolls or taps (always an animation: this is its
    # frame 0; its frames are in layer_frames["idle"]).
    idle_loop = models.FileField(upload_to=opening_layer_path, blank=True)
    # A layer uploaded as an animation is also kept as its frames, played by the page (so it starts as the
    # invitation shows and rewinds as the intro comes back): layer name ("background", "left", "right") →
    # {"token", "count", "ext", "durations": [ms per frame], "loops" (0: forever), "smooth" (forward then
    # back)}. The frames are `<folder>/<layer>-<token>-f<n>.<ext>`; the layer's file above is its frame 0.
    layer_frames = models.JSONField(default=dict, blank=True)
    # How the left and right decorations come in as the invitation shows and go as the intro comes back:
    # "left"/"right" → {"enter", "exit"}, each "none", "fade" or "slide" (to and from its own side).
    decor_motion = models.JSONField(default=dict, blank=True)
    status =models.CharField(max_length=5, choices=Status.choices, default=Status.DRAFT)
    # Offered in the invite designer. Unticked, invites already using it keep playing it.
    active = models.BooleanField(default=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    LAYERS = ("background", "left_decor", "right_decor", "idle_loop")

    class Meta:
        ordering = ["-created_at", "-id"]

    def __str__(self):
        return self.name

    @property
    def folder(self):
        return f"openings/{self.uuid.hex}"

    def frame_name(self, n, ext=None):
        return f"{self.folder}/f{n}.{ext or self.frame_ext}"


class OpeningScreen(models.Model):
    """A tablet or laptop version of an opening animation: its own frames, idle loop and end scene, played
    instead of the style's own (the phone version) on a screen whose shape is closer to it. Optional, and added,
    replaced or removed at any time, also once the style is ready. The decorations' motion stays the style's.

    Offers the attributes the layer code uses on OpeningStyle (folder, the layer fields, layer_frames), so the
    same views keep its end scene. Its frames are `<folder>/f-<token>-<n>.<ext>`: a new set gets new addresses.
    """

    class Screen(models.TextChoices):
        TABLET = "tablet", "Tablet"  # portrait, 3:4
        DESKTOP = "desktop", "Laptop"  # landscape, 16:9

    style = models.ForeignKey(OpeningStyle, on_delete=models.CASCADE, related_name="screens")
    screen = models.CharField(max_length=8, choices=Screen.choices)
    frame_count = models.PositiveSmallIntegerField(default=0)
    frame_ext = models.CharField(max_length=4, blank=True)
    width = models.PositiveSmallIntegerField(default=0)
    height = models.PositiveSmallIntegerField(default=0)
    # The frame set in use (blank: none finished yet, so the version isn't played).
    frames_token = models.CharField(max_length=32, blank=True)
    background = models.FileField(upload_to=opening_layer_path, blank=True)
    left_decor = models.FileField(upload_to=opening_layer_path, blank=True)
    right_decor = models.FileField(upload_to=opening_layer_path, blank=True)
    idle_loop = models.FileField(upload_to=opening_layer_path, blank=True)
    layer_frames = models.JSONField(default=dict, blank=True)
    background_front = models.BooleanField(default=True, db_default=True)  # as on the style, for this version's overlay
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["id"]
        constraints = [models.UniqueConstraint(fields=["style", "screen"], name="one_opening_screen_each")]

    def __str__(self):
        return f"{self.style} ({self.screen})"

    @property
    def folder(self):
        return f"{self.style.folder}/{self.screen}"

    def frame_name(self, n, ext=None, token=None):
        return f"{self.folder}/f-{token or self.frames_token}-{n}.{ext or self.frame_ext}"


def _delete_folder(folder):
    """Remove a folder's files, and those of its folders."""
    from django.core.files.storage import default_storage

    try:
        folders, files = default_storage.listdir(folder)
    except (FileNotFoundError, OSError):
        return
    for name in files:
        default_storage.delete(f"{folder}/{name}")
    for name in folders:
        _delete_folder(f"{folder}/{name}")


@receiver(post_delete, sender=OpeningStyle)
def _delete_opening_files(sender, instance, **kwargs):
    """Remove the style's whole folder (frames and layers, and its versions' folders)."""
    _delete_folder(instance.folder)


@receiver(post_delete, sender=OpeningScreen)
def _delete_opening_screen_files(sender, instance, **kwargs):
    """Remove the version's folder (its frames and end scene)."""
    _delete_folder(instance.folder)


# What guests send through the invitation's functions (its design's `features`, see invites/config.py). No
# guest logs in: these come from anyone with the link, throttled per address (invites.guest_views).


class InviteRsvp(models.Model):
    """A guest's reply to the RSVP: how many are coming (0: they can't come), and their name if given.
    Only the organizer sees replies. `token` stays with the guest's browser, so they can change their reply."""

    invite = models.ForeignKey(EInvite, on_delete=models.CASCADE, related_name="rsvps")
    name = models.CharField(max_length=100, blank=True)
    count = models.PositiveSmallIntegerField()
    token = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-updated_at", "-id"]

    def __str__(self):
        return f"{self.name or 'Guest'}: {self.count}"


class InviteWish(models.Model):
    """A guest's wish: a little formatted text (sanitised by invites.richtext), shown on the invitation once
    the organizer approves it."""

    invite = models.ForeignKey(EInvite, on_delete=models.CASCADE, related_name="wishes")
    name = models.CharField(max_length=60, blank=True)
    body = models.TextField()
    approved = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-id"]

    def __str__(self):
        return f"Wish from {self.name or 'a guest'}"


def guest_photo_path(instance, filename):
    ext = filename.rsplit(".", 1)[-1].lower()
    return f"invites/{instance.invite.event_id}/guests/{uuid.uuid4().hex}.{ext}"


class InvitePhoto(models.Model):
    """A photo a guest uploaded (the "photo hunter"), shown on the invitation once the organizer approves it.

    Two files: `display`, a smaller WebP the guest's browser drew (so it carries no metadata), on the public
    storage, which is what guests see; and `original`, the photo exactly as taken (full size, with its
    rotation and other metadata), on the private storage, which only the organizer downloads."""

    invite = models.ForeignKey(EInvite, on_delete=models.CASCADE, related_name="guest_photos")
    name = models.CharField(max_length=60, blank=True)
    display = models.FileField(upload_to=guest_photo_path)
    original = models.FileField(storage=private_storage, upload_to=guest_photo_path)
    # Drawn in the guest's browser too: a smaller copy for the grid (at most 640px), and a tiny one (a data: URL,
    # some hundred bytes) shown blurred while the grid's copy loads. Photos sent before these have neither.
    thumb = models.FileField(upload_to=guest_photo_path, blank=True)
    blur = models.TextField(blank=True)
    original_type = models.CharField(max_length=40, blank=True)
    width = models.PositiveSmallIntegerField(default=0)
    height = models.PositiveSmallIntegerField(default=0)
    approved = models.BooleanField(default=False)
    # Given to the browser that sent it (and only to it): that guest sees it while it waits, and may delete it.
    token = models.UUIDField(default=uuid.uuid4, editable=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-id"]

    def __str__(self):
        return self.display.name


@receiver(post_delete, sender=InvitePhoto)
def _delete_guest_photo_files(sender, instance, **kwargs):
    """Both files go with the photo, also when the invite or its event is deleted (cascade)."""
    for file in (instance.display, instance.original, instance.thumb):
        if file:
            file.delete(save=False)
