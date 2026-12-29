import base64
import shutil
import tempfile
from unittest import mock

from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.test import override_settings
from django.urls import reverse
from rest_framework.test import APITestCase

from events.models import Event
from events.tests.factories import make_client, make_client_admin
from invites import bank_qr
from invites.models import BankQr, EInvite, InviteImage
from invites.tests.khqr import khqr
from invites.tests.storage import TempBankQrStorage

PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==")
MEDIA = tempfile.mkdtemp()
TELEGRAM = {"TELEGRAM_BOT_TOKEN": "123:abc", "TELEGRAM_CHAT_ID": "42"}


@override_settings(MEDIA_ROOT=MEDIA)
class BankQrTests(TempBankQrStorage, APITestCase):
    """Protected bank QR codes: stored privately, served only through a link that checks the picture and its
    record on every request, refused (and reported) when either was changed."""

    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(MEDIA, ignore_errors=True)

    def setUp(self):
        cache.clear()
        self.org = make_client()
        self.owner = make_client_admin("owner", self.org)
        self.event = Event.objects.create(name="Sokha & Dara", date="2026-12-12", venue="V", currency="USD", created_by=self.owner, client=self.org)
        self.url = reverse("invite", args=[self.event.pk])
        self.client.force_authenticate(self.owner)

    def upload_qr(self, payload=None, content=PNG, name="qr.png"):
        return self.client.post(
            reverse("invite-bank-qrs", args=[self.event.pk]),
            {"image": SimpleUploadedFile(name, content), "payload": khqr() if payload is None else payload}, format="multipart",
        )

    def publish_with(self, qr_id):
        data = self.client.get(self.url).data
        draft = data["draft"]
        draft["content"]["bank_qrs"] = [{"qr": qr_id, "label": "ABA"}]
        res = self.client.put(self.url, {"draft": draft, "revision": data["revision"]}, format="json")
        self.assertEqual(res.status_code, 200, res.data)
        res = self.client.post(reverse("invite-publish", args=[self.event.pk]), {"revision": res.data["revision"]}, format="json")
        return res.data["slug"]

    def fetch(self, url, **headers):
        self.client.force_authenticate(None)
        try:
            return self.client.get(url, **headers)
        finally:
            self.client.force_authenticate(self.owner)

    # Upload

    def test_a_khqr_upload_is_stored_privately_with_its_hash_and_seal(self):
        res = self.upload_qr()
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(res.data["account_name"], "SOKHA CHAN")
        self.assertIn("/api/bank-qrs/", res.data["url"])
        qr = BankQr.objects.get(id=res.data["id"])
        self.assertRegex(qr.file.name, rf"^bank-qrs/{self.event.pk}/[0-9a-f]{{32}}\.png$")
        self.assertTrue(qr.file.path.startswith(self.private_root))  # not under MEDIA_ROOT, so never at /media/
        self.assertEqual((qr.payload, qr.sha256, qr.seal), (khqr(), bank_qr.sha256_of(PNG), bank_qr.seal_of(qr)))
        self.assertFalse(InviteImage.objects.exists())

    def test_only_a_bank_khqr_with_a_right_checksum_is_accepted(self):
        good = khqr()
        for payload in ("", "https://example.com/pay", good[:-1] + ("0" if good[-1] != "0" else "1"), "000201" + "x" * 600):
            with self.subTest(payload=payload[:20]):
                res = self.upload_qr(payload)
                self.assertEqual(res.status_code, 400)
                self.assertIn("payload", res.data)
        self.assertEqual(self.upload_qr(content=b"<html>").status_code, 400)
        self.assertFalse(BankQr.objects.exists())

    def test_a_khqr_with_its_name_counted_in_bytes_still_gives_the_account_name(self):
        name = "សុខា"  # Khmer: more UTF-8 bytes than characters
        from events.invite_qr import crc16
        body = "000201010211" + "2913" + "0009sokha@aba" + f"59{len(name.encode()):02d}{name}" + "6304"
        self.assertEqual(bank_qr.account_name(body + crc16(body)), name)

    # Serving and checking

    def test_the_link_serves_the_exact_picture_and_a_repeat_visit_gets_not_modified(self):
        res = self.upload_qr()
        url = res.data["url"]
        got = self.fetch(url)
        self.assertEqual(got.status_code, 200)
        self.assertEqual((got.content, got["Content-Type"]), (PNG, "image/png"))
        self.assertEqual(got["Cache-Control"], "no-cache")
        self.assertIn("sandbox", got["Content-Security-Policy"])
        again = self.fetch(url, HTTP_IF_NONE_MATCH=got["ETag"])
        self.assertEqual((again.status_code, again.content), (304, b""))
        # Its own type, not Django's text/html: with nosniff, browsers block a cross-origin "HTML" image.
        self.assertEqual(again["Content-Type"], "image/png")

    def test_a_made_up_or_altered_link_finds_nothing(self):
        qr_id = self.upload_qr().data["id"]
        token = bank_qr.signed_url(mock.Mock(build_absolute_uri=lambda p: p), BankQr.objects.get(id=qr_id)).split("/")[-2]
        for bad in (str(qr_id), f"{qr_id}:forged", token.replace(str(qr_id), str(qr_id + 1), 1)):
            with self.subTest(bad=bad):
                self.assertEqual(self.fetch(reverse("bank-qr-file", args=[bad])).status_code, 404)

    @override_settings(**TELEGRAM)
    def test_a_swapped_file_is_refused_logged_and_alerted_once(self):
        res = self.upload_qr()
        qr = BankQr.objects.get(id=res.data["id"])
        with open(qr.file.path, "wb") as f:  # someone overwrites the stored picture
            f.write(PNG + b"attacker")
        with mock.patch("accounts.alerts.urllib.request.urlopen") as urlopen, \
                mock.patch("accounts.alerts.threading.Thread", side_effect=_run_now), \
                self.assertLogs("security", "ERROR") as logs:
            first = self.fetch(res.data["url"])
            second = self.fetch(res.data["url"])
        for got in (first, second):
            self.assertEqual((got.status_code, got.data["code"]), (409, "bank_qr_invalid"))
        self.assertEqual(len(logs.records), 2)  # every refusal is logged
        self.assertIn("stored file was changed", logs.output[0])
        self.assertEqual(urlopen.call_count, 1)  # but Telegram hears about it once an hour
        request = urlopen.call_args.args[0]
        self.assertEqual(request.full_url, "https://api.telegram.org/bot123:abc/sendMessage")
        self.assertIn(f"Bank QR code {qr.id} of event {self.event.pk}", request.data.decode())

    def test_a_record_changed_in_the_database_is_refused(self):
        res = self.upload_qr()
        for field, value in (("payload", khqr("thief@aba", "THIEF")), ("sha256", "0" * 64)):
            with self.subTest(field=field):
                BankQr.objects.filter(id=res.data["id"]).update(**{field: value})
                with self.assertLogs("security", "ERROR") as logs:
                    self.assertEqual(self.fetch(res.data["url"]).status_code, 409)
                self.assertIn("seal doesn't match", logs.output[0])
                qr = BankQr.objects.get(id=res.data["id"])
                BankQr.objects.filter(id=qr.id).update(payload=khqr(), sha256=bank_qr.sha256_of(PNG))

    def test_a_missing_file_is_refused(self):
        res = self.upload_qr()
        BankQr.objects.get(id=res.data["id"]).file.delete(save=False)
        with self.assertLogs("security", "ERROR"):
            self.assertEqual(self.fetch(res.data["url"]).status_code, 409)

    def test_without_telegram_settings_it_is_only_logged(self):
        res = self.upload_qr()
        BankQr.objects.filter(id=res.data["id"]).update(sha256="0" * 64)
        with mock.patch("accounts.alerts.urllib.request.urlopen") as urlopen, self.assertLogs("security", "ERROR"):
            self.fetch(res.data["url"])
        urlopen.assert_not_called()

    # The invitation

    def test_guests_get_checked_links_only_for_the_codes_the_published_design_uses(self):
        used = self.upload_qr().data["id"]
        unused = self.upload_qr(khqr("other@aba", "OTHER")).data["id"]
        slug = self.publish_with(used)
        public = self.fetch(reverse("public-invite", args=[slug])).data
        self.assertEqual(public["content"]["bank_qrs"], [{"qr": used, "label": "ABA"}])
        self.assertEqual(set(public["bank_qr_files"]), {str(used)})
        self.assertEqual(public["bank_qr_files"][str(used)]["account_name"], "SOKHA CHAN")
        self.assertEqual(self.fetch(public["bank_qr_files"][str(used)]["url"]).status_code, 200)
        editor = self.client.get(self.url).data
        self.assertEqual(set(editor["bank_qr_files"]), {str(used), str(unused)})

    def test_another_invitations_code_cannot_be_used(self):
        other_event = Event.objects.create(name="X & Y", date="2026-12-12", venue="V", currency="USD", created_by=self.owner, client=self.org)
        other = self.client.post(
            reverse("invite-bank-qrs", args=[other_event.pk]), {"image": SimpleUploadedFile("q.png", PNG), "payload": khqr()}, format="multipart",
        ).data["id"]
        draft = self.client.get(self.url).data["draft"]
        draft["content"]["bank_qrs"] = [{"qr": other}]
        res = self.client.put(self.url, {"draft": draft, "revision": 0}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("content.bank_qrs.0.qr", res.data)

    def test_an_older_picture_code_stays_but_no_new_picture_code_can_be_added(self):
        legacy = self.client.post(
            reverse("invite-images", args=[self.event.pk]), {"image": SimpleUploadedFile("q.png", PNG)}, format="multipart",
        ).data["id"]
        new_picture = self.client.post(
            reverse("invite-images", args=[self.event.pk]), {"image": SimpleUploadedFile("q.png", PNG)}, format="multipart",
        ).data["id"]
        invite = EInvite.objects.get(event=self.event)
        invite.draft = {**self.client.get(self.url).data["draft"]}
        invite.draft["content"]["bank_qrs"] = [{"image": legacy, "label": "Old"}]  # as stored before protection
        invite.published = invite.draft
        invite.slug = "sokha-dara"
        invite.save()
        data = self.client.get(self.url).data
        res = self.client.put(self.url, {"draft": data["draft"], "revision": data["revision"]}, format="json")
        self.assertEqual(res.status_code, 200, res.data)  # kept on save
        public = self.fetch(reverse("public-invite", args=["sokha-dara"])).data
        self.assertEqual(public["content"]["bank_qrs"], [{"image": legacy, "label": "Old"}])
        self.assertIn(str(legacy), public["images"])  # shown from /media/ as before
        draft = res.data["draft"]
        draft["content"]["bank_qrs"] = [{"image": legacy}, {"image": new_picture}]
        res = self.client.put(self.url, {"draft": draft, "revision": res.data["revision"]}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("content.bank_qrs.1.image", res.data)

    def test_deleting_the_event_removes_the_private_file(self):
        qr = BankQr.objects.get(id=self.upload_qr().data["id"])
        path = qr.file.path
        self.event.delete()
        import os
        self.assertFalse(os.path.exists(path))

    # After the secret key changed

    def test_reseal_after_a_new_secret_key_keeps_changed_files_refused(self):
        good = BankQr.objects.get(id=self.upload_qr().data["id"])
        swapped = BankQr.objects.get(id=self.upload_qr(khqr("b@aba", "B")).data["id"])
        with open(swapped.file.path, "wb") as f:
            f.write(PNG + b"x")
        with override_settings(SECRET_KEY="a-new-secret-key-" + "x" * 40):
            self.assertIsNone(bank_qr.verify(good))  # the old seal no longer matches
            call_command("reseal_bank_qrs", stdout=_Null(), stderr=_Null())
            good.refresh_from_db()
            swapped.refresh_from_db()
            self.assertIsNotNone(bank_qr.verify(good))
            self.assertIsNone(bank_qr.verify(swapped))  # its file changed: not resealed without --accept
            call_command("reseal_bank_qrs", accept=[swapped.id], stdout=_Null(), stderr=_Null())
            swapped.refresh_from_db()
            self.assertIsNotNone(bank_qr.verify(swapped))


def _run_now(target, args=(), **kwargs):
    """Stands in for threading.Thread: runs the target when started."""
    return mock.Mock(start=lambda: target(*args))


class _Null:
    def write(self, *args):
        pass

    def flush(self):
        pass
