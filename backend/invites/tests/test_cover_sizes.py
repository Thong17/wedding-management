"""The names' and the guest name's sizes on the cover, per language (cover_names_size_*, cover_guest_name_size_*)."""

from django.test import SimpleTestCase
from rest_framework.exceptions import ValidationError

from invites.config import clean_config, default_config


def sizes(config):
    return (
        [config["design"][f"cover_names_size_{lang}"] for lang in ("km", "en")],
        [config["animation"][f"cover_guest_name_size_{lang}"] for lang in ("km", "en")],
    )


class CoverSizesPerLanguageTests(SimpleTestCase):
    def test_each_language_has_its_own_sizes(self):
        self.assertEqual(sizes(default_config()), ([100, 100], [100, 100]))
        config = default_config()
        config["design"].update(cover_names_size_km=130, cover_names_size_en=80)
        config["animation"].update(cover_guest_name_size_km=150, cover_guest_name_size_en=60)
        cleaned = clean_config(config, {})
        self.assertEqual(sizes(cleaned), ([130, 80], [150, 60]))
        # The shared sizes stay as they were, for going back to an older release.
        self.assertEqual((cleaned["design"]["cover_names_size"], cleaned["animation"]["cover_guest_name_size"]), (100, 100))
        for section, key, value in (("design", "cover_names_size_km", 170), ("design", "cover_names_size_en", 50),
                                    ("animation", "cover_guest_name_size_km", 40), ("animation", "cover_guest_name_size_en", "big")):
            with self.subTest(key=key, value=value), self.assertRaises(ValidationError):
                clean_config({**config, section: {**config[section], key: value}}, {})

    def test_an_older_design_keeps_its_one_size_in_both_languages(self):
        config = default_config()
        for key in ("cover_names_size_km", "cover_names_size_en"):
            del config["design"][key]
        for key in ("cover_guest_name_size_km", "cover_guest_name_size_en"):
            del config["animation"][key]
        config["design"]["cover_names_size"] = 90
        config["animation"]["cover_guest_name_size"] = 120
        self.assertEqual(sizes(clean_config(config, {})), ([90, 90], [120, 120]))
        # Older still: no cover names size of its own (the card's), and a guest name on a card sized with it.
        del config["design"]["cover_names_size"]
        del config["animation"]["cover_guest_name_size"]
        config["design"]["names_size"] = 130
        config["animation"].update(cover_guest_card=4, cover_guest_card_size=60)
        self.assertEqual(sizes(clean_config(config, {4: "image"})), ([130, 130], [75, 75]))
