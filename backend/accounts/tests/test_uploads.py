import struct
import zlib

from django.test import SimpleTestCase

from accounts.uploads import ImageError, strip_image_metadata

SECRET = b"GPS 11.5564N 104.9282E Sokha's phone"


def jpeg_segment(marker, payload):
    return bytes((0xFF, marker)) + struct.pack(">H", len(payload) + 2) + payload


def png_chunk(kind, payload):
    return struct.pack(">I", len(payload)) + kind + payload + struct.pack(">I", zlib.crc32(kind + payload))


def webp_chunk(kind, payload):
    return kind + struct.pack("<I", len(payload)) + payload + (b"\x00" if len(payload) & 1 else b"")


def webp(*chunks):
    body = b"WEBP" + b"".join(chunks)
    return b"RIFF" + struct.pack("<I", len(body)) + body


def gif_sub_blocks(payload):
    return bytes((len(payload),)) + payload + b"\x00"


class StripImageMetadataTests(SimpleTestCase):
    """Pictures are public, so what they say about where, when and on what they were taken is removed,
    without touching the pixels."""

    def test_jpeg_keeps_the_image_and_colour_profile_but_not_exif_xmp_iptc_or_comments(self):
        jfif = jpeg_segment(0xE0, b"JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00")
        icc = jpeg_segment(0xE2, b"ICC_PROFILE\x00\x01\x01profile")
        adobe = jpeg_segment(0xEE, b"Adobe\x00\x64\x00\x00\x00\x00\x01")
        tables = jpeg_segment(0xDB, b"\x00" + bytes(64)) + jpeg_segment(0xC0, b"\x08\x00\x01\x00\x01\x01\x01\x11\x00")
        scan = jpeg_segment(0xDA, b"\x01\x01\x00\x00\x3f\x00") + b"\x12\xff\x00\x34\xff\xd0\x56"  # stuffed byte, restart marker
        # A progressive JPEG has more tables and scans after the first scan.
        scan2 = jpeg_segment(0xC4, b"\x00" + bytes(16)) + jpeg_segment(0xDA, b"\x01\x01\x00\x00\x3f\x00") + b"\x78"
        dirty = (
            b"\xff\xd8" + jfif
            + jpeg_segment(0xE1, b"Exif\x00\x00" + SECRET)
            + jpeg_segment(0xE1, b"http://ns.adobe.com/xap/1.0/\x00" + SECRET)
            + icc
            + jpeg_segment(0xE2, b"MPF\x00" + SECRET)
            + jpeg_segment(0xED, b"Photoshop 3.0\x00" + SECRET)
            + adobe
            + jpeg_segment(0xFE, SECRET)
            + tables + scan + scan2 + b"\xff\xd9"
            + b"\xff\xd8" + jpeg_segment(0xE1, b"Exif\x00\x00" + SECRET)  # a second picture after the end (phones' MPF)
        )
        clean = strip_image_metadata(dirty, "jpg")
        self.assertEqual(clean, b"\xff\xd8" + jfif + icc + adobe + tables + scan + scan2 + b"\xff\xd9")

    def test_png_keeps_the_image_and_colour_but_not_text_exif_or_time(self):
        ihdr = png_chunk(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 6, 0, 0, 0))
        srgb = png_chunk(b"sRGB", b"\x00")
        idat = png_chunk(b"IDAT", zlib.compress(b"\x00\x00\x00\x00\x00"))
        iend = png_chunk(b"IEND", b"")
        dirty = (
            b"\x89PNG\r\n\x1a\n" + ihdr + srgb
            + png_chunk(b"tEXt", b"Comment\x00" + SECRET)
            + png_chunk(b"iTXt", b"XML:com.adobe.xmp\x00\x00\x00\x00\x00" + SECRET)
            + png_chunk(b"zTXt", b"Raw\x00\x00" + zlib.compress(SECRET))
            + png_chunk(b"eXIf", b"MM\x00*" + SECRET)
            + png_chunk(b"tIME", b"\x07\xea\x0c\x10\x0c\x00\x00")
            + idat + iend + SECRET
        )
        self.assertEqual(strip_image_metadata(dirty, "png"), b"\x89PNG\r\n\x1a\n" + ihdr + srgb + idat + iend)

    def test_webp_drops_exif_and_xmp_and_no_longer_announces_them(self):
        vp8x = webp_chunk(b"VP8X", bytes((0x10 | 0x08 | 0x04, 0, 0, 0)) + b"\x00\x00\x00\x00\x00\x00")  # alpha + EXIF + XMP
        alpha = webp_chunk(b"ALPH", b"\x00abc")
        image = webp_chunk(b"VP8L", b"\x2f\x00\x00\x00\x00")  # odd length: padded
        dirty = webp(vp8x, alpha, image, webp_chunk(b"EXIF", b"MM\x00*" + SECRET), webp_chunk(b"XMP ", SECRET + b"!")) + SECRET
        clean_vp8x = webp_chunk(b"VP8X", bytes((0x10, 0, 0, 0)) + b"\x00\x00\x00\x00\x00\x00")
        self.assertEqual(strip_image_metadata(dirty, "webp"), webp(clean_vp8x, alpha, image))

    def test_gif_keeps_frames_and_looping_but_not_comments_or_xmp(self):
        header = b"GIF89a" + b"\x01\x00\x01\x00\x80\x00\x00" + b"\x00\x00\x00\xff\xff\xff"  # 2-colour global table
        loop = b"\x21\xff" + gif_sub_blocks(b"NETSCAPE2.0") [:-1] + b"\x03\x01\x00\x00\x00"
        control = b"\x21\xf9\x04\x00\x0a\x00\x00\x00"
        frame = b"\x2c\x00\x00\x00\x00\x01\x00\x01\x00\x00" + b"\x02" + gif_sub_blocks(b"\x44\x01")
        dirty = (
            header + loop
            + b"\x21\xfe" + gif_sub_blocks(SECRET)
            + b"\x21\xff" + gif_sub_blocks(b"XMP DataXMP") [:-1] + gif_sub_blocks(SECRET)
            + control + frame + control + frame + b"\x3b" + SECRET
        )
        self.assertEqual(strip_image_metadata(dirty, "gif"), header + loop + control + frame + control + frame + b"\x3b")

    def test_a_picture_with_nothing_to_remove_is_unchanged(self):
        png = b"\x89PNG\r\n\x1a\n" + png_chunk(b"IHDR", bytes(13)) + png_chunk(b"IDAT", b"x") + png_chunk(b"IEND", b"")
        self.assertEqual(strip_image_metadata(png, "png"), png)

    def test_damaged_pictures_are_refused(self):
        cases = {
            "jpg": [b"\xff\xd8\xff", b"\xff\xd8" + jpeg_segment(0xDA, b"\x00") + b"\x12\x34", b"\xff\xd8\xff\xe1\x00\x50abc"],
            "png": [b"\x89PNG\r\n\x1a\n" + b"\x00" * 64, b"\x89PNG\r\n\x1a\n" + png_chunk(b"IHDR", bytes(13))],
            "webp": [b"RIFF\x00\x00\x00\x00WEBP", webp(b"VP8L\xff\x00\x00\x00ab")],
            "gif": [b"GIF89a\x01\x00\x01\x00\x00\x00\x00", b"GIF89a\x01\x00\x01\x00\x00\x00\x00\x2c\x00"],
        }
        for ext, datas in cases.items():
            for data in datas:
                with self.subTest(ext=ext, data=data), self.assertRaises(ImageError):
                    strip_image_metadata(data, ext)
