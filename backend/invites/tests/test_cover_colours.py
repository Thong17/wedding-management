"""The cover's own accent and text colours (animation.cover_accent, cover_text_color), apart from Appearance's."""

from django.test import SimpleTestCase
from rest_framework.exceptions import ValidationError

from invites.config import clean_config, default_config


class CoverColoursTests(SimpleTestCase):
    def test_default_follows_appearance_and_its_own_is_kept(self):
        config = default_config()
        self.assertEqual((config["animation"]["cover_accent"], config["animation"]["cover_text_color"]), ("", ""))
        config["animation"].update(cover_accent="#1F6F5C", cover_text_color="#fafafa")
        cleaned = clean_config(config, {})
        self.assertEqual((cleaned["animation"]["cover_accent"].lower(), cleaned["animation"]["cover_text_color"]), ("#1f6f5c", "#fafafa"))
        self.assertEqual(cleaned["design"]["accent"], config["design"]["accent"])  # Appearance's own is untouched
        for key in ("cover_accent", "cover_text_color"):
            for bad in ("red", "#12345", "url(x)", 5):
                with self.subTest(key=key, value=bad), self.assertRaises(ValidationError):
                    clean_config({**config, "animation": {**config["animation"], key: bad}}, {})
