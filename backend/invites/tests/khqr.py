"""Building KHQR strings for tests."""

from events.invite_qr import crc16


def _field(tag, value):
    return f"{tag}{len(value):02d}{value}"


def khqr(account="sokha@aba", name="SOKHA CHAN", city="Phnom Penh"):
    """A valid KHQR (checksum right) for a Bakong account, with its holder's name in tag 59."""
    body = (
        _field("00", "01") + _field("01", "11") + _field("29", _field("00", account))
        + _field("52", "5999") + _field("53", "116") + _field("58", "KH") + _field("59", name) + _field("60", city)
        + "6304"
    )
    return body + crc16(body)
