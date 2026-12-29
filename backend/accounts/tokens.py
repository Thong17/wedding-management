"""The app's login tokens (simplejwt), and what ends them.

- Each token carries a mark of the user's password (SIMPLE_JWT CHECK_REVOKE_TOKEN), so changing or resetting a
  password ends every login made with the old one, on every device. Whoever changes their own password gets a
  new pair in the answer, so their own session goes on.
- Logging out blacklists the refresh token (token_blacklist), so a copy of it can't be used afterwards.
- Refresh tokens aren't rotated: a gift desk losing its connection in the middle of a refresh, or a second tab
  refreshing at the same moment, would otherwise be logged out.
"""

from django.contrib.auth import get_user_model
from rest_framework import status
from rest_framework.exceptions import AuthenticationFailed
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.serializers import TokenRefreshSerializer
from rest_framework_simplejwt.settings import api_settings
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.utils import get_md5_hash_password
from rest_framework_simplejwt.views import TokenObtainPairView

from . import login_guard


def token_pair(user):
    refresh = RefreshToken.for_user(user)
    return {"access": str(refresh.access_token), "refresh": str(refresh)}


class LoginView(TokenObtainPairView):
    """POST {username, password} → {access, refresh}; 429 after too many attempts (accounts.login_guard)."""

    def post(self, request, *args, **kwargs):
        username = request.data.get("username")
        username = username if isinstance(username, str) else ""
        wait = login_guard.retry_after(request, username)
        if wait:
            response = Response({"detail": login_guard.MESSAGE, "code": "login_throttled"}, status=status.HTTP_429_TOO_MANY_REQUESTS)
            response["Retry-After"] = str(wait)
            return response
        try:
            response = super().post(request, *args, **kwargs)
        except AuthenticationFailed:
            login_guard.failed(request, username)
            raise
        if response.status_code == 200:
            login_guard.succeeded(request, username)
        return response


class RefreshSerializer(TokenRefreshSerializer):
    """simplejwt's refresh, which doesn't look at the password mark itself, also refuses a token whose password
    has since changed (else it would hand out access tokens that every request then refuses)."""

    def validate(self, attrs):
        refresh = self.token_class(attrs["refresh"])  # signature, expiry, blacklist
        user = get_user_model().objects.filter(pk=refresh.payload.get(api_settings.USER_ID_CLAIM)).first()
        if user is None or not api_settings.USER_AUTHENTICATION_RULE(user):
            raise AuthenticationFailed(self.error_messages["no_active_account"], "no_active_account")
        mark = refresh.payload.get(api_settings.REVOKE_TOKEN_CLAIM)
        if mark is None:
            # Made before tokens carried the mark: swapped for a pair that has it, so no one is logged out by
            # the update. (Tokens last 7 days, so after a week no such token is left.)
            return token_pair(user)
        if mark != get_md5_hash_password(user.password):
            raise AuthenticationFailed("The password was changed. Log in again.", "password_changed")
        return super().validate(attrs)


class LogoutView(APIView):
    """POST {refresh} → 204. The refresh token can't be used again. Always 204 (also for an expired or unknown
    token), so logging out never fails on the device."""

    authentication_classes = []
    permission_classes = [AllowAny]

    def post(self, request):
        value = request.data.get("refresh")
        if isinstance(value, str) and value:
            try:
                RefreshToken(value).blacklist()
            except TokenError:
                pass
        return Response(status=status.HTTP_204_NO_CONTENT)
