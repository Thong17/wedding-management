import base64
import shutil
import tempfile
from unittest import mock

from django.core.cache import cache
from django.core.files.storage import FileSystemStorage
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import SimpleTestCase, override_settings
from django.urls import reverse
from rest_framework.exceptions import ValidationError
from rest_framework.test import APITestCase

from events.models import Event, Permission
from events.tests.factories import assign, make_client, make_client_admin, make_user
from invites import guest_views
from invites.config import clean_config
from invites.models import InvitePhoto, InviteRsvp, InviteWish
from invites.richtext import MAX_TEXT, clean_wish

PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==")
# The leading bytes are all that's checked: a WebP and a HEIC header.
WEBP = b"RIFF\x24\x00\x00\x00WEBPVP8 " + b"\x00" * 40
HEIC = b"\x00\x00\x00\x18ftypheic\x00\x00\x00\x00mif1heic" + b"\x00" * 40
JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 60

MEDIA = tempfile.mkdtemp()


class FeaturesConfigTests(SimpleTestCase):
    """The design's functions block (features)."""

    def test_an_older_design_has_every_function_off_in_the_usual_order(self):
        features = clean_config({}, {})["features"]
        self.assertEqual(features["order"], ["rsvp", "outfit", "wishes", "photos"])
        self.assertFalse(any(features[key]["enabled"] for key in features["order"]))
        self.assertEqual(features["outfit"]["items"], [])

    def test_the_order_must_name_each_function_once(self):
        for order in (["rsvp", "outfit", "wishes"], ["rsvp", "rsvp", "wishes", "photos"], ["rsvp", "outfit", "wishes", "x"], "rsvp"):
            with self.subTest(order=order), self.assertRaises(ValidationError):
                clean_config({"features": {"order": order}}, {})
        order = ["photos", "wishes", "outfit", "rsvp"]
        self.assertEqual(clean_config({"features": {"order": order}}, {})["features"]["order"], order)

    def test_an_outfit_needs_a_colour_and_a_title_and_one_of_the_invite_s_pictures(self):
        item = {"color": "#C9A14A", "image": 7, "title_km": "", "title_en": " Gold "}
        cleaned = clean_config({"features": {"outfit": {"enabled": True, "items": [item]}}}, {7: "image"})["features"]["outfit"]
        self.assertEqual(cleaned["items"], [{"color": "#c9a14a", "image": 7, "title_km": "", "title_en": "Gold"}])
        for bad in ({**item, "color": "gold"}, {**item, "title_en": ""}, {**item, "image": 8}, {**item, "image": True}):
            with self.subTest(item=bad), self.assertRaises(ValidationError):
                clean_config({"features": {"outfit": {"items": [bad]}}}, {7: "image", 8: "audio"})
        with self.assertRaises(ValidationError):
            clean_config({"features": {"outfit": {"items": [item] * 13}}}, {7: "image"})


class RichTextTests(SimpleTestCase):
    """A guest's wish keeps only simple formatting."""

    def test_only_simple_formatting_is_kept_without_attributes(self):
        cases = {
            "<b>Hi</b> <script>alert(1)</script>there": "<b>Hi</b> there",
            '<p onclick="x" style="color:red">a<i>b</p>c': "<p>a<i>b</i></p>c",
            '<a href="javascript:x">link</a> &lt;b&gt;': "link &lt;b&gt;",
            "<strong>s</strong><em>e</em><u>u</u>": "<b>s</b><i>e</i><u>u</u>",
            "<ul><li>one<li>two</ul><li>three": "<ul><li>one</li><li>two</li></ul><p>three</p>",
            "<div>l1</div><div>l2<br>l3</div>": "<p>l1</p><p>l2<br>l3</p>",
            '<img src=x onerror="alert(1)">t<svg><text>z</text></svg>': "t",
            "<style>p{}</style><!-- c -->x": "x",
        }
        for given, kept in cases.items():
            with self.subTest(given=given):
                self.assertEqual(clean_wish(given), kept)

    def test_an_empty_or_too_long_wish_is_refused(self):
        for bad in ("", "  ", "<b></b>", "<script>x</script>", None, 5, "x" * (MAX_TEXT + 1)):
            with self.subTest(bad=bad), self.assertRaises(ValidationError):
                clean_wish(bad)
        self.assertEqual(clean_wish("<b>" + "x" * MAX_TEXT + "</b>"), "<b>" + "x" * MAX_TEXT + "</b>")


@override_settings(MEDIA_ROOT=MEDIA)
class GuestFunctionTests(APITestCase):
    """What guests send through the invitation's functions, and the organizer's view of it."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.private_root = tempfile.mkdtemp()
        cls._storage = mock.patch.object(InvitePhoto._meta.get_field("original"), "storage", FileSystemStorage(location=cls.private_root))
        cls._storage.start()

    @classmethod
    def tearDownClass(cls):
        cls._storage.stop()
        shutil.rmtree(cls.private_root, ignore_errors=True)
        shutil.rmtree(MEDIA, ignore_errors=True)
        super().tearDownClass()

    def setUp(self):
        cache.clear()  # the throttles
        self.org = make_client()
        self.owner = make_client_admin("owner", self.org)
        self.event = Event.objects.create(name="Sokha & Dara", date="2026-12-12", venue="Hotel", currency="USD", created_by=self.owner, client=self.org)
        self.client.force_authenticate(self.owner)
        self.slug = self.publish(rsvp=True, wishes=True, photos=True)
        self.client.force_authenticate(None)

    def publish(self, **on):
        url = reverse("invite", args=[self.event.pk])
        data = self.client.get(url).data
        draft = {**data["draft"], "features": {**data["draft"]["features"], **{k: {"enabled": v} for k, v in on.items()}}}
        saved = self.client.put(url, {"draft": draft, "revision": data["revision"]}, format="json")
        self.assertEqual(saved.status_code, 200, saved.data)
        res = self.client.post(reverse("invite-publish", args=[self.event.pk]), {"revision": saved.data["revision"]}, format="json")
        return res.data["slug"]

    def as_owner(self):
        self.client.force_authenticate(self.owner)

    def send_photo(self, original=JPEG, display=WEBP, name="Dara"):
        return self.client.post(reverse("public-invite-photos", args=[self.slug]), {
            "original": SimpleUploadedFile("IMG_0001.HEIC", original), "display": SimpleUploadedFile("d.webp", display),
            "name": name, "width": "2048", "height": "1536",
        }, format="multipart")

    # RSVP

    def test_a_guest_replies_and_changes_their_reply_with_its_token(self):
        url = reverse("public-invite-rsvp", args=[self.slug])
        res = self.client.post(url, {"name": "  Sokha   Chan ", "count": 3}, format="json")
        self.assertEqual((res.status_code, res.data["name"], res.data["count"]), (200, "Sokha Chan", 3))
        res = self.client.post(url, {"name": "Sokha Chan", "count": 0, "token": res.data["token"]}, format="json")
        self.assertEqual(InviteRsvp.objects.get().count, 0)
        self.client.post(url, {"count": 2, "token": "not-a-token"}, format="json")  # a new reply
        self.assertEqual(InviteRsvp.objects.count(), 2)
        for count in (-1, 11, "3", True, None):
            with self.subTest(count=count):
                self.assertEqual(self.client.post(url, {"count": count}, format="json").status_code, 400)

        self.as_owner()
        data = self.client.get(reverse("invite-rsvps", args=[self.event.pk])).data
        self.assertEqual((data["coming"], data["replies"], data["declined"]), (2, 2, 1))
        self.assertEqual({r["name"] for r in data["results"]}, {"Sokha Chan", ""})

    def test_a_function_switched_off_or_not_published_takes_nothing(self):
        self.as_owner()
        self.publish(rsvp=False, wishes=True, photos=True)
        self.client.force_authenticate(None)
        self.assertEqual(self.client.post(reverse("public-invite-rsvp", args=[self.slug]), {"count": 1}, format="json").status_code, 404)
        self.as_owner()
        self.client.post(reverse("invite-unpublish", args=[self.event.pk]))
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get(reverse("public-invite-wishes", args=[self.slug])).status_code, 404)
        self.assertEqual(self.send_photo().status_code, 404)

    # Wishes

    def test_a_wish_shows_once_approved(self):
        url = reverse("public-invite-wishes", args=[self.slug])
        res = self.client.post(url, {"name": "Dara", "body": "<b>Congratulations</b><script>x</script>"}, format="json")
        self.assertEqual(res.status_code, 201)
        self.assertEqual(self.client.get(url).data["results"], [])
        self.assertEqual(self.client.post(url, {"body": "x" * (MAX_TEXT + 1)}, format="json").status_code, 400)

        self.as_owner()
        wish = self.client.get(reverse("invite-wishes", args=[self.event.pk])).data["results"][0]
        self.assertEqual((wish["body"], wish["approved"]), ("<b>Congratulations</b>", False))
        self.client.patch(reverse("invite-wish", args=[self.event.pk, wish["id"]]), {"approved": True}, format="json")
        self.client.force_authenticate(None)
        self.assertEqual([w["body"] for w in self.client.get(url).data["results"]], ["<b>Congratulations</b>"])

        self.as_owner()
        self.assertEqual(self.client.delete(reverse("invite-wish", args=[self.event.pk, wish["id"]])).status_code, 204)
        self.assertFalse(InviteWish.objects.exists())

    def test_wishes_come_a_page_at_a_time_newest_first(self):
        InviteWish.objects.bulk_create([InviteWish(invite=self.event.invite, body=f"<p>{n}</p>", approved=True) for n in range(25)])
        url = reverse("public-invite-wishes", args=[self.slug])
        first = self.client.get(url).data
        self.assertEqual((len(first["results"]), first["more"], first["results"][0]["body"]), (20, True, "<p>24</p>"))
        rest = self.client.get(url, {"before": first["results"][-1]["id"]}).data
        self.assertEqual((len(rest["results"]), rest["more"]), (5, False))

    # Photos

    def test_a_photo_shows_once_approved_and_the_organizer_downloads_it_as_taken(self):
        res = self.send_photo(original=HEIC)
        self.assertEqual(res.status_code, 201, res.data)
        url = reverse("public-invite-photos", args=[self.slug])
        self.assertEqual(self.client.get(url).data["results"], [])

        self.as_owner()
        photo = self.client.get(reverse("invite-photos", args=[self.event.pk])).data["results"][0]
        self.assertEqual((photo["approved"], photo["original_type"], photo["width"], photo["name"]), (False, "image/heic", 2048, "Dara"))
        self.client.patch(reverse("invite-photo", args=[self.event.pk, photo["id"]]), {"approved": True}, format="json")
        original = self.client.get(reverse("invite-photo-original", args=[self.event.pk, photo["id"]]))
        self.assertEqual((original.status_code, original["Content-Type"]), (200, "image/heic"))
        self.assertEqual(b"".join(original.streaming_content), HEIC)

        self.client.force_authenticate(None)
        shown = self.client.get(url).data["results"]
        self.assertEqual(len(shown), 1)
        self.assertTrue(shown[0]["url"].endswith(".webp"))
        self.assertNotIn("original", shown[0])
        # Only the organizer downloads the original.
        self.assertEqual(self.client.get(reverse("invite-photo-original", args=[self.event.pk, photo["id"]])).status_code, 401)

        stored = InvitePhoto.objects.get()
        files = (stored.display.storage, stored.display.name), (stored.original.storage, stored.original.name)
        self.as_owner()
        self.client.delete(reverse("invite-photo", args=[self.event.pk, photo["id"]]))
        for storage, name in files:
            self.assertFalse(storage.exists(name))

    def test_the_sender_sees_their_photo_while_it_waits_and_may_delete_it(self):
        sent = self.send_photo().data
        self.assertEqual((sent["approved"], sent["name"]), (False, "Dara"))
        mine = reverse("public-invite-my-photos", args=[self.slug])
        own = [{"id": sent["id"], "token": sent["token"]}]
        listed = self.client.post(mine, {"photos": own}, format="json").data["results"]
        self.assertEqual([(p["id"], p["approved"]) for p in listed], [(sent["id"], False)])
        self.assertNotIn("token", listed[0])
        # Not to others: the public list, a wrong key, someone else's photo.
        self.assertEqual(self.client.get(reverse("public-invite-photos", args=[self.slug])).data["results"], [])
        other = self.send_photo(name="").data
        wrong = [{"id": sent["id"], "token": other["token"]}, {"id": other["id"], "token": "nonsense"}, {"id": True, "token": sent["token"]}, "x"]
        self.assertEqual(self.client.post(mine, {"photos": wrong}, format="json").data["results"], [])
        self.assertEqual(self.client.post(mine, {"photos": "x"}, format="json").status_code, 400)

        # Approved: still theirs, no longer waiting.
        self.as_owner()
        self.client.patch(reverse("invite-photo", args=[self.event.pk, sent["id"]]), {"approved": True}, format="json")
        self.assertNotIn("token", self.client.get(reverse("invite-photos", args=[self.event.pk])).data["results"][0])
        self.client.force_authenticate(None)
        self.assertEqual(self.client.post(mine, {"photos": own}, format="json").data["results"][0]["approved"], True)

        # Deleting: only with its key; then gone, with its files.
        one = reverse("public-invite-my-photo", args=[self.slug, sent["id"]])
        self.assertEqual(self.client.delete(one, {"token": other["token"]}, format="json").status_code, 404)
        self.assertEqual(self.client.delete(one, {}, format="json").status_code, 404)
        stored = InvitePhoto.objects.get(id=sent["id"])
        files = (stored.display.storage, stored.display.name), (stored.original.storage, stored.original.name)
        self.assertEqual(self.client.delete(one, {"token": sent["token"]}, format="json").status_code, 204)
        self.assertFalse(InvitePhoto.objects.filter(id=sent["id"]).exists())
        for storage, name in files:
            self.assertFalse(storage.exists(name))
        self.assertEqual(self.client.post(mine, {"photos": own}, format="json").data["results"], [])
        self.assertTrue(InvitePhoto.objects.filter(id=other["id"]).exists())

    def test_a_photo_keeps_its_grid_copy_and_blurred_preview(self):
        url = reverse("public-invite-photos", args=[self.slug])
        tiny = "data:image/webp;base64,UklGRhIAAABXRUJQVlA4"
        def send(**extra):
            return self.client.post(url, {
                "original": SimpleUploadedFile("a.jpg", JPEG), "display": SimpleUploadedFile("d.webp", WEBP), **extra,
            }, format="multipart").data
        with_both = send(thumb=SimpleUploadedFile("t.webp", WEBP), blur=tiny)
        self.assertTrue(with_both["thumb"].endswith(".webp") and with_both["thumb"] != with_both["url"])
        self.assertEqual(with_both["blur"], tiny)
        # Without them (or with a preview that isn't a small picture): the guests' copy, and no preview.
        plain = send(blur="javascript:alert(1)")
        self.assertEqual((plain["thumb"], plain["blur"]), (plain["url"], ""))
        self.assertEqual(send(blur="data:image/webp;base64," + "A" * 3000)["blur"], "")
        self.assertEqual(send(blur="data:image/webp;base64,not base64!")["blur"], "")
        bad = self.client.post(url, {
            "original": SimpleUploadedFile("a.jpg", JPEG), "display": SimpleUploadedFile("d.webp", WEBP),
            "thumb": SimpleUploadedFile("t.txt", b"hello"),
        }, format="multipart")
        self.assertEqual(bad.status_code, 400)
        # Deleted: the grid's copy goes too.
        stored = InvitePhoto.objects.get(id=with_both["id"])
        thumb = (stored.thumb.storage, stored.thumb.name)
        stored.delete()
        self.assertFalse(thumb[0].exists(thumb[1]))

    def test_photos_are_checked_by_content_and_size(self):
        self.assertEqual(self.send_photo(original=b"not a photo").status_code, 400)
        self.assertEqual(self.send_photo(display=PNG).status_code, 400)  # the copy guests see: WebP or JPEG
        self.assertEqual(self.send_photo(display=JPEG).status_code, 201)
        with mock.patch.object(guest_views, "ORIGINAL_MAX_BYTES", 10):
            self.assertEqual(self.send_photo().status_code, 400)
        with mock.patch.object(guest_views, "MAX_PHOTOS", 1):
            self.assertEqual(self.send_photo().status_code, 400)

    # The organizer's side

    def test_only_those_who_design_the_invitation_see_and_moderate_what_guests_sent(self):
        InviteRsvp.objects.create(invite=self.event.invite, count=2)
        wish = InviteWish.objects.create(invite=self.event.invite, body="<p>x</p>")
        desk = make_user("desk", client=self.org)
        assign(desk, self.event, permissions=[Permission.GIFT_DESK])
        self.client.force_authenticate(desk)
        self.assertEqual(self.client.get(reverse("invite-rsvps", args=[self.event.pk])).status_code, 403)
        self.assertEqual(self.client.patch(reverse("invite-wish", args=[self.event.pk, wish.id]), {"approved": True}, format="json").status_code, 403)

        other = Event.objects.create(name="Other", date="2026-12-12", currency="USD", created_by=self.owner, client=self.org)
        self.as_owner()
        self.assertEqual(self.client.patch(reverse("invite-wish", args=[other.pk, wish.id]), {"approved": True}, format="json").status_code, 404)
        self.assertEqual(self.client.get(reverse("invite-rsvps", args=[other.pk])).data["replies"], 0)
