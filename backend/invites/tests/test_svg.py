import base64

from django.test import SimpleTestCase

from invites.svg import SvgError, sanitize_svg

KBACH = (
    '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" '
    'xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="48" height="48" viewBox="0 0 48 48">'
    '<rect width="48" height="48" fill="#fff"/><path id="leaf" d="M2 14V7c0-3 2-5 5-5h7" fill="url(#gold)"/>'
    '<use xlink:href="#leaf" transform="rotate(90 24 24)"/></svg>'
)


# A real 1×1 PNG, as the designer embeds a PNG ornament.
PNG_1PX = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="
)


def wrapped(href, extra=""):
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600">{extra}'
        f'<image href="{href}" width="800" height="600" onload="alert(1)"/></svg>'
    ).encode()


class SanitizeSvgTests(SimpleTestCase):
    """Uploaded SVG ornaments keep their drawing and lose anything that could run or load something."""

    def test_a_plain_drawing_is_kept_with_its_view_box_and_internal_references(self):
        out = sanitize_svg(KBACH.encode())
        self.assertIn('viewBox="0 0 48 48"', out)
        self.assertIn('d="M2 14V7c0-3 2-5 5-5h7"', out)
        self.assertIn('fill="url(#gold)"', out)
        self.assertIn('xlink:href="#leaf"', out)
        self.assertIn('<rect width="48" height="48" fill="#fff"', out)
        self.assertNotIn("inkscape", out)
        self.assertNotIn(' width="48" height="48" viewBox', out)  # the root's own size goes; it scales to fit

    def test_scripts_handlers_documents_pictures_and_outside_links_are_removed(self):
        svg = (
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" onload="alert(1)">'
            '<script>alert(1)</script><foreignObject><div>x</div></foreignObject>'
            '<image href="https://evil.example/x.png"/><a href="javascript:alert(1)"><path d="M0 0h5"/></a>'
            '<path d="M0 0h10" onclick="alert(1)" style="fill:url(https://evil.example/f)"/>'
            '<use href="https://evil.example/x.svg#a"/><circle r="2" fill="url( \'http://x\' )"/>'
            '<style>@import url(https://evil.example/s.css);</style><style>.a{fill:#000}</style>'
            '<animate attributeName="href" to="javascript:alert(1)"/></svg>'
        )
        out = sanitize_svg(svg.encode())
        for bad in ("script", "alert", "foreignObject", "image", "evil.example", "onclick", "onload", "@import", "animate"):
            with self.subTest(bad=bad):
                self.assertNotIn(bad, out)
        self.assertIn('d="M0 0h10"', out)
        self.assertIn(".a{fill:#000}", out)

    def test_an_svg_without_xmlns_or_view_box_still_works_from_its_size(self):
        out = sanitize_svg(b'<svg width="40px" height="24"><path d="M0 0h40"/></svg>')
        self.assertTrue(out.startswith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 24"'))
        self.assertIn("<path ", out)

    def test_a_traced_drawing_with_a_plain_doctype_and_sizes_in_points_is_kept(self):
        # As potrace writes it: an XML declaration, a DOCTYPE naming the SVG 1.0 DTD, metadata, sizes in pt.
        svg = (
            '<?xml version="1.0" standalone="no"?>\n'
            '<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 20010904//EN"\n "http://www.w3.org/TR/2001/REC-SVG-20010904/DTD/svg10.dtd">\n'
            '<svg version="1.0" xmlns="http://www.w3.org/2000/svg" width="1280.000000pt" height="1280.000000pt" '
            'viewBox="0 0 1280.000000 1280.000000" preserveAspectRatio="xMidYMid meet">'
            '<metadata>Created by potrace 1.15</metadata>'
            '<g transform="translate(0.000000,1280.000000) scale(0.100000,-0.100000)" fill="#000000" stroke="none">'
            '<path d="M11331 11544 c-747 -65 -1419 -278 -2023 -641z"/></g></svg>'
        )
        out = sanitize_svg(svg.encode())
        self.assertIn('viewBox="0 0 1280.000000 1280.000000"', out)
        self.assertIn('d="M11331 11544 c-747 -65 -1419 -278 -2023 -641z"', out)
        self.assertNotIn("DOCTYPE", out)
        self.assertNotIn("metadata", out)

    def test_a_png_wrapped_in_an_svg_is_kept_as_an_embedded_picture(self):
        href = "data:image/png;base64," + base64.b64encode(PNG_1PX).decode()
        out = sanitize_svg(wrapped(href))
        self.assertIn(f'href="{href}"', out)
        self.assertIn('width="800" height="600"', out)
        self.assertNotIn("onload", out)
        # A large picture is fine (up to 1 MB); a drawing without one still stops at 100 KB.
        big = "data:image/png;base64," + base64.b64encode(PNG_1PX + b"\x00" * 400_000).decode()
        self.assertIn("<image", sanitize_svg(wrapped(big)))

    def test_only_real_png_jpeg_or_webp_pictures_are_kept_inside(self):
        png = base64.b64encode(PNG_1PX).decode()
        for href in (
            "data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==",
            "data:image/svg+xml;base64,PHN2Zy8+",
            "https://evil.example/x.png",
            "data:image/png;base64,not*base64",
            "data:image/png;base64," + base64.b64encode(b"<html>not a picture</html>").decode(),
            "data:image/jpeg;base64," + png,  # says JPEG, is PNG
        ):
            with self.subTest(href=href[:30]):
                out = sanitize_svg(wrapped(href, extra='<path d="M0 0h1"/>'))
                self.assertNotIn("<image", out)
                self.assertNotIn("data:", out)
                with self.assertRaises(SvgError):
                    sanitize_svg(wrapped(href))  # nothing else to draw

    def test_unusable_files_are_refused(self):
        cases = {
            "not xml": b"\x89PNG\r\n\x1a\n" + b"\x00" * 16,
            "not svg": b'<html xmlns="http://www.w3.org/1999/xhtml"><body/></html>',
            "doctype": b'<!DOCTYPE svg [<!ENTITY a "aaaa">]><svg viewBox="0 0 1 1"><path d="M0 0"/></svg>',
            "no size": b'<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h1"/></svg>',
            "nothing to draw": b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><script>x</script></svg>',
            "too big": b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="' + b"M0 0" * 30000 + b'"/></svg>',
            "nested too deeply": b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1">' + b"<g>" * 20000 + b'<path d="M0 0h1"/>' + b"</g>" * 20000 + b"</svg>",
            "too big even with a picture": wrapped(
                "data:image/png;base64," + base64.b64encode(PNG_1PX + b"\x00" * 900_000).decode()
            ),
        }
        for name, data in cases.items():
            with self.subTest(name), self.assertRaises(SvgError):
                sanitize_svg(data)
