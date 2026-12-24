"""Login limits (accounts.login_guard) and what ends a login (accounts/tokens.py)."""

from unittest import mock

from rest_framework.test import APITestCase
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.settings import api_settings

from accounts import login_guard
from events.tests.factories import make_client, make_client_admin, make_platform_admin, make_user

TOKEN = "/api/auth/token/"
REFRESH = "/api/auth/token/refresh/"
ME = "/api/auth/me/"


class LoginLimitTests(APITestCase):
    def setUp(self):
        self.user = make_user("sokha")
        make_user("dara")

    def login(self, username, password, address="203.0.113.5"):
        return self.client.post(TOKEN, {"username": username, "password": password}, format="json", REMOTE_ADDR=address)

    def test_ten_wrong_passwords_lock_that_username_from_that_address_only(self):
        for _ in range(login_guard.PER_USERNAME_AND_ADDRESS):
            self.assertEqual(self.login("sokha", "wrong").status_code, 401)
        res = self.login("sokha", "pw-123456")  # even the right password
        self.assertEqual((res.status_code, res.data["code"]), (429, "login_throttled"))
        self.assertEqual(res["Retry-After"], str(login_guard.SHORT))
        self.assertEqual(self.login("SOKHA ", "pw-123456").status_code, 429)  # the same name
        # The couple's other desks, elsewhere, and other logins on this Wi-Fi still log in.
        self.assertEqual(self.login("sokha", "pw-123456", "198.51.100.1").status_code, 200)
        self.assertEqual(self.login("dara", "pw-123456").status_code, 200)

    def test_good_logins_never_count(self):
        for _ in range(login_guard.PER_ADDRESS + 5):
            self.assertEqual(self.login("sokha", "pw-123456").status_code, 200)

    def test_a_good_login_clears_the_failures(self):
        for _ in range(login_guard.PER_USERNAME_AND_ADDRESS - 1):
            self.login("sokha", "wrong")
        self.assertEqual(self.login("sokha", "pw-123456").status_code, 200)
        for _ in range(login_guard.PER_USERNAME_AND_ADDRESS - 1):
            self.login("sokha", "wrong")
        self.assertEqual(self.login("sokha", "pw-123456").status_code, 200)

    @mock.patch.object(login_guard, "PER_USERNAME", 6)
    def test_guessing_one_username_from_many_addresses_is_limited(self):
        for n in range(6):
            self.login("sokha", "wrong", f"203.0.113.{n}")
        res = self.login("sokha", "pw-123456", "198.51.100.1")
        self.assertEqual((res.status_code, res["Retry-After"]), (429, str(login_guard.LONG)))

    @mock.patch.object(login_guard, "PER_ADDRESS", 5)
    def test_an_address_is_limited_however_many_usernames_it_tries(self):
        for n in range(5):
            self.login(f"nobody{n}", "wrong")
        self.assertEqual(self.login("sokha", "pw-123456").status_code, 429)
        self.assertEqual(self.login("sokha", "pw-123456", "198.51.100.1").status_code, 200)

    def test_the_admin_login_is_limited_too(self):
        make_platform_admin("root")
        for _ in range(login_guard.PER_USERNAME_AND_ADDRESS):
            res = self.client.post("/admin/login/", {"username": "root", "password": "wrong"})
            self.assertEqual(res.status_code, 200)  # the form again
        self.assertEqual(self.client.post("/admin/login/", {"username": "root", "password": "pw-123456"}).status_code, 429)
        self.assertEqual(self.client.get("/admin/login/").status_code, 200)

    def test_the_admin_login_still_logs_in(self):
        make_platform_admin("root")
        res = self.client.post("/admin/login/?next=/admin/", {"username": "root", "password": "pw-123456"})
        self.assertEqual(res.status_code, 302)


class EndingLoginsTests(APITestCase):
    def setUp(self):
        self.client_org = make_client("Angkor Weddings")
        self.admin = make_client_admin("admin", self.client_org)
        self.user = make_user("sokha", client=self.client_org)

    def tokens(self, username="sokha", password="pw-123456"):
        res = self.client.post(TOKEN, {"username": username, "password": password}, format="json")
        self.assertEqual(res.status_code, 200)
        return res.data

    def me(self, access):
        return self.client.get(ME, HTTP_AUTHORIZATION=f"Bearer {access}").status_code

    def refresh(self, refresh):
        return self.client.post(REFRESH, {"refresh": refresh}, format="json")

    def test_changing_the_password_ends_other_logins_and_keeps_this_one(self):
        phone, laptop = self.tokens(), self.tokens()
        res = self.client.post("/api/auth/password/", {"current_password": "pw-123456", "new_password": "New-password-42"},
                               format="json", HTTP_AUTHORIZATION=f"Bearer {laptop['access']}")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(self.me(phone["access"]), 401)
        self.assertEqual(self.refresh(phone["refresh"]).status_code, 401)
        self.assertEqual(self.me(res.data["access"]), 200)  # the laptop carries on with its new pair
        self.assertEqual(self.refresh(res.data["refresh"]).status_code, 200)

    def test_a_reset_by_an_admin_ends_the_users_logins(self):
        phone = self.tokens()
        admin = self.tokens("admin")
        res = self.client.post(f"/api/users/{self.user.pk}/reset-password/", {"password": "New-password-42"},
                               format="json", HTTP_AUTHORIZATION=f"Bearer {admin['access']}")
        self.assertEqual(res.status_code, 204)
        self.assertEqual(self.me(phone["access"]), 401)
        self.assertEqual(self.refresh(phone["refresh"]).status_code, 401)
        self.assertEqual(self.me(admin["access"]), 200)

    def test_logging_out_ends_the_refresh_token(self):
        phone = self.tokens()
        self.assertEqual(self.refresh(phone["refresh"]).status_code, 200)
        self.assertEqual(self.client.post("/api/auth/logout/", {"refresh": phone["refresh"]}, format="json").status_code, 204)
        self.assertEqual(self.refresh(phone["refresh"]).status_code, 401)
        # Never fails on the device: an unknown or missing token is fine too.
        self.assertEqual(self.client.post("/api/auth/logout/", {"refresh": "nonsense"}, format="json").status_code, 204)
        self.assertEqual(self.client.post("/api/auth/logout/", {}, format="json").status_code, 204)

    def test_a_deactivated_login_is_ended(self):
        phone = self.tokens()
        self.user.is_active = False
        self.user.save()
        self.assertEqual(self.me(phone["access"]), 401)
        self.assertEqual(self.refresh(phone["refresh"]).status_code, 401)

    def test_a_token_from_before_the_update_is_swapped_not_refused(self):
        old = RefreshToken.for_user(self.user)
        del old[api_settings.REVOKE_TOKEN_CLAIM]
        res = self.refresh(str(old))
        self.assertEqual(res.status_code, 200)
        self.assertEqual(self.me(res.data["access"]), 200)
        self.assertIn(api_settings.REVOKE_TOKEN_CLAIM, RefreshToken(res.data["refresh"]).payload)
