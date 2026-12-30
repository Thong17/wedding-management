import base64
import json
import os
import shutil
import tempfile

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from django.urls import reverse
from rest_framework.test import APITestCase

from accounts.models import Profile
from events.models import Event
from events.tests.factories import make_client, make_client_admin, make_user
from invites.models import EInvite, OpeningStyle
from invites.tests.storage import TempBankQrStorage

WEBP = base64.b64decode("UklGRjgAAABXRUJQVlA4ICwAAACQAQCdASoCAAIAAgA0JaACdLoAA5gA/vmTb/+QH/+QH/+QH/8gP+IXeyAwAA==")
JPEG = base64.b64decode(
    "/9j/4AAQSkZJRgABAgAAAQABAAD//gAPTGF2YzYzLjYuMTAxAP/bAEMACAQEBAQEBQUFBQUFBgYGBgYGBgYGBgYGBgcHBwgICAcHBwYGBwcICAgICQkJCAgICAkJCgoKDAwLCw4ODhER"
    "FP/EAEwAAQEAAAAAAAAAAAAAAAAAAAAHAQEBAAAAAAAAAAAAAAAAAAAFBxABAAAAAAAAAAAAAAAAAAAAABEBAAAAAAAAAAAAAAAAAAAAAP/AABEIAAgACAMBIgACEQADEQD/2gAMAwEAAhEDEQA/AI4Av4p//9k="
)
PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==")

MEDIA = tempfile.mkdtemp()


@override_settings(MEDIA_ROOT=MEDIA)
class OpeningTests(TempBankQrStorage, APITestCase):
    """The platform's library of opening animations: made by the platform admin, chosen in invitations."""

    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(MEDIA, ignore_errors=True)

    def setUp(self):
        self.admin = make_user("platform", Profile.UserType.PLATFORM_ADMIN)
        self.org = make_client()
        self.owner = make_client_admin("owner", self.org)
        self.event = Event.objects.create(name="Sokha & Dara", date="2026-12-12", venue="Hotel", currency="USD", created_by=self.owner, client=self.org)
        self.invite_url = reverse("invite", args=[self.event.pk])
        self.client.force_authenticate(self.admin)

    def create(self, frames=3, **extra):
        data = {"name": "Curtain", "playback": "scroll", "frame_count": frames, "width": 720, "height": 1280, **extra}
        return self.client.post(reverse("openings"), data, format="json")

    def frame(self, pk, n, data=WEBP, name="f.webp"):
        return self.client.put(reverse("opening-frame", args=[pk, n]), {"frame": SimpleUploadedFile(name, data)}, format="multipart")

    def layer(self, pk, layer, data=PNG, name="l.png"):
        return self.client.put(reverse("opening-layer", args=[pk, layer]), {"image": SimpleUploadedFile(name, data)}, format="multipart")

    def ready(self, frames=2, **extra):
        pk = self.create(frames, **extra).data["id"]
        for n in range(frames):
            self.frame(pk, n)
        self.layer(pk, "background")
        self.assertEqual(self.client.post(reverse("opening-finish", args=[pk])).status_code, 200)
        return pk

    def save_invite(self, animation):
        self.client.force_authenticate(self.owner)
        try:
            current = self.client.get(self.invite_url).data
            draft = {**current["draft"], "animation": {**current["draft"]["animation"], **animation}}
            return self.client.put(self.invite_url, {"draft": draft, "revision": current["revision"]}, format="json")
        finally:
            self.client.force_authenticate(self.admin)

    def test_only_the_platform_admin_changes_the_library(self):
        pk = self.ready()
        self.client.force_authenticate(self.owner)
        self.assertEqual(self.create().status_code, 403)
        self.assertEqual(self.client.patch(reverse("opening", args=[pk]), {"name": "Mine"}, format="json").status_code, 403)
        self.assertEqual(self.client.delete(reverse("opening", args=[pk])).status_code, 403)
        self.assertEqual(self.frame(pk, 0).status_code, 403)
        self.assertEqual(self.layer(pk, "left").status_code, 403)
        self.assertEqual(self.client.post(reverse("opening-finish", args=[pk])).status_code, 403)
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get(reverse("openings")).status_code, 401)

    def test_designers_see_only_ready_offered_animations(self):
        ready = self.ready()
        draft = self.create().data["id"]
        hidden = self.ready()
        self.client.patch(reverse("opening", args=[hidden]), {"active": False}, format="json")
        self.assertEqual({s["id"] for s in self.client.get(reverse("openings")).data}, {ready, draft, hidden})
        self.client.force_authenticate(self.owner)
        listed = self.client.get(reverse("openings")).data
        self.assertEqual([s["id"] for s in listed], [ready])
        self.assertNotIn("in_use", listed[0])
        self.assertTrue(listed[0]["frames_url"].endswith("/f{n}.webp"))
        self.assertTrue(listed[0]["background"].endswith(".png"))
        self.assertIsNone(listed[0]["left"])

    def test_settings_are_checked(self):
        for field, value in (("name", ""), ("playback", "loop"), ("fps", 5), ("fps", 61), ("scroll_screens", 0), ("frame_count", 0), ("frame_count", 601), ("width", "720")):
            with self.subTest(field=field, value=value):
                res = self.create(**{field: value})
                self.assertEqual(res.status_code, 400)
                self.assertIn(field, res.data)
        res = self.create(playback="autoplay", fps=24)
        self.assertEqual((res.data["playback"], res.data["fps"], res.data["status"], res.data["active"]), ("autoplay", 24, "draft", True))

    def test_fit_fills_and_crops_unless_set_to_stretch_also_once_ready(self):
        pk = self.ready()
        self.assertEqual(self.client.get(reverse("opening", args=[pk])).data["fit"], "cover")  # as before
        res = self.client.patch(reverse("opening", args=[pk]), {"fit": "zoom"}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("fit", res.data)
        res = self.client.patch(reverse("opening", args=[pk]), {"fit": "stretch"}, format="json")
        self.assertEqual((res.status_code, res.data["fit"]), (200, "stretch"))  # a finished one too
        # What the pages play: the style's, for all its versions.
        self.client.force_authenticate(self.owner)
        listed = {s["id"]: s for s in self.client.get(reverse("openings")).data}
        self.assertEqual(listed[pk]["fit"], "stretch")
        self.assertEqual(self.create(fit="stretch").status_code, 403)  # (only the platform admin)
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.create(fit="stretch").data["fit"], "stretch")

    def test_frames_are_checked_pictures_of_one_format(self):
        pk = self.create(frames=3).data["id"]
        self.assertEqual(self.frame(pk, 3).status_code, 400)  # past the last
        self.assertEqual(self.frame(pk, 0, PNG, "f.png").status_code, 400)  # WebP or JPEG only
        self.assertEqual(self.frame(pk, 0, b"RIFF\x00\x00\x00\x00WEBPjunk", "f.webp").status_code, 400)  # unreadable
        self.assertEqual(self.frame(pk, 0, b"x" * (1536 * 1024 + 1), "f.webp").status_code, 400)  # too big
        self.assertEqual(self.frame(pk, 0).status_code, 201)
        self.assertEqual(self.frame(pk, 0).status_code, 201)  # sent again: replaced in place
        self.assertEqual(self.frame(pk, 1, JPEG, "f.jpg").status_code, 400)  # not the first frames' format
        style = OpeningStyle.objects.get(pk=pk)
        self.assertEqual(sorted(os.listdir(os.path.join(MEDIA, style.folder))), ["f0.webp"])

    def test_finishing_needs_every_frame_and_the_end_scene_is_optional(self):
        pk = self.create(frames=2).data["id"]
        self.frame(pk, 0)
        finish = lambda: self.client.post(reverse("opening-finish", args=[pk]))
        self.assertIn("frames", finish().data)
        self.frame(pk, 1)
        self.assertEqual(self.layer(pk, "nowhere").status_code, 400)
        self.assertEqual(self.layer(pk, "background", JPEG, "b.jpg").status_code, 200)
        self.assertEqual(self.layer(pk, "background").status_code, 200)  # replaced: the old file goes
        style = OpeningStyle.objects.get(pk=pk)
        self.assertEqual(len([f for f in os.listdir(os.path.join(MEDIA, style.folder)) if f.startswith("background")]), 1)
        res = finish()
        self.assertEqual(res.data["status"], "ready")
        # Its frames are fixed now; the end scene may still change.
        self.assertEqual(self.frame(pk, 0).status_code, 400)
        self.assertEqual(self.client.patch(reverse("opening", args=[pk]), {"frame_count": 5}, format="json").status_code, 400)
        self.assertEqual(self.client.patch(reverse("opening", args=[pk]), {"name": "Blue curtain", "fps": 24}, format="json").status_code, 200)
        # The background may go too: the end scene then keeps the last frame.
        self.assertEqual(self.client.delete(reverse("opening-layer", args=[pk, "background"])).status_code, 200)
        self.assertIsNone(self.client.get(reverse("opening", args=[pk])).data["background"])
        self.assertEqual(self.layer(pk, "left", WEBP, "l.webp").status_code, 200)

    def test_an_invitation_plays_an_intro_animation_before_its_cover(self):
        pk = self.ready()
        draft_only = self.create().data["id"]
        # No longer a style: a design sent in the old shape (an older page) becomes the intro, with no cover.
        old = self.save_invite({"style": "sequence", "sequence": pk}).data["draft"]["animation"]
        self.assertEqual((old["intro"], old["enabled"], old["style"]), (pk, False, "gatefold"))
        self.assertIn("animation.intro", self.save_invite({"intro": draft_only}).data)
        self.assertIn("animation.intro", self.save_invite({"intro": 9999}).data)
        self.assertIn("animation.intro", self.save_invite({"intro": "1"}).data)
        # The intro and the drawn cover together.
        res = self.save_invite({"intro": pk, "enabled": True, "style": "envelope"})
        self.assertEqual(res.status_code, 200)
        animation = res.data["draft"]["animation"]
        self.assertEqual((animation["intro"], animation["enabled"], animation["style"]), (pk, True, "envelope"))
        self.assertEqual(res.data["openings"][str(pk)]["frame_count"], 2)
        self.client.force_authenticate(self.owner)
        revision = self.client.get(self.invite_url).data["revision"]
        slug = self.client.post(reverse("invite-publish", args=[self.event.pk]), {"revision": revision}, format="json").data["slug"]
        self.client.force_authenticate(None)
        opening = self.client.get(reverse("public-invite", args=[slug])).data["opening"]
        self.assertEqual((opening["id"], opening["playback"]), (pk, "scroll"))
        self.assertNotIn("in_use", opening)

        # No longer offered: invitations already using it keep it, and it can't be deleted while used.
        self.client.force_authenticate(self.admin)
        self.client.patch(reverse("opening", args=[pk]), {"active": False}, format="json")
        self.assertEqual(self.client.get(reverse("opening", args=[pk])).data["in_use"], 1)
        self.assertEqual(self.client.delete(reverse("opening", args=[pk])).status_code, 400)
        self.assertEqual(self.save_invite({"intro": pk}).status_code, 200)
        # No intro: the public page has none.
        self.assertIsNone(self.save_invite({"intro": None}).data["draft"]["animation"]["intro"])
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get(reverse("public-invite", args=[slug])).data["opening"]["id"], pk)

    def test_an_old_sequence_opening_becomes_the_intro_with_no_cover(self):
        pk = self.ready()
        self.save_invite({})  # the invite comes into being
        invite = EInvite.objects.get(event=self.event)
        old = {**invite.draft, "animation": {**invite.draft["animation"], "style": "sequence", "sequence": pk, "enabled": True}}
        old["animation"].pop("intro", None)
        invite.draft = invite.published = old
        invite.save()
        self.client.force_authenticate(self.owner)
        animation = self.client.get(self.invite_url).data["draft"]["animation"]
        self.assertEqual((animation["intro"], animation["enabled"], animation["style"]), (pk, False, "gatefold"))
        self.assertNotIn("sequence", animation)
        # Still counted as in use (by the stored design's old shape too), so it can't be deleted.
        self.client.force_authenticate(self.admin)
        from invites.openings import usable_opening_ids
        self.assertIn(pk, usable_opening_ids(old))
        # An old design with its opening turned off had no animation at all: still none.
        off = {**old, "animation": {**old["animation"], "enabled": False}}
        from invites.config import upgrade
        self.assertEqual((upgrade(off)["animation"]["intro"], upgrade(off)["animation"]["enabled"]), (None, False))
        # The migration rewrites stored designs the same way.
        import importlib
        migration = importlib.import_module("invites.migrations.0007_intro_animation")
        rewritten, changed = migration.intro_from_sequence(old)
        self.assertTrue(changed)
        self.assertEqual(rewritten["animation"], upgrade(old)["animation"])

    def test_an_unused_animation_is_deleted_with_its_files(self):
        pk = self.ready()
        folder = os.path.join(MEDIA, OpeningStyle.objects.get(pk=pk).folder)
        self.assertTrue(os.listdir(folder))
        self.assertEqual(self.client.delete(reverse("opening", args=[pk])).status_code, 204)
        self.assertFalse(os.path.exists(folder) and os.listdir(folder))

    def test_text_entrance_defaults_and_checks(self):
        self.client.force_authenticate(self.owner)
        design = self.client.get(self.invite_url).data["draft"]["design"]
        self.assertEqual((design["reveal_effect"], design["reveal_sequence"]), ("fade_up", True))
        current = self.client.get(self.invite_url).data
        draft = {**current["draft"], "design": {**design, "reveal_effect": "spin"}}
        self.assertIn("design.reveal_effect", self.client.put(self.invite_url, {"draft": draft, "revision": current["revision"]}, format="json").data)
        draft["design"] = {**design, "reveal_effect": "scale", "reveal_sequence": False}
        res = self.client.put(self.invite_url, {"draft": draft, "revision": current["revision"]}, format="json")
        self.assertEqual((res.data["draft"]["design"]["reveal_effect"], res.data["draft"]["design"]["reveal_sequence"]), ("scale", False))

    # An end-scene layer uploaded as an animation: kept as its frames, played by the page.

    def layer_frame(self, pk, layer, token, n, data=WEBP, name="f.webp"):
        url = reverse("opening-layer-frame", args=[pk, layer, token, n])
        return self.client.put(url, {"frame": SimpleUploadedFile(name, data)}, format="multipart")

    def finish_layer(self, pk, layer, token, durations):
        body = {"token": token, "durations": json.dumps(durations), "image": SimpleUploadedFile("f0.webp", WEBP)}
        return self.client.post(reverse("opening-layer-finish", args=[pk, layer]), body, format="multipart")

    def layer_files(self, pk, layer):
        folder = os.path.join(MEDIA, OpeningStyle.objects.get(pk=pk).folder)
        return sorted(f for f in os.listdir(folder) if f.startswith(f"{layer}-"))

    def test_an_animated_layer_is_kept_as_its_frames(self):
        pk = self.ready()
        token = "a1b2c3d4"
        for n in range(3):
            self.assertEqual(self.layer_frame(pk, "left", token, n).status_code, 201)
        # Checked: the set's name, the frame's number and format, every frame there, their lengths.
        self.assertEqual(self.layer_frame(pk, "left", "NOT-HEX", 0).status_code, 400)
        self.assertEqual(self.layer_frame(pk, "left", token, 240).status_code, 400)
        self.assertEqual(self.layer_frame(pk, "left", token, 3, JPEG, "f.jpg").status_code, 400)
        self.assertEqual(self.layer_frame(pk, "nowhere", token, 0).status_code, 400)
        self.assertIn("frames", self.finish_layer(pk, "left", token, [40, 40, 40, 40]).data)
        self.assertIn("durations", self.finish_layer(pk, "left", token, [40]).data)
        self.assertIn("durations", self.finish_layer(pk, "left", token, [40, 5, 40]).data)
        self.assertIn("durations", self.finish_layer(pk, "left", token, [40, True, 40]).data)
        res = self.finish_layer(pk, "left", token, [40, 60, 40])
        self.assertEqual(res.status_code, 200)
        frames = res.data["left_frames"]
        self.assertEqual((frames["count"], frames["durations"], frames["loops"], frames["smooth"]), (3, [40, 60, 40], 0, False))
        self.assertTrue(frames["frames_url"].endswith(f"/left-{token}-f{{n}}.webp"))
        self.assertIsNotNone(res.data["left"])  # frame 0, the still shown first
        self.assertIsNone(res.data["right_frames"])

        # How it plays: checked, and kept when a new animation replaces it.
        url = reverse("opening-layer", args=[pk, "left"])
        self.assertEqual(self.client.patch(url, {"loops": -1}, format="json").status_code, 400)
        self.assertEqual(self.client.patch(url, {"loops": 1001}, format="json").status_code, 400)
        self.assertEqual(self.client.patch(url, {"smooth": "yes"}, format="json").status_code, 400)
        res = self.client.patch(url, {"loops": 2, "smooth": True}, format="json")
        self.assertEqual((res.data["left_frames"]["loops"], res.data["left_frames"]["smooth"]), (2, True))
        self.assertEqual(self.client.patch(reverse("opening-layer", args=[pk, "right"]), {"loops": 2}, format="json").status_code, 400)
        again = "e5f6a7b8"
        for n in range(2):
            self.layer_frame(pk, "left", again, n)
        res = self.finish_layer(pk, "left", again, [50, 50])
        self.assertEqual((res.data["left_frames"]["count"], res.data["left_frames"]["loops"], res.data["left_frames"]["smooth"]), (2, 2, True))
        self.assertEqual([f for f in self.layer_files(pk, "left") if "-f" in f], [f"left-{again}-f0.webp", f"left-{again}-f1.webp"])

        # The public page gets it too.
        self.client.force_authenticate(self.owner)
        res = self.save_invite({"intro": pk})
        self.assertEqual(res.data["openings"][str(pk)]["left_frames"]["count"], 2)
        self.client.force_authenticate(self.admin)

        # A still picture in its place, or removing the layer, takes the frames away.
        self.assertIsNone(self.layer(pk, "left").data["left_frames"])
        self.assertEqual([f for f in self.layer_files(pk, "left") if "-f" in f], [])
        for n in range(2):
            self.layer_frame(pk, "left", token, n)
        self.finish_layer(pk, "left", token, [50, 50])
        res = self.client.delete(reverse("opening-layer", args=[pk, "left"]))
        self.assertEqual((res.data["left"], res.data["left_frames"]), (None, None))
        self.assertEqual(self.layer_files(pk, "left"), [])

    def test_the_decorations_come_in_and_go_as_set(self):
        pk = self.ready()
        detail = self.client.get(reverse("opening", args=[pk])).data
        self.assertEqual((detail["left_motion"], detail["right_motion"]), ({"enter": "fade", "exit": "fade"},) * 2)
        url = reverse("opening-layer", args=[pk, "left"])
        self.assertEqual(self.client.patch(url, {"enter": "spin"}, format="json").status_code, 400)
        self.assertEqual(self.client.patch(reverse("opening-layer", args=[pk, "background"]), {"enter": "slide"}, format="json").status_code, 400)
        res = self.client.patch(url, {"enter": "slide"}, format="json")
        self.assertEqual(res.data["left_motion"], {"enter": "slide", "exit": "fade"})
        res = self.client.patch(url, {"exit": "none"}, format="json")
        self.assertEqual((res.data["left_motion"], res.data["right_motion"]), ({"enter": "slide", "exit": "none"}, {"enter": "fade", "exit": "fade"}))
        # Both at once.
        res = self.client.patch(reverse("opening-layer", args=[pk, "right"]), {"enter": "none", "exit": "slide"}, format="json")
        self.assertEqual(res.data["right_motion"], {"enter": "none", "exit": "slide"})

    def test_a_deleted_animation_takes_its_decoration_frames(self):
        pk = self.ready()
        for n in range(2):
            self.layer_frame(pk, "right", "abcdef12", n)
        self.finish_layer(pk, "right", "abcdef12", [40, 40])
        folder = os.path.join(MEDIA, OpeningStyle.objects.get(pk=pk).folder)
        self.assertEqual(self.client.delete(reverse("opening", args=[pk])).status_code, 204)
        self.assertFalse(os.path.exists(folder) and os.listdir(folder))

    def test_the_intro_can_loop_on_its_first_screen(self):
        pk = self.ready()
        # Only ever an animation, played as its frames: not a still picture, and it doesn't come in or go.
        self.assertIn("image", self.layer(pk, "idle").data)
        self.assertEqual(self.client.patch(reverse("opening-layer", args=[pk, "idle"]), {"enter": "slide"}, format="json").status_code, 400)
        for n in range(3):
            self.assertEqual(self.layer_frame(pk, "idle", "0a1b2c3d", n).status_code, 201)
        res = self.finish_layer(pk, "idle", "0a1b2c3d", [80, 80, 80])
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data["idle_frames"]["count"], 3)
        self.assertIsNotNone(res.data["idle"])
        res = self.client.patch(reverse("opening-layer", args=[pk, "idle"]), {"loops": 3, "smooth": True}, format="json")
        self.assertEqual((res.data["idle_frames"]["loops"], res.data["idle_frames"]["smooth"]), (3, True))
        self.assertNotIn("idle_motion", res.data)
        # Guests get it.
        self.client.force_authenticate(self.owner)
        self.assertEqual(self.save_invite({"intro": pk}).data["openings"][str(pk)]["idle_frames"]["count"], 3)
        self.client.force_authenticate(self.admin)
        # Removed: its frames go.
        res = self.client.delete(reverse("opening-layer", args=[pk, "idle"]))
        self.assertEqual((res.data["idle"], res.data["idle_frames"]), (None, None))
        self.assertEqual(self.layer_files(pk, "idle"), [])

    def test_the_overlay_goes_in_front_of_the_words_or_behind_them_on_each_screen(self):
        pk = self.ready()
        url = reverse("opening-layer", args=[pk, "background"])
        self.assertIs(self.client.get(reverse("opening", args=[pk])).data["background_front"], True)  # as before
        self.assertIn("front", self.client.patch(url, {"front": "no"}, format="json").data)
        self.assertIn("front", self.client.patch(reverse("opening-layer", args=[pk, "left"]), {"front": False}, format="json").data)
        res = self.client.patch(url, {"front": False}, format="json")
        self.assertEqual(res.status_code, 200)
        self.assertIs(res.data["background_front"], False)
        # Kept when the picture is replaced or removed (it is how this animation's overlay is meant).
        self.layer(pk, "background")
        self.client.delete(url)
        self.assertIs(self.client.get(reverse("opening", args=[pk])).data["background_front"], False)

        # A laptop version has its own, the phone's staying as it is.
        token = "c0ffee00"
        for n in range(3):
            self.screen_frame(pk, "desktop", token, n)
        self.finish_screen(pk, "desktop", token, 3)
        self.assertIs(self.client.get(reverse("opening", args=[pk])).data["screens"]["desktop"]["background_front"], True)
        res = self.client.patch(reverse("opening-screen-layer", args=[pk, "desktop", "background"]), {"front": False}, format="json")
        self.assertIs(res.data["screens"]["desktop"]["background_front"], False)
        res = self.client.patch(url, {"front": True}, format="json")
        self.assertEqual((res.data["background_front"], res.data["screens"]["desktop"]["background_front"]), (True, False))

        # Guests get it with the invitation (only by the platform admin, as the rest of the animation).
        self.client.force_authenticate(self.owner)
        self.assertEqual(self.client.patch(url, {"front": False}, format="json").status_code, 403)

    # Tablet and laptop versions: their own frames and end scene, played on a screen closer to their shape.

    def screen_frame(self, pk, screen, token, n, data=WEBP, name="f.webp"):
        url = reverse("opening-screen-frame", args=[pk, screen, token, n])
        return self.client.put(url, {"frame": SimpleUploadedFile(name, data)}, format="multipart")

    def finish_screen(self, pk, screen, token, frames, width=1920, height=1080):
        body = {"token": token, "frame_count": frames, "width": width, "height": height}
        return self.client.post(reverse("opening-screen-finish", args=[pk, screen]), body, format="json")

    def screen_files(self, pk, screen):
        folder = os.path.join(MEDIA, OpeningStyle.objects.get(pk=pk).folder, screen)
        return sorted(os.listdir(folder)) if os.path.isdir(folder) else []

    def test_a_ready_animation_takes_a_laptop_version_that_guests_get(self):
        pk = self.ready()
        self.assertEqual(self.client.get(reverse("opening", args=[pk])).data["screens"], {})
        token = "c0ffee00"
        for n in range(3):
            self.assertEqual(self.screen_frame(pk, "desktop", token, n).status_code, 201)
        # Checked: the screen, the set's name, the format, every frame there, the shape.
        self.assertEqual(self.screen_frame(pk, "phone", token, 0).status_code, 400)
        self.assertEqual(self.screen_frame(pk, "watch", token, 0).status_code, 400)
        self.assertEqual(self.screen_frame(pk, "desktop", "NOT-HEX", 0).status_code, 400)
        self.assertEqual(self.screen_frame(pk, "desktop", token, 3, PNG, "f.png").status_code, 400)
        self.assertIn("frames", self.finish_screen(pk, "desktop", token, 4).data)
        self.assertIn("width", self.finish_screen(pk, "desktop", token, 3, width=0).data)
        # Not played before it's finished; a layer waits for its frames.
        self.assertEqual(self.client.get(reverse("opening", args=[pk])).data["screens"], {})
        res = self.client.put(reverse("opening-screen-layer", args=[pk, "desktop", "background"]), {"image": SimpleUploadedFile("b.png", PNG)}, format="multipart")
        self.assertIn("screen", res.data)

        res = self.finish_screen(pk, "desktop", token, 3)
        self.assertEqual(res.status_code, 200)
        desktop = res.data["screens"]["desktop"]
        self.assertEqual((desktop["frame_count"], desktop["width"], desktop["height"]), (3, 1920, 1080))
        self.assertTrue(desktop["frames_url"].endswith(f"/desktop/f-{token}-{{n}}.webp"))
        self.assertIsNone(desktop["background"])
        self.assertNotIn("tablet", res.data["screens"])
        # The phone's (the style's own) are as they were.
        self.assertEqual(res.data["frame_count"], 2)
        self.assertIsNotNone(res.data["background"])

        # Its own end scene, and motion shared with the phone's.
        res = self.client.put(reverse("opening-screen-layer", args=[pk, "desktop", "background"]), {"image": SimpleUploadedFile("b.png", PNG)}, format="multipart")
        self.assertIsNotNone(res.data["screens"]["desktop"]["background"])
        url = reverse("opening-screen-layer-frame", args=[pk, "desktop", "idle", "0a1b2c3d", 0])
        for n in range(2):
            url = reverse("opening-screen-layer-frame", args=[pk, "desktop", "idle", "0a1b2c3d", n])
            self.assertEqual(self.client.put(url, {"frame": SimpleUploadedFile("f.webp", WEBP)}, format="multipart").status_code, 201)
        body = {"token": "0a1b2c3d", "durations": json.dumps([80, 80]), "image": SimpleUploadedFile("f0.webp", WEBP)}
        res = self.client.post(reverse("opening-screen-layer-finish", args=[pk, "desktop", "idle"]), body, format="multipart")
        self.assertEqual(res.data["screens"]["desktop"]["idle_frames"]["count"], 2)
        self.assertIsNone(res.data["idle_frames"])
        res = self.client.patch(reverse("opening-screen-layer", args=[pk, "desktop", "idle"]), {"loops": 2}, format="json")
        self.assertEqual(res.data["screens"]["desktop"]["idle_frames"]["loops"], 2)
        self.client.put(reverse("opening-screen-layer", args=[pk, "desktop", "left"]), {"image": SimpleUploadedFile("l.png", PNG)}, format="multipart")
        res = self.client.patch(reverse("opening-screen-layer", args=[pk, "desktop", "left"]), {"enter": "slide"}, format="json")
        self.assertEqual(res.data["left_motion"]["enter"], "slide")

        # Guests get it with the animation.
        self.client.force_authenticate(self.owner)
        opening = self.save_invite({"intro": pk}).data["openings"][str(pk)]
        self.assertEqual(opening["screens"]["desktop"]["frame_count"], 3)
        self.client.force_authenticate(self.admin)

        # Replaced: new addresses, and the old frames go (its end scene stays).
        for n in range(2):
            self.screen_frame(pk, "desktop", "beef0001", n, JPEG, "f.jpg")
        res = self.finish_screen(pk, "desktop", "beef0001", 2)
        desktop = res.data["screens"]["desktop"]
        self.assertTrue(desktop["frames_url"].endswith("/desktop/f-beef0001-{n}.jpg"))
        self.assertIsNotNone(desktop["background"])
        self.assertFalse([f for f in self.screen_files(pk, "desktop") if f.startswith(f"f-{token}-")])

        # Removed: its files go, and the screen plays the closest version left.
        res = self.client.delete(reverse("opening-screen", args=[pk, "desktop"]))
        self.assertEqual(res.data["screens"], {})
        self.assertEqual(self.screen_files(pk, "desktop"), [])

    def test_only_the_platform_admin_changes_a_version_and_deleting_the_animation_takes_them(self):
        pk = self.ready()
        for n in range(2):
            self.screen_frame(pk, "tablet", "aa00aa00", n)
        self.assertEqual(self.finish_screen(pk, "tablet", "aa00aa00", 2, 1536, 2048).status_code, 200)
        self.client.force_authenticate(self.owner)
        self.assertEqual(self.screen_frame(pk, "tablet", "bb00bb00", 0).status_code, 403)
        self.assertEqual(self.finish_screen(pk, "tablet", "aa00aa00", 2).status_code, 403)
        self.assertEqual(self.client.delete(reverse("opening-screen", args=[pk, "tablet"])).status_code, 403)
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.delete(reverse("opening-screen", args=[pk, "watch"])).status_code, 400)
        self.assertTrue(self.screen_files(pk, "tablet"))
        folder = os.path.join(MEDIA, OpeningStyle.objects.get(pk=pk).folder)
        self.assertEqual(self.client.delete(reverse("opening", args=[pk])).status_code, 204)
        self.assertFalse(os.path.isdir(folder) and any(files for _, _, files in os.walk(folder)))
