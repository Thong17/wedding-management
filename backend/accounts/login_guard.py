"""Limits on password guessing, for the app's login (POST /api/auth/token/) and Django admin's.

Only wrong passwords count (a good login costs nothing, and clears that username's count from that address).
A venue's gift desks often share one login over one Wi-Fi, so the tight limit is per username and address,
and the limit for a username from anywhere is only reached by someone guessing from many addresses:
- per address, any usernames:        30 wrong passwords in 15 minutes;
- per username, from one address:    10 wrong passwords in 15 minutes;
- per username, from any address:   100 wrong passwords in an hour.
Over any of them the login answers 429 (the password isn't checked) until that window has passed.

Counted in the "shared" cache (a database table), so every gunicorn worker sees the same counts and a restart
doesn't reset them.
"""

import hashlib

from django.core.cache import caches
from rest_framework.throttling import BaseThrottle

SHORT = 15 * 60
LONG = 60 * 60
PER_ADDRESS = 30
PER_USERNAME_AND_ADDRESS = 10
PER_USERNAME = 100
MESSAGE = "Too many wrong passwords. Wait 15 minutes and try again."


def _cache():
    return caches["shared"]


def _hash(*parts):
    return hashlib.sha256("\x00".join(parts).encode()).hexdigest()[:40]


def _address(request):
    # The same address DRF's own throttles use (X-Forwarded-For as Caddy sets it, else the connection's).
    return BaseThrottle().get_ident(request) or ""


def _keys(request, username):
    """(key, limit, window) for each count a wrong password adds to."""
    address, name = _address(request), username.strip().lower()
    return [
        (f"login:a:{_hash(address)}", PER_ADDRESS, SHORT),
        (f"login:ua:{_hash(name, address)}", PER_USERNAME_AND_ADDRESS, SHORT),
        (f"login:u:{_hash(name)}", PER_USERNAME, LONG),
    ]


def retry_after(request, username):
    """Seconds to wait if a limit is reached, else None."""
    cache = _cache()
    for key, limit, window in _keys(request, username):
        if cache.get(key, 0) >= limit:
            return window
    return None


def failed(request, username):
    cache = _cache()
    for key, _, window in _keys(request, username):
        # The window runs from the latest wrong password.
        cache.set(key, cache.get(key, 0) + 1, window)


def succeeded(request, username):
    # Only this username from this address: a good login elsewhere doesn't clear a guesser's count.
    key = _keys(request, username)[1][0]
    _cache().delete(key)


def guard_admin_login(view):
    """Django admin's login view, under the same limits."""
    from django.http import HttpResponse

    def login(request, extra_context=None):
        if request.method != "POST":
            return view(request, extra_context)
        username = request.POST.get("username", "")
        wait = retry_after(request, username)
        if wait:
            response = HttpResponse(MESSAGE, status=429, content_type="text/plain; charset=utf-8")
            response["Retry-After"] = str(wait)
            return response
        response = view(request, extra_context)
        # Logged in: a redirect onward. Refused: the form again (200).
        if response.status_code == 302 and request.user.is_authenticated:
            succeeded(request, username)
        elif response.status_code == 200:
            failed(request, username)
        return response

    return login
