"""The cover description (content.text.*.cover_description): its HTML allow-list and its placement settings."""

from django.test import SimpleTestCase
from rest_framework.exceptions import ValidationError

from invites.config import clean_config, default_config
from invites.richtext import COVER_MAX_TEXT, clean_cover_text


class CoverTextTests(SimpleTestCase):
    def test_keeps_its_formatting_in_the_few_forms_allowed(self):
        cases = {
            '<div style="text-align: center;">Hi <b>there</b> <i>you</i> <u>all</u></div>': '<div class="al-center">Hi <b>there</b> <i>you</i> <u>all</u></div>',
            '<p align="right">r</p><p class="al-left">l</p>': '<p class="al-right">r</p><p class="al-left">l</p>',
            '<font size="5" color="#FF0000">big red</font>': '<span class="sz-xl" style="color:#ff0000">big red</span>',
            '<font size="1">small</font><font size="3">usual</font>': '<span class="sz-s">small</span>usual',
            '<span style="color: rgb(1, 2, 3); font-size: large">c</span>': '<span class="sz-l" style="color:#010203">c</span>',
            '<span style="color:#abc">short hex</span>': '<span style="color:#aabbcc">short hex</span>',
            "line one<br>line two<hr>after": "line one<br>line two<hr>after",
            "<ul><li>a<li>b</ul><ol><li>one</ol>": "<ul><li>a</li><li>b</li></ul><ol><li>one</li></ol>",
            "<strong>s</strong><em>e</em>": "<b>s</b><i>e</i>",
            # A size from the menu, in pixels (alone, with a colour, or out of range: dropped).
            '<span style="--fs: 18">a</span>': '<span style="--fs:18">a</span>',
            '<font color="#C9A14A"><span style="--fs:24">a</span></font>': '<span style="color:#c9a14a"><span style="--fs:24">a</span></span>',
            '<span style="color:red;--fs:20">a</span>': '<span style="--fs:20">a</span>',
            '<span style="--fs:9">a</span><span style="--fs:49">b</span><span style="--fs:1e1">c</span><span style="--fs:calc(9)">d</span>': "abcd",
            # The editor's lines, one holding the decorative line.
            '<div style="text-align: center;"><hr><b>after</b></div>': '<div class="al-center"><hr><b>after</b></div>',
        }
        for given, kept in cases.items():
            with self.subTest(given=given):
                self.assertEqual(clean_cover_text(given), kept)

    def test_drops_anything_else(self):
        cases = {
            "<script>alert(1)</script>words": "words",
            '<span onclick="x()" class="sz-l evil">c</span>': '<span class="sz-l">c</span>',
            '<span style="background:url(javascript:x); color: red">c</span>': "c",  # only hex or rgb() colours
            '<span style="color: expression(alert(1))">c</span>': "c",
            '<p class="al-middle" style="text-align: justify">p</p>': "<p>p</p>",
            '<a href="javascript:x()">link</a><img src=x onerror=alert(1)>': "link",
            "<iframe src=x>inside</iframe><style>p{}</style>ok": "ok",
            "<b><i>&lt;tag&gt; & co</i></b>": "<b><i>&lt;tag&gt; &amp; co</i></b>",
        }
        for given, kept in cases.items():
            with self.subTest(given=given):
                self.assertEqual(clean_cover_text(given), kept)

    def test_none_is_blank_and_too_much_is_refused(self):
        for blank in (None, "", "   ", "<p><br></p>", "<span></span>"):
            self.assertEqual(clean_cover_text(blank), "")
        self.assertEqual(clean_cover_text("<hr>"), "<hr>")  # a line alone is something
        self.assertEqual(len(clean_cover_text("a" * COVER_MAX_TEXT)), COVER_MAX_TEXT)
        with self.assertRaises(ValidationError):
            clean_cover_text("a" * (COVER_MAX_TEXT + 1))
        with self.assertRaises(ValidationError):
            clean_cover_text(["not text"])

    def test_the_design_keeps_it_cleaned_with_its_place_per_language(self):
        config = default_config()
        self.assertEqual({lang: config["content"]["text"][lang]["cover_description"] for lang in ("km", "en")}, {"km": "", "en": ""})
        anim = config["animation"]
        self.assertEqual(
            [anim[f"cover_desc_{part}_{lang}"] for part in ("at", "width", "px") for lang in ("km", "en")],
            [62, 62, 80, 80, 15, 15],
        )
        self.assertEqual([anim[f"cover_desc_{part}_{lang}"] for part in ("line", "font") for lang in ("km", "en")], [None, None, "default", "default"])
        config["content"]["text"]["en"]["cover_description"] = '<p style="text-align:left">Hi<script>x</script></p>'
        config["animation"].update(cover_desc_at_en=0, cover_desc_width_en=100, cover_desc_px_km=48, cover_desc_line_en=200, cover_desc_font_km="invitation")
        cleaned = clean_config(config, {})
        self.assertEqual(cleaned["content"]["text"]["en"]["cover_description"], '<p class="al-left">Hi</p>')
        self.assertEqual(
            [cleaned["animation"][k] for k in ("cover_desc_at_en", "cover_desc_width_en", "cover_desc_px_km", "cover_desc_line_en", "cover_desc_font_km")],
            [0, 100, 48, 200, "invitation"],
        )
        tight = clean_config({**config, "animation": {**config["animation"], "cover_desc_line_km": 70}}, {})
        self.assertEqual(tight["animation"]["cover_desc_line_km"], 70)
        bad = (("cover_desc_at_km", 101), ("cover_desc_width_en", 20), ("cover_desc_px_en", 9), ("cover_desc_px_km", 49), ("cover_desc_at_en", "top"), ("cover_desc_line_km", 60), ("cover_desc_font_en", "comic"))
        for key, value in bad:
            with self.subTest(key=key, value=value), self.assertRaises(ValidationError):
                clean_config({**config, "animation": {**config["animation"], key: value}}, {})
