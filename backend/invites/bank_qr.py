"""Protected bank QR codes: the seal that ties a stored picture to its record, the check run on every
request for it, and the signed links guests load it from.

A swap goes unnoticed only with write access to the storage and the database and the server's secret
key together (in effect, a compromised server: the same key signs logins).
"""

import hashlib
import hmac

from django.core import signing
from django.urls import reverse
from django.utils.crypto import salted_hmac

_SEAL_SALT = "invites.bank_qr.seal"
_URL_SALT = "invites.bank_qr.url"


def sha256_of(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def seal_of(qr) -> str:
    """HMAC (server secret key) over what must not change: which record, whose invite, the file's hash
    and the KHQR text."""
    return salted_hmac(_SEAL_SALT, f"{qr.id}:{qr.invite_id}:{qr.sha256}:{qr.payload}", algorithm="sha256").hexdigest()


def verify(qr):
    """The stored picture's bytes if both the file and the record are as they were sealed; else None
    (also when the file is missing or can't be read)."""
    if not hmac.compare_digest(seal_of(qr), qr.seal or ""):
        return None
    try:
        with qr.file.open("rb") as f:
            data = f.read()
    except (OSError, ValueError):
        return None
    return data if hmac.compare_digest(sha256_of(data), qr.sha256) else None


def failure_reason(qr) -> str:
    """Why `verify` failed, for the log and the alert."""
    if not hmac.compare_digest(seal_of(qr), qr.seal or ""):
        return "the record's seal doesn't match (its KHQR text or file hash was changed in the database)"
    try:
        with qr.file.open("rb") as f:
            actual = sha256_of(f.read())
    except (OSError, ValueError):
        return "the stored file is missing or unreadable"
    return f"the stored file was changed (sha256 {actual[:12]}..., sealed {qr.sha256[:12]}...)"


def _tlv(text, unit):
    """EMVCo top-level fields (tag, value); None if malformed. `unit` is str (lengths in characters, most
    issuers) or bytes (lengths in UTF-8 bytes, some issuers), as in frontend/src/offline/inviteQr.ts."""
    data = text if unit is str else text.encode("utf-8")
    fields, i = [], 0
    while i < len(data):
        head = data[i:i + 4]
        head = head if unit is str else head.decode("ascii", "replace")
        if len(head) < 4 or not head.isdigit():
            return None
        length = int(head[2:])
        value = data[i + 4:i + 4 + length]
        if len(value) != length:
            return None
        if unit is bytes:
            try:
                value = value.decode("utf-8")
            except UnicodeDecodeError:
                return None
        fields.append((head[:2], value))
        i += 4 + length
    return fields if fields and fields[-1][0] == "63" else None


def account_name(payload: str) -> str:
    """The KHQR's merchant / account holder name (tag 59), or '' if it has none."""
    fields = _tlv(payload, str) or _tlv(payload, bytes) or []
    return next((value for tag, value in fields if tag == "59"), "").strip()


def signed_url(request, qr) -> str:
    """The link a picture of `qr` is loaded from: its id, signed (it can't be guessed or pointed at another code)."""
    token = signing.Signer(salt=_URL_SALT).sign(str(qr.id))
    return request.build_absolute_uri(reverse("bank-qr-file", args=[token]))


def qr_id_from_token(token: str):
    """The id a token from `signed_url` stands for; None if it was altered or made up."""
    try:
        value = signing.Signer(salt=_URL_SALT).unsign(token)
    except signing.BadSignature:
        return None
    return int(value) if value.isdigit() else None
