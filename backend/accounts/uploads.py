"""Checks for uploaded pictures (profile pictures, e-invite photos)."""

import struct

# Leading bytes of the image formats we accept, mapped to the extension we store them with.
# Checked against the content, not the file name, so a renamed non-image is rejected.
IMAGE_SIGNATURES = {
    b"\xff\xd8\xff": "jpg",
    b"\x89PNG\r\n\x1a\n": "png",
    b"GIF87a": "gif",
    b"GIF89a": "gif",
}


def image_extension(upload):
    """The extension for an uploaded JPEG, PNG, WebP or GIF, judged by its content; None for anything else."""
    head = upload.read(12)
    upload.seek(0)
    if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return "webp"
    for signature, ext in IMAGE_SIGNATURES.items():
        if head.startswith(signature):
            return ext
    return None


class ImageError(ValueError):
    """The picture's structure couldn't be read (damaged, or not really that format)."""


def strip_image_metadata(data: bytes, ext: str) -> bytes:
    """The picture without what it says about where, when and on what it was taken: EXIF (GPS, camera,
    date), XMP, IPTC, comments and text, and anything after the image's end. Done losslessly on the file's
    own structure (the pixels are copied as they are, animations kept). The app's own uploads are already
    redrawn in the browser and carry none of it; this keeps a picture sent to the API directly from
    giving it away, since these pictures are public. Raises ImageError if the file can't be read."""
    try:
        return _STRIPPERS[ext](data)
    except ImageError:
        raise
    except (IndexError, ValueError, struct.error) as e:  # ran past the end, or no end marker found
        raise ImageError("unreadable picture") from e


def _strip_jpeg(data: bytes) -> bytes:
    # Kept: APP0 (JFIF), APP2 only for a colour profile, APP14 (Adobe colour transform) and everything that
    # isn't an APPn or comment. Dropped: APP1 (EXIF, XMP), the other APPn (IPTC, MPF, maker data), COM.
    if data[:2] != b"\xff\xd8":
        raise ImageError("not a JPEG")
    out = bytearray(b"\xff\xd8")
    i = 2
    while True:
        if data[i] != 0xFF:
            raise ImageError("bad JPEG marker")
        while data[i] == 0xFF:  # fill bytes
            i += 1
        marker = data[i]
        i += 1
        if marker == 0xD9:  # end of image: whatever follows is dropped
            out += b"\xff\xd9"
            return bytes(out)
        if 0xD0 <= marker <= 0xD7 or marker == 0x01:  # stand-alone markers
            out += bytes((0xFF, marker))
            continue
        (length,) = struct.unpack(">H", data[i:i + 2])
        if length < 2 or i + length > len(data):
            raise ImageError("bad JPEG segment")
        segment = data[i:i + length]
        i += length
        keep = not (
            (0xE0 <= marker <= 0xEF and marker not in (0xE0, 0xE2, 0xEE))
            or (marker == 0xE2 and not segment[2:].startswith(b"ICC_PROFILE\x00"))
            or marker == 0xFE
        )
        if keep:
            out += bytes((0xFF, marker)) + segment
        if marker == 0xDA:  # start of scan: copy the compressed data up to the next real marker
            start = i
            while True:
                i = data.index(b"\xff", i)
                following = data[i + 1]
                if following == 0x00 or 0xD0 <= following <= 0xD7 or following == 0xFF:
                    i += 1 if following == 0xFF else 2  # stuffed byte, restart marker or fill
                    continue
                break
            out += data[start:i]


# Text, EXIF and the last-modified time; the pixels, palette, transparency and colour chunks stay.
_PNG_DROP = {b"tEXt", b"zTXt", b"iTXt", b"eXIf", b"tIME"}


def _strip_png(data: bytes) -> bytes:
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise ImageError("not a PNG")
    out = bytearray(data[:8])
    i = 8
    while True:
        (length,) = struct.unpack(">I", data[i:i + 4])
        kind = data[i + 4:i + 8]
        end = i + 12 + length
        if end > len(data):
            raise ImageError("bad PNG chunk")
        if kind not in _PNG_DROP:
            out += data[i:end]
        i = end
        if kind == b"IEND":  # whatever follows is dropped
            return bytes(out)


def _strip_webp(data: bytes) -> bytes:
    if data[:4] != b"RIFF" or data[8:12] != b"WEBP":
        raise ImageError("not a WebP")
    (riff_size,) = struct.unpack("<I", data[4:8])
    end = min(8 + riff_size, len(data))
    chunks = bytearray()
    i = 12
    while i + 8 <= end:
        kind = data[i:i + 4]
        (size,) = struct.unpack("<I", data[i + 4:i + 8])
        stop = i + 8 + size + (size & 1)  # chunks are padded to an even length
        if i + 8 + size > end:
            raise ImageError("bad WebP chunk")
        chunk = bytearray(data[i:min(stop, end)])
        if kind == b"VP8X":
            chunk[8] &= ~0x0C & 0xFF  # no longer announces EXIF (0x08) or XMP (0x04)
        if kind not in (b"EXIF", b"XMP "):
            chunks += chunk
        i = stop
    if not chunks:
        raise ImageError("empty WebP")
    return b"RIFF" + struct.pack("<I", 4 + len(chunks)) + b"WEBP" + bytes(chunks)


# Application extensions a GIF needs to play as intended (how many times an animation loops).
_GIF_KEEP_APPS = (b"NETSCAPE2.0", b"ANIMEXTS1.0")


def _gif_sub_blocks_end(data: bytes, i: int) -> int:
    while data[i]:
        i += 1 + data[i]
    return i + 1


def _strip_gif(data: bytes) -> bytes:
    if data[:6] not in (b"GIF87a", b"GIF89a"):
        raise ImageError("not a GIF")
    i = 13
    if data[10] & 0x80:  # global colour table
        i += 3 * 2 ** ((data[10] & 0x07) + 1)
    out = bytearray(data[:i])
    while True:
        block = data[i]
        if block == 0x3B:  # trailer: whatever follows is dropped
            out += b"\x3b"
            return bytes(out)
        if block == 0x2C:  # an image (frame)
            j = i + 10
            if data[i + 9] & 0x80:  # local colour table
                j += 3 * 2 ** ((data[i + 9] & 0x07) + 1)
            end = _gif_sub_blocks_end(data, j + 1)  # after the LZW code size
            out += data[i:end]
        elif block == 0x21:  # an extension
            label = data[i + 1]
            end = _gif_sub_blocks_end(data, i + 2)
            # Dropped: comments (0xFE) and application data (XMP and the like) other than looping.
            keep = label not in (0xFE, 0xFF) or (label == 0xFF and data[i + 3:i + 14] in _GIF_KEEP_APPS)
            if keep:
                out += data[i:end]
        else:
            raise ImageError("bad GIF block")
        if end > len(data):
            raise ImageError("truncated GIF")
        i = end


_STRIPPERS = {"jpg": _strip_jpeg, "png": _strip_png, "webp": _strip_webp, "gif": _strip_gif}


def audio_extension(upload):
    """The extension for an uploaded MP3, M4A/AAC, OGG or WAV song, judged by its content; None otherwise."""
    head = upload.read(12)
    upload.seek(0)
    if head[:3] == b"ID3" or (len(head) > 1 and head[0] == 0xFF and head[1] & 0xE0 == 0xE0 and head[1] & 0x06):
        return "mp3"  # with an ID3 tag, or starting straight with an MPEG audio frame
    if head[4:8] == b"ftyp":
        return "m4a"
    if head[:4] == b"OggS":
        return "ogg"
    if head[:4] == b"RIFF" and head[8:12] == b"WAVE":
        return "wav"
    return None
