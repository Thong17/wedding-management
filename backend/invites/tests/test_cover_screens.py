"""The cover's layout per screen shape (animation.cover_screens), set by dragging its items in the designer's preview."""

from django.test import SimpleTestCase
from rest_framework.exceptions import ValidationError

from invites.config import clean_config, default_config


def with_screens(screens):
    config = default_config()
    config["animation"]["cover_screens"] = screens
    return config


class CoverScreensTests(SimpleTestCase):
    def test_none_by_default_and_the_cover_fields_untouched(self):
        config = default_config()
        self.assertEqual(config["animation"]["cover_screens"], {})
        del config["animation"]["cover_screens"]  # saved by an older release
        cleaned = clean_config(config, {})
        self.assertEqual(cleaned["animation"]["cover_screens"], {})
        self.assertEqual(cleaned["animation"]["cover_names_y_km"], 0)
        self.assertEqual(cleaned["design"]["cover_names_size_en"], 100)

    def test_known_values_kept_and_the_rest_dropped(self):
        cleaned = clean_config(
            with_screens(
                {
                    "desktop": {
                        "km": {"desc": {"y": 70, "size": 18, "width": 5.0}, "emblem": {"size": 150}, "names": {"width": 50, "y": -4}},
                        "fr": {"names": {"y": 3}},
                    },
                    "phone": {"en": {"hint": {"size": 120}, "card": {"y": 1}}},
                    "watch": {"km": {"names": {"y": 1}}},
                }
            ),
            {},
        )
        self.assertEqual(
            cleaned["animation"]["cover_screens"],
            {
                "desktop": {"km": {"desc": {"y": 70, "size": 18, "width": 5}, "emblem": {"size": 150}, "names": {"y": -4}}},
                "phone": {"en": {"hint": {"size": 120}}},
            },
        )

    def test_a_value_out_of_range_or_of_the_wrong_kind_is_refused(self):
        for bad in (
            {"desktop": {"km": {"names": {"y": 51}}}},
            {"desktop": {"km": {"desc": {"size": 9}}}},
            {"desktop": {"km": {"desc": {"width": 4}}}},
            {"tablet": {"en": {"emblem": {"size": 201}}}},
            {"tablet": {"en": {"title": {"y": "up"}}}},
            {"tablet": {"en": {"title": {"y": 2.5}}}},
            {"tablet": {"en": {"title": {"y": True}}}},
            {"tablet": {"en": "names"}},
            [],
        ):
            with self.subTest(screens=bad), self.assertRaises(ValidationError):
                clean_config(with_screens(bad), {})
