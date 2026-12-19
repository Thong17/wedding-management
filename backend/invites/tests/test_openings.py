import base64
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
