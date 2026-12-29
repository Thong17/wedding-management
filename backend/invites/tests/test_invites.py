import base64
import shutil
import tempfile
from datetime import timedelta

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APITestCase

from events.models import Event, Guest, Permission
from events.tests.factories import assign, make_client, make_client_admin, make_user
from invites.models import EInvite, InviteImage
from invites.tests.khqr import khqr
from invites.tests.storage import TempBankQrStorage

# A real 1×1 PNG (uploads must be readable pictures: their metadata is stripped).
PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==")

MEDIA = tempfile.mkdtemp()


@override_settings(MEDIA_ROOT=MEDIA)
class InviteTests(TempBankQrStorage, APITestCase):
    """Designing an event's invitation, publishing it, and what guests can see without logging in."""

    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(MEDIA, ignore_errors=True)

    def setUp(self):
        self.org = make_client()
        self.owner = make_client_admin("owner", self.org)
        self.event = Event.objects.create(
            name="Sokha & Dara", date="2026-12-12", venue="Sokha Hotel", currency="USD", created_by=self.owner, client=self.org,
        )
        Guest.objects.create(event=self.event, full_name="Private Guest", phone="012 345 678")
        self.url = reverse("invite", args=[self.event.pk])
        self.client.force_authenticate(self.owner)

    def save(self, draft=None, revision=None, **extra):
        if draft is None:
            draft = self.client.get(self.url).data["draft"]
        if revision is None:
            revision = self.client.get(self.url).data["revision"]
        return self.client.put(self.url, {"draft": draft, "revision": revision, **extra}, format="json")

    def publish(self):
        revision = self.client.get(self.url).data["revision"]
        return self.client.post(reverse("invite-publish", args=[self.event.pk]), {"revision": revision}, format="json")

    def public(self, slug):
        self.client.force_authenticate(None)
        try:
            return self.client.get(reverse("public-invite", args=[slug]))
        finally:
            self.client.force_authenticate(self.owner)

    def upload_qr(self, payload=None, content=PNG):
        """A protected bank QR code (picture + its KHQR text); the response."""
        return self.client.post(
            reverse("invite-bank-qrs", args=[self.event.pk]),
            {"image": SimpleUploadedFile("qr.png", content), "payload": payload or khqr()}, format="multipart",
        )

    def upload(self, content=PNG, name="photo.png"):
        return self.client.post(
            reverse("invite-images", args=[self.event.pk]), {"image": SimpleUploadedFile(name, content)}, format="multipart",
        )

    # Editing

    def test_a_new_invite_starts_from_defaults_with_the_couple_s_names_from_the_event(self):
        data = self.client.get(self.url).data
        self.assertEqual((data["status"], data["revision"], data["slug"]), ("draft", 0, None))
        for lang in ("km", "en"):
            words = data["draft"]["content"]["text"][lang]
            self.assertEqual((words["partner1"], words["partner2"]), ("Sokha", "Dara"))
        self.assertEqual(data["draft"]["audio"], {"music": "musicbox", "volume": 60, "open_sound": True, "music_file": None})
        self.assertEqual(data["draft"]["animation"]["style"], "gatefold")
        self.assertFalse(EInvite.objects.exists())  # nothing stored until it is saved

    def test_a_wedding_invite_stays_classic_even_if_a_birthday_template_is_sent(self):
        self.assertEqual(self.event.event_type, "wedding")
        self.assertEqual(self.client.get(self.url).data["draft"]["template"], "classic")
        res = self.save({"template": "birthday"})
        self.assertEqual(res.data["draft"]["template"], "classic")

    def test_a_birthday_invite_has_one_honoree_a_party_look_and_a_party_programme(self):
        event = Event.objects.create(
            name="Bopha & friends", event_type="birthday", date="2026-12-20", created_by=self.owner, client=self.org,
        )
        url = reverse("invite", args=[event.pk])
        draft = self.client.get(url).data["draft"]
        self.assertEqual(draft["template"], "birthday")
        for lang in ("km", "en"):
            words = draft["content"]["text"][lang]
            self.assertEqual((words["partner1"], words["partner2"]), ("Bopha & friends", ""))  # not split into a couple
        self.assertEqual((draft["design"]["ornate_style"], draft["animation"]["emblem"]), ("party", "cake"))
        self.assertEqual(draft["content"]["timeline"][0]["text"]["en"]["title"], "Birthday party")
        self.assertEqual(len(draft["content"]["timeline"][0]["items"]), 3)
        draft["design"]["ornate_variant"] = "d"
        draft["content"]["text"]["en"]["partner2"] = "1st birthday"
        res = self.client.put(url, {"draft": draft, "revision": 0}, format="json")
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data["draft"]["design"]["ornate_variant"], "d")
        self.assertEqual(res.data["draft"]["content"]["text"]["en"]["partner2"], "1st birthday")

    def test_a_party_invite_has_its_title_a_black_and_gold_gala_look_and_an_evening_programme(self):
        event = Event.objects.create(
            name="Single Party 2026", event_type="party", date="2026-12-20", created_by=self.owner, client=self.org,
        )
        url = reverse("invite", args=[event.pk])
        draft = self.client.get(url).data["draft"]
        self.assertEqual(draft["template"], "party")
        for lang in ("km", "en"):
            words = draft["content"]["text"][lang]
            self.assertEqual((words["partner1"], words["partner2"]), ("Single Party 2026", ""))
        self.assertEqual((draft["design"]["ornate_style"], draft["design"]["background"]), ("gala", "#15120e"))
        self.assertEqual(draft["design"]["ornate_tone"], "classic")
        self.assertEqual(draft["content"]["timeline"][0]["text"]["en"]["title"], "Gala night")
        self.assertEqual(len(draft["content"]["timeline"][0]["items"]), 4)
        draft["content"]["text"]["en"]["partner2"] = "10th Anniversary Gala"
        draft["design"].update(ornate_variant="c", ornate_tone="premium")
        res = self.client.put(url, {"draft": draft, "revision": 0}, format="json")
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual((res.data["draft"]["template"], res.data["draft"]["design"]["ornate_style"]), ("party", "gala"))
        self.assertEqual(res.data["draft"]["content"]["text"]["en"]["partner2"], "10th Anniversary Gala")
        self.assertEqual((res.data["draft"]["design"]["ornate_variant"], res.data["draft"]["design"]["ornate_tone"]), ("c", "premium"))

    def test_the_cover_names_follow_the_old_single_names_size_until_set_on_their_own(self):
        res = self.save({"design": {"names_size": 130}})  # a design from before the cover had its own size
        self.assertEqual((res.data["draft"]["design"]["names_size"], res.data["draft"]["design"]["cover_names_size"]), (130, 130))
        draft = res.data["draft"]
        draft["design"]["cover_names_size"] = 90
        res = self.client.put(self.url, {"draft": draft, "revision": res.data["revision"]}, format="json")
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual((res.data["draft"]["design"]["names_size"], res.data["draft"]["design"]["cover_names_size"]), (130, 90))

    def test_the_space_at_the_top_and_bottom_of_the_invitation_is_kept_and_checked(self):
        design = lambda res: (res.data["draft"]["design"]["space_top_px"], res.data["draft"]["design"]["space_bottom"])
        self.assertEqual(design(self.save({"design": {}})), (None, 100))  # a design from before: as it was
        self.assertEqual(design(self.save({"design": {"space_top_px": None}})), (None, 100))
        res = self.save({"design": {"space_top_px": 100, "space_bottom": 250}})
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(design(res), (100, 250))
        for key, bad in (("space_top_px", -2), ("space_top_px", 102), ("space_top_px", 1.5), ("space_bottom", 310), ("space_bottom", "50")):
            with self.subTest(key=key, bad=bad):
                self.assertEqual(self.save({"design": {key: bad}}).status_code, 400)

    def test_saving_keeps_valid_values_drops_unknown_keys_and_fills_defaults(self):
        res = self.save({"design": {"background": "#112233", "nonsense": 1}, "content": {"text": {"en": {"greeting": "  Welcome  "}}}})
        self.assertEqual(res.status_code, 200)
        draft = res.data["draft"]
        self.assertEqual(draft["design"]["background"], "#112233")
        self.assertNotIn("nonsense", draft["design"])
        self.assertEqual(draft["content"]["text"]["en"]["greeting"], "Welcome")
        self.assertEqual(draft["design"]["font"], "classic")  # default filled in
        self.assertEqual(draft["design"]["ornate_variant"], "a")
        self.assertEqual((draft["content"]["backdrop_number"], draft["content"]["backdrop_suffix"]), ("", ""))
        self.assertEqual(
            tuple(draft["design"][f"cover_title_{key}"] for key in ("size_km", "size_en", "font_km", "font_en")),
            (100, 100, "default", "default"),
        )
        self.assertEqual(draft["content"]["text"]["km"]["cover_title"], "")
        self.assertIs(draft["animation"]["cover_guest"], True)
        again = self.client.put(self.url, {"draft": {"content": {"backdrop_number": " 10 ", "backdrop_suffix": "th"}}, "revision": 1}, format="json")
        self.assertEqual(again.status_code, 200, again.data)
        self.assertEqual((again.data["draft"]["content"]["backdrop_number"], again.data["draft"]["content"]["backdrop_suffix"]), ("10", "th"))
        self.assertEqual(draft["design"]["ornate_tone"], "plain")
        self.assertEqual(draft["design"]["ornate_frames"], ["hero", "names", "countdown", "programme", "moments", "maps", "gifts", "gallery"])
        self.assertEqual(res.data["revision"], 1)

    def test_ornate_frames_keep_the_chosen_areas_once_in_order(self):
        res = self.save({"version": 4, "design": {"ornate_frames": ["gallery", "names", "gallery"]}})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data["draft"]["design"]["ornate_frames"], ["names", "gallery"])
        res = self.save({"design": {"ornate_frames": []}}, revision=1)
        self.assertEqual(res.data["draft"]["design"]["ornate_frames"], [])

    def test_a_design_from_before_moments_had_their_own_area_keeps_them_ornate(self):
        # Before version 3, "programme" covered the programme's frame and its moments.
        old = {"version": 2, "design": {"ornate_frames": ["names", "programme", "gifts"]}}
        EInvite.objects.create(event=self.event, slug="old-frames", draft=old, published=old, revision=1)
        upgraded = ["names", "countdown", "programme", "moments", "gifts"]  # and the countdown follows the names (version 4)
        self.assertEqual(self.client.get(self.url).data["draft"]["design"]["ornate_frames"], upgraded)
        self.assertEqual(self.public("old-frames").data["design"]["ornate_frames"], upgraded)
        # Without "programme" there were no ornate moments, and today's designs keep what they chose.
        res = self.save({"version": 2, "design": {"ornate_frames": ["gifts"]}}, revision=1)
        self.assertEqual(res.data["draft"]["design"]["ornate_frames"], ["gifts"])
        res = self.save({"version": 4, "design": {"ornate_frames": ["programme"]}}, revision=2)
        self.assertEqual(res.data["draft"]["design"]["ornate_frames"], ["programme"])

    def test_a_design_from_before_the_countdown_had_its_own_area_keeps_it_as_the_names(self):
        # Before version 4, the countdown's boxes were ornate with the names.
        res = self.save({"version": 3, "design": {"ornate_frames": ["names", "gifts"]}}, revision=0)
        self.assertEqual(res.data["draft"]["design"]["ornate_frames"], ["names", "countdown", "gifts"])
        res = self.save({"version": 3, "design": {"ornate_frames": ["gifts"]}}, revision=1)
        self.assertEqual(res.data["draft"]["design"]["ornate_frames"], ["gifts"])
        res = self.save({"version": 4, "design": {"ornate_frames": ["names"]}}, revision=2)  # today's: as chosen
        self.assertEqual(res.data["draft"]["design"]["ornate_frames"], ["names"])

    def test_invalid_values_are_refused_by_field(self):
        cases = [
            ({"design": {"background": "red"}}, "design.background"),
            ({"design": {"font": "comic-sans"}}, "design.font"),
            ({"design": {"ornate_frames": ["names", "everywhere"]}}, "design.ornate_frames"),
            ({"design": {"ornate_frames": "names"}}, "design.ornate_frames"),
            ({"design": {"route_style": "zigzag"}}, "design.route_style"),
            ({"design": {"ornate_style": "baroque"}}, "design.ornate_style"),
            ({"design": {"names_size": 400}}, "design.names_size"),
            ({"design": {"ornate_variant": "z"}}, "design.ornate_variant"),
            ({"content": {"backdrop_number": "12345"}}, "content.backdrop_number"),
            ({"design": {"cover_title_font_en": "comic"}}, "design.cover_title_font_en"),
            ({"animation": {"cover_guest": "no"}}, "animation.cover_guest"),
            ({"design": {"cover_title_size_km": 500}}, "design.cover_title_size_km"),
            ({"design": {"ornate_tone": "neon"}}, "design.ornate_tone"),
            ({"design": {"hero_y": -5}}, "design.hero_y"),
            ({"content": {"timeline": [{"maps_url": "javascript:alert(1)"}]}}, "content.timeline.0.maps_url"),
            ({"content": {"gallery": [999]}}, "content.gallery"),
            ({"content": {"text": {"en": {"title": "x" * 121}}}}, "content.text.en.title"),
            ({"audio": {"music": "rock"}}, "audio.music"),
            ({"audio": {"volume": 101}}, "audio.volume"),
            ({"audio": {"music_file": 999}}, "audio.music_file"),
            ({"animation": {"enabled": "yes"}}, "animation.enabled"),
        ]
        for draft, field in cases:
            with self.subTest(field=field):
                res = self.save(draft, revision=0)
                self.assertEqual(res.status_code, 400)
                self.assertIn(field, res.data)

    def test_a_stale_revision_is_refused_with_the_current_version(self):
        self.save({}, revision=0)
        res = self.save({"content": {"text": {"en": {"title": "Late"}}}}, revision=0)
        self.assertEqual(res.status_code, 409)
        self.assertEqual(res.data["current"]["revision"], 1)

    def test_editing_needs_the_design_permission(self):
        designer, desk = make_user("designer", client=self.org), make_user("desk", client=self.org)
        assign(designer, self.event, permissions=[Permission.INVITE_EDIT])
        assign(desk, self.event, permissions=[Permission.GIFT_DESK])
        self.client.force_authenticate(desk)
        self.assertEqual(self.client.get(self.url).status_code, 403)
        self.assertEqual(self.upload().status_code, 403)
        self.client.force_authenticate(designer)
        self.assertEqual(self.client.get(self.url).status_code, 200)
        self.client.force_authenticate(make_user("outsider", client=self.org))
        self.assertIn(self.client.get(self.url).status_code, (403, 404))

    # Publishing

    def test_publishing_picks_a_link_and_guests_see_only_the_published_design(self):
        self.save({"content": {"text": {"en": {"title": "Our Wedding"}}}}, revision=0)
        res = self.publish()
        self.assertEqual(res.status_code, 200)
        slug = res.data["slug"]
        self.assertRegex(slug, r"^sokha-dara-[0-9a-f]{4}$")
        self.assertEqual((res.data["status"], res.data["has_changes"]), ("published", False))

        self.save({"content": {"text": {"en": {"title": "Changed, not published"}}}})
        self.assertTrue(self.client.get(self.url).data["has_changes"])
        public = self.public(slug)
        self.assertEqual(public.status_code, 200)
        self.assertEqual(public.data["content"]["text"]["en"]["title"], "Our Wedding")

        self.publish()  # republish
        self.assertEqual(self.public(slug).data["content"]["text"]["en"]["title"], "Changed, not published")
        self.assertEqual(self.client.get(self.url).data["slug"], slug)  # the link stays the same

    def test_publishing_needs_a_saved_draft(self):
        res = self.client.post(reverse("invite-publish", args=[self.event.pk]), {"revision": 0}, format="json")
        self.assertEqual(res.status_code, 400)

    def test_unpublishing_takes_the_page_down_but_keeps_the_link(self):
        self.save({}, revision=0)
        slug = self.publish().data["slug"]
        self.client.post(reverse("invite-unpublish", args=[self.event.pk]))
        self.assertEqual(self.public(slug).status_code, 404)
        self.assertEqual(self.publish().data["slug"], slug)
        self.assertEqual(self.public(slug).status_code, 200)

    def test_the_link_can_be_chosen_but_must_be_valid_and_free(self):
        self.assertEqual(self.save({}, revision=0, slug="sokha-and-dara").data["slug"], "sokha-and-dara")
        for bad in ("Has Spaces", "ab", "admin", "-dash-"):
            with self.subTest(slug=bad):
                self.assertEqual(self.save(slug=bad).status_code, 400)
        other = Event.objects.create(name="Other", date="2026-12-13", created_by=self.owner, client=self.org)
        EInvite.objects.create(event=other, slug="taken-link")
        self.assertEqual(self.save(slug="taken-link").status_code, 400)

    # The public page

    def test_the_public_page_has_the_event_date_and_venue_and_nothing_private(self):
        self.save({}, revision=0)
        slug = self.publish().data["slug"]
        data = self.public(slug).data
        # Of the event, only its date and venue (the card's own date, and its place without a programme).
        self.assertEqual(data["event"], {"date": "2026-12-12", "venue": "Sokha Hotel"})
        body = str(data)
        for private in ("Private Guest", "012 345 678", "owner", "Planner Co"):
            self.assertNotIn(private, body)
        for key in ("revision", "slug", "draft", "published"):
            self.assertNotIn(key, data)

    def test_the_public_page_may_be_cached_briefly(self):
        self.save({}, revision=0)
        slug = self.publish().data["slug"]
        self.assertIn("max-age=60", self.public(slug)["Cache-Control"])

    def test_drafts_and_unknown_links_are_not_found(self):
        self.save({}, revision=0, slug="still-a-draft")
        self.assertEqual(self.public("still-a-draft").status_code, 404)
        self.assertEqual(self.public("no-such-invite").status_code, 404)

    def test_the_public_page_ignores_a_bad_login_token(self):
        self.save({}, revision=0)
        slug = self.publish().data["slug"]
        self.client.force_authenticate(None)
        self.client.credentials(HTTP_AUTHORIZATION="Bearer not-a-real-token")
        self.assertEqual(self.client.get(reverse("public-invite", args=[slug])).status_code, 200)

    # Pictures

    def test_pictures_upload_and_appear_on_the_public_page_once_used(self):
        image_id = self.upload().data["id"]
        self.save({"content": {"gallery": [image_id], "hero_photo": image_id}}, revision=0)
        slug = self.publish().data["slug"]
        images = self.public(slug).data["images"]
        self.assertEqual(list(images), [str(image_id)])
        self.assertIn("/media/invites/", images[str(image_id)])

    def test_only_real_pictures_of_limited_size_are_accepted(self):
        self.assertEqual(self.upload(b"<html>not an image</html>", "x.png").status_code, 400)
        self.assertEqual(self.upload(PNG + b"\x00" * (5 * 1024 * 1024), "big.png").status_code, 400)
        self.assertEqual(self.upload().status_code, 201)
        self.assertEqual(self.upload(b"\x89PNG\r\n\x1a\n" + b"\x00" * 64, "damaged.png").status_code, 400)

    def test_pictures_are_stored_without_their_metadata(self):
        """A photo sent to the API directly (the app redraws its own) loses its EXIF: GPS, camera, date."""
        payload = b"Exif\x00\x00GPS 11.55N 104"
        exif = b"\xff\xe1" + (2 + len(payload)).to_bytes(2, "big") + payload
        scan = b"\xff\xda\x00\x08\x01\x01\x00\x00\x3f\x00\x12\x34"
        res = self.upload(b"\xff\xd8" + exif + scan + b"\xff\xd9", "qr.jpg")
        self.assertEqual(res.status_code, 201, res.data)
        with InviteImage.objects.get(id=res.data["id"]).file.open("rb") as f:
            self.assertEqual(f.read(), b"\xff\xd8" + scan + b"\xff\xd9")

    def test_pictures_no_longer_used_are_removed_with_their_files(self):
        used, unused = self.upload().data["id"], self.upload().data["id"]
        unused_file = InviteImage.objects.get(pk=unused).file
        path = unused_file.path
        InviteImage.objects.filter(pk=unused).update(created_at=timezone.now() - timedelta(days=2))
        self.save({"content": {"gallery": [used]}})
        self.assertEqual(list(InviteImage.objects.values_list("id", flat=True)), [used])
        self.assertFalse(unused_file.storage.exists(path))

    # Music and older designs

    def upload_song(self, content, name="song.mp3"):
        return self.client.post(
            reverse("invite-audio", args=[self.event.pk]), {"audio": SimpleUploadedFile(name, content)}, format="multipart",
        )

    def test_a_song_uploads_and_plays_on_the_public_page_once_chosen(self):
        song = self.upload_song(b"ID3" + b"\x00" * 64)
        self.assertEqual(song.status_code, 201)
        song_id = song.data["id"]
        # A song is not a picture, and a picture is not a song.
        self.assertEqual(self.save({"content": {"hero_photo": song_id}}, revision=0).status_code, 400)
        self.assertEqual(self.save({"audio": {"music": "upload", "music_file": song_id}}, revision=0).status_code, 200)
        slug = self.publish().data["slug"]
        data = self.public(slug).data
        self.assertEqual(data["audio"]["music_file"], song_id)
        self.assertTrue(data["images"][str(song_id)].endswith(".mp3"))

    def test_only_real_songs_of_limited_size_are_accepted(self):
        self.assertEqual(self.upload_song(PNG, "fake.mp3").status_code, 400)
        self.assertEqual(self.upload_song(b"ID3" + b"\x00" * (12 * 1024 * 1024), "big.mp3").status_code, 400)
        for content, ext in [(b"OggS" + b"\x00" * 32, "ogg"), (b"\x00\x00\x00\x20ftypM4A " + b"\x00" * 32, "m4a"), (b"RIFF\x00\x00\x00\x00WAVE" + b"\x00" * 32, "wav")]:
            with self.subTest(ext=ext):
                res = self.upload_song(content, f"song.{ext}")
                self.assertEqual(res.status_code, 201)
                self.assertTrue(res.data["url"].endswith(f".{ext}"))

    def test_a_design_from_before_bilingual_text_is_read_in_the_new_shape(self):
        old = {"version": 1, "content": {"language": "en", "title": "Old title", "partner1": "Sokha", "venue": "Old hall", "date": "2026-01-01"}}
        EInvite.objects.create(event=self.event, slug="old-design", draft=old, published=old, revision=1)
        draft = self.client.get(self.url).data["draft"]
        self.assertEqual(draft["content"]["text"]["en"]["title"], "Old title")
        public = self.public("old-design").data
        self.assertEqual(public["content"]["text"]["en"]["title"], "Old title")
        # Fields the editor no longer has (date, venue: the programme holds those now) are dropped.
        self.assertNotIn("venue", public["content"]["text"]["en"])
        self.assertNotIn("date", public["content"])
        self.assertEqual(public["event"]["venue"], "Sokha Hotel")
        # Saving it stores the new shape, every field filled in.
        saved = self.save(draft, revision=1).data["draft"]
        self.assertEqual(saved["version"], 4)
        self.assertEqual(saved["content"]["text"]["en"]["title"], "Old title")
        self.assertEqual(saved["content"]["text"]["km"]["title"], "")

    # The programme

    def test_the_programme_has_parts_each_with_its_place_map_and_moments(self):
        timeline = [
            {
                "date": "2026-12-12", "maps_url": "https://maps.app.goo.gl/home",
                "text": {"en": {"title": " Morning ", "place": "Bride's home"}, "km": {"title": "ពេលព្រឹក"}},
                "items": [
                    {"time": "06:30", "text": {"en": {"title": "Guests arrive"}}},
                    {"time": "07:00", "text": {"en": {"title": "Start"}}, "extra": 1},
                ],
            },
            {"text": {"en": {"title": "Evening"}}, "items": [{"time": "17:00", "text": {"en": {"title": "Guests arrive"}}}]},
        ]
        res = self.save({"content": {"timeline": timeline}}, revision=0)
        self.assertEqual(res.status_code, 200)
        morning, evening = res.data["draft"]["content"]["timeline"]
        self.assertEqual(
            {k: morning[k] for k in ("date", "maps_url", "text")},
            {
                "date": "2026-12-12", "maps_url": "https://maps.app.goo.gl/home",
                "text": {"km": {"title": "ពេលព្រឹក", "place": "", "address": ""}, "en": {"title": "Morning", "place": "Bride's home", "address": ""}},
            },
        )
        self.assertEqual(morning["items"][1], {"time": "07:00", "text": {"km": {"title": ""}, "en": {"title": "Start"}}})
        self.assertEqual((evening["date"], evening["maps_url"], len(evening["items"])), ("", "", 1))
        slug = self.publish().data["slug"]
        self.assertEqual(len(self.public(slug).data["content"]["timeline"][0]["items"]), 2)

    def test_programme_parts_and_moments_are_checked(self):
        cases = [
            ({"content": {"timeline": [{"maps_url": "ftp://x"}]}}, "content.timeline.0.maps_url"),
            ({"content": {"timeline": [{"date": "tomorrow"}]}}, "content.timeline.0.date"),
            ({"content": {"timeline": [{}, {"items": [{"time": "7pm"}]}]}}, "content.timeline.1.items.0.time"),
            ({"content": {"timeline": [{"items": [{"text": {"en": {"title": "x" * 161}}}]}]}}, "content.timeline.0.items.0.text.en.title"),
            ({"content": {"timeline": [{}] * 11}}, "content.timeline"),
            ({"content": {"timeline": [{"items": [{}] * 31}]}}, "content.timeline.0.items"),
        ]
        for draft, field in cases:
            with self.subTest(field=field):
                res = self.save(draft, revision=0)
                self.assertEqual(res.status_code, 400)
                self.assertIn(field, res.data)

    # Bank QR codes

    def test_up_to_two_bank_qr_codes_with_labels(self):
        aba, acleda, third = (self.upload_qr().data["id"] for _ in range(3))
        qrs = [{"qr": aba, "label": " ABA · Sokha "}, {"qr": acleda}]
        res = self.save({"content": {"bank_qrs": qrs}}, revision=0)
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data["draft"]["content"]["bank_qrs"], [{"qr": aba, "label": "ABA · Sokha"}, {"qr": acleda, "label": ""}])
        slug = self.publish().data["slug"]
        public = self.public(slug).data
        self.assertEqual(len(public["content"]["bank_qrs"]), 2)
        self.assertEqual(set(public["bank_qr_files"]), {str(aba), str(acleda)})  # their checked links are sent along
        self.assertEqual(self.save({"content": {"bank_qrs": [{"qr": aba}, {"qr": acleda}, {"qr": third}]}}).status_code, 400)

    def test_a_bank_qr_code_must_be_one_of_the_invite_s_pictures(self):
        song = self.client.post(
            reverse("invite-audio", args=[self.event.pk]), {"audio": SimpleUploadedFile("s.mp3", b"ID3" + b"\x00" * 64)}, format="multipart",
        ).data["id"]
        for image in (999, song, None, "1"):
            with self.subTest(image=image):
                res = self.save({"content": {"bank_qrs": [{"image": image}]}}, revision=0)
                self.assertEqual(res.status_code, 400)
                self.assertIn("content.bank_qrs.0.image", res.data)

    # The bank QR lock: only the event's owner may change the gift accounts while it is on

    def designer(self):
        user = make_user("designer", client=self.org)
        assign(user, self.event, permissions=[Permission.INVITE_EDIT])
        return user

    def set_lock(self, locked):
        return self.client.post(reverse("invite-bank-qr-lock", args=[self.event.pk]), {"locked": locked}, format="json")

    def with_owner_qr(self):
        """A published invite whose bank QR the owner chose; returns that code's id."""
        aba = self.upload_qr().data["id"]
        self.assertEqual(self.save({"content": {"bank_qrs": [{"qr": aba, "label": "ABA · Sokha"}]}}).status_code, 200)
        self.assertEqual(self.publish().status_code, 200)
        return aba

    def test_bank_qrs_are_locked_by_default_and_only_the_owner_manages_the_lock(self):
        data = self.client.get(self.url).data
        self.assertEqual((data["bank_qrs_locked"], data["can_manage_bank_qrs"]), (True, True))
        self.with_owner_qr()
        self.assertTrue(EInvite.objects.get(event=self.event).bank_qrs_locked)
        self.client.force_authenticate(self.designer())
        data = self.client.get(self.url).data
        self.assertEqual((data["bank_qrs_locked"], data["can_manage_bank_qrs"]), (True, False))
        self.assertEqual(self.set_lock(False).status_code, 403)
        self.assertTrue(EInvite.objects.get(event=self.event).bank_qrs_locked)

    def test_a_designer_cannot_change_locked_bank_qrs_but_can_edit_the_rest(self):
        aba = self.with_owner_qr()
        spare = self.upload_qr(khqr("other@aba", "SOMEONE ELSE")).data["id"]  # uploaded, not used
        self.client.force_authenticate(self.designer())
        self.assertEqual(self.upload().status_code, 201)  # other pictures may still be uploaded
        self.assertEqual(self.upload_qr().status_code, 403)  # but no bank QR codes
        draft = self.client.get(self.url).data["draft"]
        for qrs in ([{"qr": spare, "label": "ABA · Sokha"}], [{"qr": aba, "label": "ABA · Someone else"}], []):
            with self.subTest(qrs=qrs):
                res = self.save({**draft, "content": {**draft["content"], "bank_qrs": qrs}})
                self.assertEqual(res.status_code, 403)
                self.assertEqual(res.data["code"], "bank_qrs_locked")
        draft["content"]["text"]["en"]["message"] = "See you there"
        self.assertEqual(self.save(draft).status_code, 200)
        self.assertEqual(self.publish().status_code, 200)
        published = EInvite.objects.get(event=self.event).published
        self.assertEqual(published["content"]["bank_qrs"], [{"qr": aba, "label": "ABA · Sokha"}])

    def test_a_designer_cannot_add_bank_qrs_to_a_new_invite(self):
        self.client.force_authenticate(self.designer())
        self.assertEqual(self.upload_qr().status_code, 403)
        self.assertEqual(self.save({"content": {"bank_qrs": []}}).status_code, 200)  # the rest of the design is theirs

    def test_once_unlocked_a_designer_may_change_the_bank_qrs(self):
        self.with_owner_qr()
        self.assertEqual(self.set_lock(False).data["bank_qrs_locked"], False)
        designer = self.designer()
        self.client.force_authenticate(designer)
        theirs = self.upload_qr().data["id"]
        self.assertEqual(self.save({"content": {"bank_qrs": [{"qr": theirs}]}}).status_code, 200)
        self.assertEqual(self.publish().status_code, 200)
        self.client.force_authenticate(self.owner)
        self.assertEqual(self.set_lock(True).data["bank_qrs_locked"], True)

    def test_unpublished_bank_qr_changes_go_live_only_when_the_owner_publishes(self):
        self.with_owner_qr()
        self.set_lock(False)
        designer = self.designer()
        self.client.force_authenticate(designer)
        theirs = self.upload_qr().data["id"]
        self.save({"content": {"bank_qrs": [{"qr": theirs}]}})  # changed while unlocked, not published
        self.client.force_authenticate(self.owner)
        self.set_lock(True)
        self.client.force_authenticate(designer)
        res = self.publish()
        self.assertEqual((res.status_code, res.data["code"]), (403, "bank_qrs_locked"))
        self.client.force_authenticate(self.owner)
        self.assertEqual(self.publish().status_code, 200)  # the owner looked at it and publishes it

    def test_the_owner_may_change_bank_qrs_while_locked(self):
        self.with_owner_qr()
        new = self.upload_qr().data["id"]
        self.assertEqual(self.save({"content": {"bank_qrs": [{"qr": new, "label": "ACLEDA"}]}}).status_code, 200)
        self.assertEqual(self.publish().status_code, 200)

    def test_the_lock_must_be_true_or_false(self):
        self.assertEqual(self.set_lock("no").status_code, 400)

    # The Custom frame design: the organizer's own SVG corner, top ornament and divider

    def upload_svg(self, content, name="kbach.svg"):
        return self.client.post(
            reverse("invite-ornaments", args=[self.event.pk]), {"svg": SimpleUploadedFile(name, content)}, format="multipart",
        )

    def test_an_svg_ornament_uploads_cleaned_and_reaches_the_public_page_once_used(self):
        res = self.upload_svg(b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><script>alert(1)</script><path d="M2 14h7"/></svg>')
        self.assertEqual(res.status_code, 201)
        svg_id, markup = res.data["id"], res.data["markup"]
        self.assertTrue(res.data["url"].endswith(".svg"))
        self.assertNotIn("script", markup)
        stored = InviteImage.objects.get(pk=svg_id)
        self.assertEqual(stored.kind, InviteImage.Kind.SVG)
        with stored.file.open("rb") as f:
            self.assertEqual(f.read().decode(), markup)  # what is served is the cleaned drawing
        self.assertEqual(self.client.get(self.url).data["ornaments"], {})  # the editor gets only those in use
        unused = self.upload_svg(b'<svg viewBox="0 0 1 1"><path d="M0 0h1"/></svg>').data["id"]
        design = {"ornate_style": "khmer", "ornate_variant": "custom", "custom_corner": svg_id, "custom_divider": svg_id}
        self.assertEqual(self.save({"design": design}, revision=0).status_code, 200)
        self.assertEqual(self.client.get(self.url).data["ornaments"], {str(svg_id): markup})
        data = self.public(self.publish().data["slug"]).data
        self.assertEqual((data["design"]["ornate_variant"], data["design"]["custom_corner"], data["design"]["custom_top"]), ("custom", svg_id, None))
        self.assertEqual(data["ornaments"], {str(svg_id): markup})
        self.assertNotIn(str(unused), data["images"])

    def test_a_drawing_missing_from_storage_leaves_out_that_piece_not_the_invitation(self):
        svg_id = self.upload_svg(b'<svg viewBox="0 0 1 1"><path d="M0 0h1"/></svg>').data["id"]
        self.save({"design": {"ornate_style": "khmer", "ornate_variant": "custom", "custom_corner": svg_id}}, revision=0)
        slug = self.publish().data["slug"]
        stored = InviteImage.objects.get(pk=svg_id)
        stored.file.storage.delete(stored.file.name)
        with self.assertLogs("invites.views", "WARNING"):
            res = self.public(slug)
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data["ornaments"], {})

    def test_svg_ornament_fields_take_only_svg_uploads_and_pictures_take_no_svg(self):
        svg_id = self.upload_svg(b'<svg viewBox="0 0 1 1"><path d="M0 0h1"/></svg>').data["id"]
        picture = self.upload().data["id"]
        for field in ("custom_corner", "custom_top", "custom_divider"):
            with self.subTest(field=field):
                res = self.save({"design": {field: picture}}, revision=0)
                self.assertEqual(res.status_code, 400)
                self.assertEqual(str(res.data[f"design.{field}"]), "Unknown SVG.")
        self.assertEqual(self.save({"content": {"hero_photo": svg_id}}, revision=0).status_code, 400)

    def test_svg_ornaments_need_the_design_permission_and_a_usable_drawing(self):
        self.assertEqual(self.upload_svg(PNG, "fake.svg").status_code, 400)
        self.assertEqual(self.upload_svg(b"<html/>").status_code, 400)
        self.assertEqual(self.upload_svg(b" " * (1024 * 1024 + 1)).status_code, 400)  # refused before reading
        self.client.force_authenticate(make_user("desk2", client=self.org))
        self.assertIn(self.upload_svg(b'<svg viewBox="0 0 1 1"><path d="M0 0h1"/></svg>').status_code, (403, 404))

    def test_the_cover_s_guest_name_card_is_a_picture_or_an_svg(self):
        picture = self.upload().data["id"]
        svg_id = self.upload_svg(b'<svg viewBox="0 0 4 1"><path d="M0 0h4"/></svg>').data["id"]
        song = self.upload_song(b"ID3" + b"\x00" * 64).data["id"]
        self.assertIsNone(self.client.get(self.url).data["draft"]["animation"]["cover_guest_card"])
        for card in (picture, svg_id):
            with self.subTest(card=card):
                res = self.save({"animation": {"cover_guest_card": card}})
                self.assertEqual(res.status_code, 200)
                self.assertEqual(res.data["draft"]["animation"]["cover_guest_card"], card)
        self.assertEqual(self.save({"animation": {"cover_guest_card": song}}).status_code, 400)
        data = self.public(self.publish().data["slug"]).data
        self.assertTrue(data["images"][str(svg_id)].endswith(".svg"))
        self.assertIn(str(svg_id), data["ornaments"])  # the page draws it (and can paint it gold)
        self.assertEqual((data["animation"]["cover_guest_card_tone"], data["animation"]["cover_guest_card_size"]), ("original", 80))

    def test_the_custom_corner_s_own_corner_is_kept_and_checked(self):
        res = self.save({"design": {"custom_corner_from": "br"}}, revision=0)
        self.assertEqual(res.data["draft"]["design"]["custom_corner_from"], "br")
        for field, value in (("custom_corner_from", "middle"), ("custom_corner_size", 30), ("custom_corner_size", 250), ("custom_corner_y", -40), ("custom_corner_y", 31)):
            with self.subTest(field=field, value=value):
                res = self.save({"design": {field: value}})
                self.assertEqual(res.status_code, 400)
                self.assertIn(f"design.{field}", res.data)
        res = self.save({"design": {"custom_corner_size": 150, "custom_corner_y": -12}})
        self.assertEqual((res.data["draft"]["design"]["custom_corner_size"], res.data["draft"]["design"]["custom_corner_y"]), (150, -12))

    def test_the_guest_name_card_s_tone_and_size_are_checked(self):
        res = self.save({"animation": {"cover_guest_card_tone": "foil", "cover_guest_card_size": 55}}, revision=0)
        self.assertEqual((res.data["draft"]["animation"]["cover_guest_card_tone"], res.data["draft"]["animation"]["cover_guest_card_size"]), ("foil", 55))
        for field, value in (("cover_guest_card_tone", "neon"), ("cover_guest_card_size", 30), ("cover_guest_card_size", 120)):
            with self.subTest(field=field, value=value):
                res = self.save({"animation": {field: value}})
                self.assertEqual(res.status_code, 400)
                self.assertIn(f"animation.{field}", res.data)

    def test_the_particles_have_shapes_a_colour_an_amount_and_a_size(self):
        keys = ("particle_styles", "particle_color", "particle_amount", "particle_size")
        anim = lambda res: tuple(res.data["draft"]["animation"][k] for k in keys)
        self.assertEqual(anim(self.client.get(self.url)), ([], "", 100, 100))  # the look they always had
        res = self.save({"animation": {"particle_styles": ["stars", "petals"], "particle_color": "#F4C2D7", "particle_amount": 150, "particle_size": 250}}, revision=0)
        self.assertEqual(anim(res), (["petals", "stars"], "#f4c2d7", 150, 250))  # in the shapes' own order
        self.assertEqual(anim(self.save({"animation": {"particle_styles": [], "particle_color": ""}}))[:2], ([], ""))
        for field, value in (("particle_styles", ["bubbles"]), ("particle_styles", "snow"), ("particle_color", "pink"),
                             ("particle_amount", 10), ("particle_amount", 400), ("particle_size", 40), ("particle_size", 310)):
            with self.subTest(field=field, value=value):
                res = self.save({"animation": {field: value}})
                self.assertEqual(res.status_code, 400)
                self.assertIn(f"animation.{field}", res.data)

    def test_the_cover_has_a_decoration_in_front_of_its_words(self):
        self.assertIsNone(self.client.get(self.url).data["draft"]["animation"]["cover_decor"])
        pk = self.upload().data["id"]
        res = self.save({"animation": {"cover_decor": pk}}, revision=0)
        self.assertEqual(res.data["draft"]["animation"]["cover_decor"], pk)
        self.assertIn(str(pk), res.data["images"])
        self.assertIn("animation.cover_decor", self.save({"animation": {"cover_decor": 9999}}).data)

    def test_an_older_design_keeps_the_frame_and_shade_over_its_cover_picture(self):
        frame = lambda res: res.data["draft"]["animation"]["cover_frame"]
        self.assertFalse(frame(self.client.get(self.url)))  # a new design: the picture as it is
        self.assertTrue(frame(self.save({"animation": {"style": "envelope"}}, revision=0)))  # saved before the setting
        self.assertFalse(frame(self.save({"animation": {"cover_frame": False}})))
        self.assertTrue(frame(self.save({"animation": {"cover_frame": True}})))

    def test_a_new_cover_heading_takes_the_invitation_s_font_and_an_older_one_keeps_its_own(self):
        keys = ("cover_title_follow_km", "cover_title_follow_en", "cover_title_font_km", "cover_title_font_en")
        fonts = lambda res: tuple(res.data["draft"]["design"][k] for k in keys)
        # A new invitation follows its font; its own font stays one an older version knows ("default").
        self.assertEqual(fonts(self.client.get(self.url)), (True, True, "default", "default"))
        self.assertEqual(fonts(self.save({"design": {}}, revision=0)), (False, False, "default", "default"))  # saved without them
        res = self.save({"design": {"cover_title_follow_km": True, "cover_title_follow_en": False, "cover_title_font_en": "romantic"}})
        self.assertEqual(fonts(res), (True, False, "default", "romantic"))
        for value in ("invitation",):  # not a font: following is its own key
            with self.subTest(value=value):
                self.assertEqual(self.save({"design": {"cover_title_font_km": value}}).status_code, 400)
        self.assertEqual(self.save({"design": {"cover_title_follow_km": "yes"}}).status_code, 400)

    def test_the_cover_can_come_first_and_have_no_style_of_its_own(self):
        keys = ("cover_first", "cover_blend", "style")
        anim = lambda res: tuple(res.data["draft"]["animation"][k] for k in keys)
        self.assertEqual(anim(self.client.get(self.url)), (False, False, "gatefold"))  # as before
        res = self.save({"animation": {"cover_first": True, "cover_blend": True, "style": "fade"}}, revision=0)
        self.assertEqual(anim(res), (True, True, "fade"))  # the style is kept for a version without "None"
        for field, value in (("cover_first", "yes"), ("cover_blend", 1.5), ("style", "none")):
            with self.subTest(field=field, value=value):
                res = self.save({"animation": {field: value}})
                self.assertEqual(res.status_code, 400)
                self.assertIn(f"animation.{field}", res.data)

    def test_the_cover_can_go_without_its_border_and_move_its_lines_up_or_down(self):
        keys = ("cover_border", "cover_title_y_km", "cover_names_y_km", "cover_guest_y_en", "cover_hint_y_en")
        anim = lambda res: tuple(res.data["draft"]["animation"][k] for k in keys)
        self.assertEqual(anim(self.client.get(self.url)), (True, 0, 0, 0, 0))  # the cover as it was
        res = self.save({"animation": {"cover_border": False, "cover_title_y_km": -10, "cover_names_y_km": 5, "cover_guest_y_en": 50, "cover_hint_y_en": -50}}, revision=0)
        self.assertEqual(anim(res), (False, -10, 5, 50, -50))
        # Each language has its own: the other language's stay put.
        other = ("cover_title_y_en", "cover_names_y_en", "cover_guest_y_km", "cover_hint_y_km")
        self.assertEqual([res.data["draft"]["animation"][k] for k in other], [0, 0, 0, 0])
        for field, value in (("cover_border", "no"), ("cover_title_y_km", -51), ("cover_names_y_en", 51), ("cover_guest_y_km", 60), ("cover_hint_y_en", -70)):
            with self.subTest(field=field, value=value):
                res = self.save({"animation": {field: value}})
                self.assertEqual(res.status_code, 400)
                self.assertIn(f"animation.{field}", res.data)

    def test_the_cover_and_the_opened_invitation_each_lock_to_a_language(self):
        locks = lambda res: (res.data["draft"]["animation"]["cover_language_lock"], res.data["draft"]["content"]["language_lock"])
        self.assertEqual(locks(self.client.get(self.url)), ("", ""))  # guests can switch, as before
        res = self.save({"animation": {"cover_language_lock": "en"}, "content": {"language_lock": "km"}}, revision=0)
        self.assertEqual(locks(res), ("en", "km"))  # each its own
        self.assertEqual(locks(self.save({"animation": {"cover_language_lock": ""}, "content": {"language_lock": "km"}})), ("", "km"))
        for section, field in (("animation", "cover_language_lock"), ("content", "language_lock")):
            with self.subTest(field=field):
                res = self.save({section: {field: "fr"}})
                self.assertEqual(res.status_code, 400)
                self.assertIn(f"{section}.{field}", res.data)

    def test_the_end_scene_card_has_a_blur_and_a_colour(self):
        keys = ("card_blur", "card_color", "card_opacity")
        anim = lambda res: tuple(res.data["draft"]["animation"][k] for k in keys)
        self.assertEqual(anim(self.client.get(self.url)), (6, "", 12))  # the look it had
        self.assertEqual(anim(self.save({"animation": {"card_blur": 14, "card_color": "#FFFFFF", "card_opacity": 40}}, revision=0)), (14, "#ffffff", 40))
        for field, value in (("card_blur", -1), ("card_blur", 21), ("card_color", "white"), ("card_opacity", 95)):
            with self.subTest(field=field, value=value):
                res = self.save({"animation": {field: value}})
                self.assertEqual(res.status_code, 400)
                self.assertIn(f"animation.{field}", res.data)

    def test_the_guest_name_s_size_and_place_on_the_card_are_its_own(self):
        anim = lambda res: (res.data["draft"]["animation"]["cover_guest_name_size"], res.data["draft"]["animation"]["cover_guest_name_y"])
        self.assertEqual(anim(self.client.get(self.url)), (100, 0))
        res = self.save({"animation": {"cover_guest_name_size": 130, "cover_guest_name_y": -12}}, revision=0)
        self.assertEqual(anim(res), (130, -12))
        for field, value in (("cover_guest_name_size", 40), ("cover_guest_name_size", 170), ("cover_guest_name_y", -31), ("cover_guest_name_y", 31)):
            with self.subTest(field=field, value=value):
                res = self.save({"animation": {field: value}})
                self.assertEqual(res.status_code, 400)
                self.assertIn(f"animation.{field}", res.data)
        # A design saved before: its name on a card stays the size it was (it grew and shrank with the card).
        card = self.upload().data["id"]
        res = self.save({"animation": {"cover_guest_card": card, "cover_guest_card_size": 60}})
        self.assertEqual(anim(res), (75, 0))
        res = self.save({"animation": {"cover_guest_card": card, "cover_guest_card_size": 60, "cover_guest_name_size": 120}})
        self.assertEqual(anim(res)[0], 120)
        self.assertEqual(anim(self.save({"animation": {"cover_guest_card_size": 60}}))[0], 100)  # no card
