"""The e-invite design: its options, defaults and validation.

Mirrored by frontend/src/invite/config.ts (same keys, option lists and defaults). A design is

    {"version": 4, "template": "classic", "design": {...}, "content": {...}, "animation": {...}, "audio": {...},
     "features": {...}}

The invitation's words are written per language, `content.text = {"km": {...}, "en": {...}}`, so guests
can switch between Khmer and English; `content.language` is the one it opens in. Version 1 designs
(one language, the words directly in `content`) are converted when read. Before version 3, the ornate
area "programme" covered both the programme's frame and its moments; now "moments" is its own area,
so a version 1 or 2 design with "programme" gets "moments" too.

`clean_config` turns whatever an editor sends into a complete, valid design: unknown keys are dropped,
missing ones get their default, and invalid values raise a ValidationError naming the field.
"""

import re
from copy import deepcopy
from datetime import date, time

from rest_framework.exceptions import ValidationError

from .richtext import COVER_PX, clean_cover_text

VERSION = 4
# "classic" is a wedding; "birthday" has one honoree (partner1) and an optional milestone line (partner2);
# "party" (a gala, an anniversary, a company party) has the event's title (partner1) and an optional subtitle
# (partner2). The template follows the event's type (Event.event_type).
TEMPLATES = ("classic", "birthday", "party")
# Font pairings (names / text). Each also covers Khmer script.
# "romantic-khmer": the romantic script with Khmer in a handwritten script too (Freehand) instead of Moul.
# khmer-koulen / khmer-taprom / khmer-bayon: Khmer display fonts for the names (Latin names in Playfair).
FONTS = ("classic", "romantic", "modern", "khmer-royal", "khmer-elegant", "romantic-khmer", "khmer-koulen", "khmer-taprom", "khmer-bayon")
CARD_STYLES = ("framed", "ornate", "minimal")
# How the programme's moments are drawn: a winding road, or a straight line down the middle.
ROUTE_STYLES = ("road", "line")
# Where the ornate gold frame (corner flourishes, a diamond) is used. Areas left out get a plain frame
# (programme, maps, gifts, the countdown's boxes) or none (hero photo, names, gallery). Before version 4 the
# countdown's boxes followed "names".
ORNATE_AREAS = ("hero", "names", "countdown", "programme", "moments", "maps", "gifts", "gallery")
# The ornate frame's look.
ORNATE_STYLES = ("royal", "khmer", "chinese", "minimal", "modern", "floral", "party", "gala")
# A design within the frame style (Floral: A rosette, B peony, C blossom, D damask; Party: A balloons,
# B sparkle, C cake, D cute; Gala: A filigree, B Art Deco, C laurel, D jewel; Khmer traditional: A kbach bloom,
# B kbach flame, C lotus, D Angkor); styles without designs ignore it. "custom": the organizer's own uploaded
# SVG corner, top ornament and divider (design.custom_*; pieces not uploaded are design A's).
ORNATE_VARIANTS = ("a", "b", "c", "d", "custom")
# The frame style's tone. Floral and Party: plain gold, or colorful (Floral: pink petals, green leaves; Party:
# rainbow pastels). Gala and Khmer traditional: classic (flat gold) or premium (gold foil, a second inner rule
# and a soft glow). The Custom SVG design also has "original": its drawings in their own colours, not gold.
ORNATE_TONES = ("plain", "colorful", "classic", "premium", "original")
# How the drawn cover opens (animation.enabled: whether there is one). An intro animation from the platform's
# library (invites.models.OpeningStyle, its id in animation.intro) is separate: it plays first, before the
# cover (or, with no cover, the invitation).
OPENING_STYLES = ("gatefold", "envelope", "fade")
# How the invitation's words and pictures come in as they scroll into view: fading in, fading in while
# rising a little (as before), or growing slightly into place.
REVEAL_EFFECTS = ("fade_up", "fade", "scale")
GUEST_CARD_TONES = ("original", "gold", "foil")
# Which corner the Custom design's corner drawing is drawn for (top-left, top-right, bottom-left, bottom-right);
# the other three are mirrored from it.
CORNERS = ("tl", "tr", "bl", "br")
EMBLEMS = ("seal", "monogram", "image", "cake", "none")  # none: the cover has no emblem
# The drifting particles' shapes, any of them mixed; none chosen: glowing sparks, or confetti with the Gala frames.
PARTICLE_STYLES = ("glow", "confetti", "petals", "stars", "snow")
LANGUAGES = ("km", "en")
# Background music: tunes the browser plays itself (no files), the organizer's own song, or none.
MUSIC = ("musicbox", "harp", "upload", "none")
MAX_GALLERY = 12
# The invitation's functions (features): blocks guests use, each switched on or off, shown in `order` between
# the gallery and the closing words. rsvp: a guest says how many are coming (0-10); outfit: the colours to wear
# (each a colour, an optional photo and a title per language); wishes: guests write a wish; photos: guests
# upload photos (the "photo hunter"). Wishes and photos show once the organizer approves them (InviteWish,
# InvitePhoto); replies to the RSVP only to the organizer (InviteRsvp).
FEATURES = ("rsvp", "outfit", "wishes", "photos")
MAX_OUTFITS = 12

_COLOR = re.compile(r"^#[0-9a-fA-F]{6}$")


def _color(value, field):
    if not isinstance(value, str) or not _COLOR.match(value):
        raise ValidationError({field: "Use a color like #7a1f2b."})
    return value.lower()


def _optional_color(value, field):
    """A color, or "" for the default."""
    return "" if value == "" else _color(value, field)


def _choice(options):
    def check(value, field):
        if value not in options:
            raise ValidationError({field: f"Choose one of: {', '.join(options)}."})
        return value

    return check


def _choices(options):
    """A list of some of `options`, each at most once, kept in the options' order."""

    def check(value, field):
        if not isinstance(value, list) or any(v not in options for v in value):
            raise ValidationError({field: f"Choose from: {', '.join(options)}."})
        return [o for o in options if o in value]

    return check


def _bool(value, field):
    if not isinstance(value, bool):
        raise ValidationError({field: "Must be true or false."})
    return value


def _number(low, high):
    def check(value, field):
        if isinstance(value, bool) or not isinstance(value, int) or not low <= value <= high:
            raise ValidationError({field: f"A whole number from {low} to {high}."})
        return value

    return check


def _optional_number(low, high):
    """A whole number from low to high, or None (not set: the page's own)."""
    number = _number(low, high)
    return lambda value, field: None if value is None else number(value, field)


def _text(max_length):
    def check(value, field):
        if value is None:
            return ""
        if not isinstance(value, str):
            raise ValidationError({field: "Must be text."})
        value = value.strip()
        if len(value) > max_length:
            raise ValidationError({field: f"At most {max_length} characters."})
        return value

    return check


def _date(value, field):
    """Blank means the event's own date."""
    if value in (None, ""):
        return ""
    try:
        return date.fromisoformat(value).isoformat()
    except (TypeError, ValueError):
        raise ValidationError({field: "Use a date like 2026-12-31."})


def _time(value, field):
    if value in (None, ""):
        return ""
    try:
        return time.fromisoformat(value).strftime("%H:%M")
    except (TypeError, ValueError):
        raise ValidationError({field: "Use a time like 17:30."})


def _url(value, field):
    value = _text(1000)(value, field)
    if value and not re.match(r"^https?://[^\s]+$", value, re.IGNORECASE):
        raise ValidationError({field: "Paste a full link starting with https://."})
    return value


# The invitation's words, written once per language (content.text.km / content.text.en). Dates, times,
# places and maps live in the programme (content.timeline); the card's own date is the event's.
TEXT_FIELDS = {
    "greeting": _text(200),
    "title": _text(120),
    "partner1": _text(80),
    "partner2": _text(80),
    "message": _text(2000),
    # A thank-you note, then a note of apology, at the very bottom (for not inviting in person), above the gift QR codes.
    "thanks": _text(2000),
    "apology": _text(2000),
    # The heading at the top of the closed cover; blank shows the default ("Wedding invitation", ...).
    "cover_title": _text(80),
    # A description on the closed cover, written in the designer's text editor: HTML kept to an allow-list
    # (richtext.clean_cover_text); blank shows nothing. Placed by animation.cover_desc_*.
    "cover_description": lambda value, field: clean_cover_text(value, field),
}

# The programme (content.timeline): parts of the day, e.g. the morning ceremony at the bride's home and
# the evening reception at a hotel. Each part has its own date, place and map, and its moments in order
# (6:30 guests arrive, 7:00 the procession starts, …).
MAX_PARTS = 10
MAX_MOMENTS = 30
PART_TEXT = {"title": _text(120), "place": _text(200), "address": _text(300)}
PART_FIELDS = {"date": _date, "maps_url": _url}
MOMENT_TEXT = {"title": _text(160)}
MOMENT_FIELDS = {"time": _time}


def _object(value, field):
    if value is None:
        return {}
    if not isinstance(value, dict):
        raise ValidationError({field: "Must be an object."})
    return value


# The cover's layout per screen shape, set by dragging its items in the designer's preview (animation.cover_screens):
# {screen: {language: {item: {field: number}}}}. A value here takes priority over the cover's own field for that item
# (cover_title_y_*, cover_names_size_*, ...) on that screen; the fields themselves are left as they are. Each range is
# its field's, but the description can be narrower (down to 5 %); the emblem and the hint's size have no field of their own. Unknown screens, languages, items and fields
# are dropped.
COVER_SCREENS = ("phone", "tablet", "desktop")
COVER_BOXES = {
    "title": {"y": (-50, 50), "size": (60, 160)},
    "names": {"y": (-50, 50), "size": (60, 160)},
    "guest": {"y": (-50, 50), "size": (50, 160)},
    "desc": {"y": (0, 100), "size": COVER_PX, "width": (5, 100)},
    "hint": {"y": (-50, 50), "size": (60, 160)},
    "emblem": {"y": (-50, 50), "size": (50, 200)},
}


def _cover_screens(value, field):
    def part(given, where):
        if not isinstance(given, dict):
            raise ValidationError({where: "Must be an object."})
        return given

    clean = {}
    for screen, langs in part(_object(value, field), field).items():
        if screen not in COVER_SCREENS:
            continue
        for lang, boxes in part(langs, f"{field}.{screen}").items():
            if lang not in LANGUAGES:
                continue
            for box, values in part(boxes, f"{field}.{screen}.{lang}").items():
                if box not in COVER_BOXES:
                    continue
                for name, number in part(values, f"{field}.{screen}.{lang}.{box}").items():
                    if name not in COVER_BOXES[box]:
                        continue
                    if isinstance(number, float) and number.is_integer():
                        number = int(number)
                    low, high = COVER_BOXES[box][name]
                    checked = _number(low, high)(number, f"{field}.{screen}.{lang}.{box}.{name}")
                    clean.setdefault(screen, {}).setdefault(lang, {}).setdefault(box, {})[name] = checked
    return clean


def _list(value, field, most):
    if value in (None, ""):
        return []
    if not isinstance(value, list):
        raise ValidationError({field: "Must be a list."})
    if len(value) > most:
        raise ValidationError({field: f"At most {most} items."})
    return value


def _with_words(given, where, fields, text_fields):
    """One programme entry: its own fields, and its words in each language."""
    given = _object(given, where)
    entry = {key: check(given.get(key), f"{where}.{key}") for key, check in fields.items()}
    text = _object(given.get("text"), f"{where}.text")
    entry["text"] = {}
    for lang in LANGUAGES:
        words = _object(text.get(lang), f"{where}.text.{lang}")
        entry["text"][lang] = {key: check(words.get(key), f"{where}.text.{lang}.{key}") for key, check in text_fields.items()}
    return entry


def _timeline(value, field):
    parts = []
    for i, given in enumerate(_list(value, field, MAX_PARTS)):
        where = f"{field}.{i}"
        part = _with_words(given, where, PART_FIELDS, PART_TEXT)
        moments = _list(_object(given, where).get("items"), f"{where}.items", MAX_MOMENTS)
        part["items"] = [_with_words(m, f"{where}.items.{j}", MOMENT_FIELDS, MOMENT_TEXT) for j, m in enumerate(moments)]
        parts.append(part)
    return parts


# Section → key → (default, validator). File fields hold InviteImage ids and are checked separately.
SCHEMA = {
    "design": {
        "background": ("#fbf6ee", _color),
        "text_color": ("#4a1d27", _color),
        "accent": ("#c9a14a", _color),
        "font": ("classic", _choice(FONTS)),
        "card_style": ("framed", _choice(CARD_STYLES)),
        "route_style": ("road", _choice(ROUTE_STYLES)),
        "ornate_frames": (list(ORNATE_AREAS), _choices(ORNATE_AREAS)),
        "ornate_style": ("royal", _choice(ORNATE_STYLES)),
        "ornate_variant": ("a", _choice(ORNATE_VARIANTS)),
        "ornate_tone": ("plain", _choice(ORNATE_TONES)),
        "custom_corner_from": ("tl", _choice(CORNERS)),
        # The corner drawing's size, as a percentage of its usual size.
        "custom_corner_size": (100, _number(40, 200)),
        # Moves the corner drawings up or down, as a percentage of their size: positive toward the middle (top
        # corners down, bottom corners up), negative toward the edges.
        "custom_corner_y": (0, _number(-30, 30)),
        # The couple's names, as a percentage of their usual size (cover and card).
        "names_size": (100, _number(60, 160)),
        # The names on the closed cover, the same way; designs from before it had one setting for both, so a
        # design without it takes names_size (see clean_config).
        "cover_names_size": (100, _number(60, 160)),
        # Per language since 1.4.8, as the heading's: a design without them takes cover_names_size in both (see
        # clean_config). cover_names_size is kept as it was, for going back to an older release.
        "cover_names_size_km": (100, _number(60, 160)),
        "cover_names_size_en": (100, _number(60, 160)),
        # The cover's heading, per language like its words: its size (a percentage of its usual size; Khmer is
        # drawn larger) and its font ("default": as before, in spaced capitals; or a font pairing's names font).
        "cover_title_size_km": (100, _number(60, 160)),
        "cover_title_size_en": (100, _number(60, 160)),
        "cover_title_font_km": ("default", _choice(("default",) + FONTS)),
        "cover_title_font_en": ("default", _choice(("default",) + FONTS)),
        # Or in the invitation's own font (design.font), over cover_title_font_*: a key of its own, so a version
        # before it (which drops keys it doesn't know) still shows the heading, as before. A new invitation starts
        # with it (see default_config); one saved without it keeps its heading as it was.
        "cover_title_follow_km": (False, _bool),
        "cover_title_follow_en": (False, _bool),
        # How far the cover's and the ornate card's corner ornaments sit from their border, as a percentage of their size
        # (negative = closer, toward the edge).
        "ornate_spacing": (0, _number(-30, 20)),
        # The space from the screen's top to the open invitation's card, in pixels (0 = against the edge); None (not
        # set): as before, growing with the screen's width (16 to 56 px).
        "space_top_px": (None, _optional_number(0, 100)),
        # The space from the last card (the service card) to the screen's bottom: a percentage of the usual space.
        "space_bottom": (100, _number(0, 300)),
        # Which part of the main photo shows in its arch: 0–100 % across and down (50 = centre).
        "hero_x": (50, _number(0, 100)),
        "hero_y": (50, _number(0, 100)),
        # The words' and pictures' entrance (REVEAL_EFFECTS), one after another (in sequence) or together.
        "reveal_effect": ("fade_up", _choice(REVEAL_EFFECTS)),
        "reveal_sequence": (True, _bool),
        "gold_corners": (True, _bool),
        "gold_border": (True, _bool),
        "gold_dividers": (True, _bool),
        "sparkles": (True, _bool),
        # A large countdown to the wedding, between the date and the programme.
        "countdown": (True, _bool),
    },
    "content": {
        "language": ("km", _choice(LANGUAGES)),
        # The opened invitation locked to one language ("km" or "en"): shown only in that one, without the button
        # to switch; "" lets guests switch. The cover has its own (animation.cover_language_lock).
        "language_lock": ("", _choice(("",) + LANGUAGES)),
        "timeline": ([], _timeline),
        # A big faint number behind the names (e.g. "10" for a 10th anniversary) and its small raised suffix
        # ("th"), on the cover and the card; empty shows nothing. The same in both languages.
        "backdrop_number": ("", _text(4)),
        "backdrop_suffix": ("", _text(4)),
    },
    "animation": {
        # The drawn cover that opens (its style, colour, guest lines, picture and emblem below).
        "enabled": (True, _bool),
        "style": ("gatefold", _choice(OPENING_STYLES)),
        "cover_color": ("#6e1423", _color),
        # The cover's own accent colour (emblem, "&", border and ornaments, the description's line; "" for
        # Appearance's accent) and text colour ("" for cream or dark, whichever reads on cover_color).
        "cover_accent": ("", _optional_color),
        "cover_text_color": ("", _optional_color),
        "emblem": ("monogram", _choice(EMBLEMS)),
        "particles": (True, _bool),
        # Their shapes (PARTICLE_STYLES, mixed; none: the usual), colour ("" for the default: gold on the cover,
        # the accent colour behind the open invitation), how many and how big, in % of the usual.
        "particle_styles": ([], _choices(PARTICLE_STYLES)),
        "particle_color": ("", _optional_color),
        "particle_amount": (100, _number(20, 300)),
        "particle_size": (100, _number(50, 300)),
        # On an intro animation's end scene the card is see-through: how much the scene behind it is blurred
        # (px), and its wash of colour ("" for the invitation's background colour) and how strong (%).
        "card_blur": (6, _number(0, 20)),
        "card_color": ("", _optional_color),
        "card_opacity": (12, _number(0, 90)),
        # With the organizer's cover picture: the cover's frame (border and ornaments) and a dark shade over the
        # picture too, as there used to be on every cover picture (an older design keeps them, see clean_config).
        "cover_frame": (False, _bool),
        # The "You are cordially invited / Our honoured guest" lines on the cover (the guest's name can come
        # from the link: ?guest_name_en=...&guest_name_kh=...).
        "cover_guest": (True, _bool),
        # The guest-name card (cover_guest_card): in its own colours, or painted in the invitation's gold (dark
        # parts gold, white/transparent empty) or gold foil; and its width, in % of the cover's.
        "cover_guest_card_tone": ("original", _choice(GUEST_CARD_TONES)),
        "cover_guest_card_size": (80, _number(40, 100)),
        # The guest's name: its size in % (with or without a card, apart from the card's size), and on a card
        # how far it moves up (minus) or down, in % of the card's height.
        "cover_guest_name_size": (100, _number(50, 160)),
        # Per language since 1.4.8: a design without them takes cover_guest_name_size in both (see clean_config),
        # which is kept as it was, for going back to an older release.
        "cover_guest_name_size_km": (100, _number(50, 160)),
        "cover_guest_name_size_en": (100, _number(50, 160)),
        "cover_guest_name_y": (0, _number(-30, 30)),
        # The cover locked to one language ("km" or "en"), apart from the opened invitation's
        # (content.language_lock); "" lets guests switch.
        "cover_language_lock": ("", _choice(("",) + LANGUAGES)),
        # The cover's border and its ornaments (the invitation's frame style), or a plain cover.
        "cover_border": (True, _bool),
        # With an intro animation too: the cover first, then the intro (else the intro first, as before).
        "cover_first": (False, _bool),
        # Opening style "None": the cover drawn without a background of its own, its words on the intro's frame
        # (with an intro; style stays one of OPENING_STYLES, so a version before it plays that one instead).
        "cover_blend": (False, _bool),
        # How far each line of the cover moves up (minus) or down, in % of the cover's height: the heading, the
        # couple's names, the guest lines and "tap to open"; per language, as the words differ in each.
        "cover_title_y_km": (0, _number(-50, 50)),
        "cover_title_y_en": (0, _number(-50, 50)),
        "cover_names_y_km": (0, _number(-50, 50)),
        "cover_names_y_en": (0, _number(-50, 50)),
        "cover_guest_y_km": (0, _number(-50, 50)),
        "cover_guest_y_en": (0, _number(-50, 50)),
        "cover_hint_y_km": (0, _number(-50, 50)),
        "cover_hint_y_en": (0, _number(-50, 50)),
        # The cover description (content.text.*.cover_description), per language: where its middle sits, in % of the
        # cover's height from its top (just under the names to start), its width in % of the cover's, and its text
        # size in pixels on a phone (richtext.COVER_PX: a little larger on a wider screen).
        "cover_desc_at_km": (62, _number(0, 100)),
        "cover_desc_at_en": (62, _number(0, 100)),
        "cover_desc_width_km": (80, _number(30, 100)),
        "cover_desc_width_en": (80, _number(30, 100)),
        "cover_desc_px_km": (15, _number(*COVER_PX)),
        "cover_desc_px_en": (15, _number(*COVER_PX)),
        # Its line height in % of its text size (null: the usual, 155 % in English, 185 % in Khmer), and its font: the
        # cover's usual ("default"), the invitation's text font ("invitation") or a font pairing's names font.
        "cover_desc_line_km": (None, _optional_number(100, 250)),
        "cover_desc_line_en": (None, _optional_number(100, 250)),
        "cover_desc_font_km": ("default", _choice(("default", "invitation") + FONTS)),
        "cover_desc_font_en": ("default", _choice(("default", "invitation") + FONTS)),
        # The cover's layout per screen shape, over the fields above where set (see COVER_BOXES).
        "cover_screens": ({}, _cover_screens),
    },
    "audio": {
        "music": ("musicbox", _choice(MUSIC)),
        "volume": (60, _number(0, 100)),
        "open_sound": (True, _bool),
    },
}
# File fields: section → key → (many: a list or one, kind of file, or a tuple of the kinds allowed).
FILE_FIELDS = {
    "content": {"hero_photo": (False, "image"), "gallery": (True, "image")},
    # cover_guest_card: a card picture (PNG, JPEG, WebP) or SVG drawing the guest's name is written on, on the
    # closed cover, in place of the small ornate frame. cover_decor: a see-through picture (PNG or WebP, checked
    # in the designer) drawn in front of the cover's words.
    "animation": {
        "cover_image": (False, "image"), "cover_decor": (False, "image"), "emblem_image": (False, "image"),
        "cover_guest_card": (False, ("image", "svg")),
    },
    "audio": {"music_file": (False, "audio")},
    # The Custom design's own drawings (InviteImage kind "svg"): a top-left corner (mirrored for the others),
    # the ornament on the frames' top edge, and the divider between sections.
    "design": {"custom_corner": (False, "svg"), "custom_top": (False, "svg"), "custom_divider": (False, "svg")},
}
UNKNOWN_FILE = {"image": "Unknown picture.", "audio": "Unknown song.", "svg": "Unknown SVG."}


def default_features():
    return {
        "order": list(FEATURES),
        "rsvp": {"enabled": False},
        "outfit": {"enabled": False, "items": []},
        "wishes": {"enabled": False},
        "photos": {"enabled": False},
    }


_outfit_title = _text(60)


def _features(value, files):
    """The functions block: missing keys get their defaults (all off); an outfit item needs a colour and a
    title (in either language), and its photo must be one of this invite's pictures."""
    given = _object(value, "features")
    features = default_features()
    if "order" in given:
        order = given["order"]
        if not isinstance(order, list) or not all(isinstance(k, str) for k in order) or sorted(order) != sorted(FEATURES):
            raise ValidationError({"features.order": f"List each of: {', '.join(FEATURES)}, once."})
        features["order"] = list(order)
    for key in FEATURES:
        block = _object(given.get(key), f"features.{key}")
        if "enabled" in block:
            features[key]["enabled"] = _bool(block["enabled"], f"features.{key}.enabled")
    outfit = _object(given.get("outfit"), "features.outfit")
    items = []
    for i, item in enumerate(_list(outfit.get("items"), "features.outfit.items", MAX_OUTFITS)):
        where = f"features.outfit.items.{i}"
        item = _object(item, where)
        image = item.get("image")
        if image is not None and (not _is_id(image) or files.get(image) != "image"):
            raise ValidationError({f"{where}.image": UNKNOWN_FILE["image"]})
        entry = {
            "color": _color(item.get("color"), f"{where}.color"),
            "image": image,
            "title_km": _outfit_title(item.get("title_km"), f"{where}.title_km"),
            "title_en": _outfit_title(item.get("title_en"), f"{where}.title_en"),
        }
        if not entry["title_km"] and not entry["title_en"]:
            raise ValidationError({f"{where}.title_km": "Give it a title."})
        items.append(entry)
    features["outfit"]["items"] = items
    return features


def feature_on(config, key):
    """Whether a (published) design has the function `key` switched on."""
    features = (upgrade(config) or {}).get("features") if isinstance(config, dict) else None
    block = features.get(key) if isinstance(features, dict) else None
    return isinstance(block, dict) and block.get("enabled") is True


def template_for(event):
    """The invite template an event's type uses."""
    kind = getattr(event, "event_type", None)
    return kind if kind in ("birthday", "party") else "classic"


# A birthday invite's starting look and programme (a wedding's are SCHEMA's defaults).
BIRTHDAY_DEFAULTS = {
    "design": {
        "background": "#fff8f0",
        "text_color": "#3d2a5c",
        "accent": "#e0a63a",
        "font": "modern",
        "card_style": "ornate",
        "ornate_style": "party",
        "ornate_variant": "a",
    },
    "animation": {"cover_color": "#5b3f8c", "emblem": "cake"},
}
BIRTHDAY_PROGRAMME = [
    ("17:30", "ភ្ញៀវអញ្ជើញមកដល់", "Guests arrive"),
    ("18:00", "កាត់នំខួបកំណើត", "Cake cutting"),
    ("18:30", "អាហារពេលល្ងាច និងតន្ត្រី", "Dinner and music"),
]


# A party's (gala's): black and gold, the Gala frames (gold confetti), and an evening programme.
PARTY_DEFAULTS = {
    "design": {
        "background": "#15120e",
        "text_color": "#f3e6c4",
        "accent": "#d4af37",
        "font": "classic",
        "card_style": "ornate",
        "ornate_style": "gala",
        "ornate_tone": "classic",
    },
    "animation": {"cover_color": "#0d0b09", "emblem": "monogram"},
}
PARTY_PROGRAMME = [
    ("18:00", "ភ្ញៀវអញ្ជើញមកដល់", "Guests arrive"),
    ("18:30", "ពិធីបើក និងសុន្ទរកថា", "Opening and speeches"),
    ("19:00", "អាហារពេលល្ងាច", "Gala dinner"),
    ("20:30", "តន្ត្រី និងរាំកម្សាន្ត", "Music and dancing"),
]
# Each template's own starting look, and its programme's title (km, en) and moments.
TEMPLATE_DEFAULTS = {
    "birthday": (BIRTHDAY_DEFAULTS, ("ពិធីជប់លៀងខួបកំណើត", "Birthday party"), BIRTHDAY_PROGRAMME),
    "party": (PARTY_DEFAULTS, ("ពិធីជប់លៀង", "Gala night"), PARTY_PROGRAMME),
}


def _starting_timeline(title, programme):
    km_title, en_title = title
    return [{
        "date": "",
        "maps_url": "",
        "text": {
            "km": {"title": km_title, "place": "", "address": ""},
            "en": {"title": en_title, "place": "", "address": ""},
        },
        "items": [{"time": t, "text": {"km": {"title": km}, "en": {"title": en}}} for t, km, en in programme],
    }]


def default_config(event=None):
    """A complete design with every default; names suggested from the event name (a wedding's couple,
    a birthday's honoree or a party's title), and a birthday's or party's own look and programme."""
    config = {"version": VERSION, "template": template_for(event)}
    for section, fields in SCHEMA.items():
        config[section] = {key: deepcopy(default) for key, (default, _) in fields.items()}
    config["content"]["text"] = {lang: {key: "" for key in TEXT_FIELDS} for lang in LANGUAGES}
    for section, fields in FILE_FIELDS.items():
        for key, (many, _) in fields.items():
            config[section][key] = [] if many else None
    config["content"]["bank_qrs"] = []
    config["animation"]["intro"] = None
    # A new invitation's cover heading in the invitation's font (older ones keep theirs: see clean_config).
    config["design"].update(cover_title_follow_km=True, cover_title_follow_en=True)
    config["features"] = default_features()
    if config["template"] in TEMPLATE_DEFAULTS:
        looks, title, programme = TEMPLATE_DEFAULTS[config["template"]]
        for section, values in looks.items():
            config[section].update(deepcopy(values))
        config["content"]["timeline"] = _starting_timeline(title, programme)
        for lang in LANGUAGES:
            config["content"]["text"][lang].update(partner1=(event.name or "").strip()[:80])
    elif event is not None:
        first, second = _split_names(event.name)
        for lang in LANGUAGES:
            config["content"]["text"][lang].update(partner1=first, partner2=second)
    return config


def _split_names(name):
    """"Sokha & Dara" → ("Sokha", "Dara"); anything else stays whole as the first name."""
    parts = re.split(r"\s*(?:&|\+| and | និង )\s*", name or "", maxsplit=1)
    if len(parts) == 2 and parts[0] and parts[1]:
        return parts[0].strip()[:80], parts[1].strip()[:80]
    return (name or "").strip()[:80], ""


def upgrade(data):
    """An older design in today's shape: version 1's words (directly in `content`, one language) moved
    into `content.text`; before version 3, "programme" in the ornate areas also meant its moments; before
    version 4, "names" also meant the countdown's boxes. A library animation used to be an opening style
    ("sequence", its id in animation.sequence) played instead of the cover: now it is the intro, with no cover."""
    if not isinstance(data, dict):
        return data
    data = _intro_from_sequence(data)
    content = data.get("content")
    if isinstance(content, dict) and "text" not in content and any(key in content for key in TEXT_FIELDS):
        language = content.get("language") if content.get("language") in LANGUAGES else LANGUAGES[0]
        words = {key: value for key, value in content.items() if key in TEXT_FIELDS}
        rest = {key: value for key, value in content.items() if key not in TEXT_FIELDS}
        data = {**data, "content": {**rest, "text": {language: words}}, "version": 2}
    version = data.get("version")
    if not isinstance(version, int) or isinstance(version, bool):
        version = 1
    if version < VERSION:
        design = data.get("design")
        areas = design.get("ornate_frames") if isinstance(design, dict) else None
        if isinstance(areas, list):
            areas = list(areas)
            if version < 3 and "programme" in areas and "moments" not in areas:
                areas.insert(areas.index("programme") + 1, "moments")
            if version < 4 and "names" in areas and "countdown" not in areas:
                areas.insert(areas.index("names") + 1, "countdown")
            data = {**data, "design": {**design, "ornate_frames": areas}}
        data = {**data, "version": VERSION}
    return data


def _intro_from_sequence(data):
    """Before the intro animation was its own field (see upgrade); kept in step with migration 0007."""
    animation = data.get("animation")
    if not isinstance(animation, dict) or ("sequence" not in animation and animation.get("style") != "sequence"):
        return data
    animation = dict(animation)
    old = animation.pop("sequence", None)
    if animation.get("style") == "sequence":
        animation["style"] = "gatefold"
        # Its id (an older page may also send an empty intro); with the opening off it never played.
        given = old if old is not None else animation.get("intro")
        animation["intro"] = given if animation.get("enabled", True) else None
        animation["enabled"] = False
    return {**data, "animation": animation}


def clean_config(data, files, event=None, bank_qr_ids=frozenset(), legacy_bank_images=frozenset(), openings=frozenset()):
    """A complete, valid design from submitted `data`. `files`: this invite's uploads, id → kind
    ("image", "audio" or "svg"). Fields left out get their defaults (with `event`, the couple's names
    suggested from its name). `bank_qr_ids`: this invite's protected bank QR codes (BankQr ids);
    `legacy_bank_images`: pictures already in use as bank QR codes before they were protected, which may
    stay (new codes must be protected ones). `openings`: the library's opening animations (OpeningStyle ids)
    this design may use."""
    if not isinstance(data, dict):
        raise ValidationError({"draft": "Send the design as an object."})
    data = upgrade(data)
    config = default_config(event)
    # With an event, the template follows its type; without one, whatever was sent (if valid).
    if event is None:
        config["template"] = _choice(TEMPLATES)(data.get("template", TEMPLATES[0]), "template")
    for section, fields in SCHEMA.items():
        given = data.get(section) or {}
        if not isinstance(given, dict):
            raise ValidationError({section: "Must be an object."})
        for key, (default, check) in fields.items():
            if key in given:
                config[section][key] = check(given[key], f"{section}.{key}")
    # The cover heading used to be in spaced capitals unless given a font: an older design keeps it so.
    for key in ("cover_title_follow_km", "cover_title_follow_en"):
        if key not in (data.get("design") or {}):
            config["design"][key] = False
    # One names size used to cover both the card and the cover: an older design keeps its cover names as they were.
    if "cover_names_size" not in (data.get("design") or {}):
        config["design"]["cover_names_size"] = config["design"]["names_size"]
    # The guest's name on a card used to grow and shrink with the card (its size at the default 80% card
    # is today's 100%): an older design with a card keeps its name as it was.
    animation = data.get("animation") or {}
    # The cover's frame and shade used to be over every cover picture: an older design keeps them.
    if "cover_frame" not in animation:
        config["animation"]["cover_frame"] = True
    if "cover_guest_name_size" not in animation and animation.get("cover_guest_card") is not None:
        size = round(config["animation"]["cover_guest_card_size"] / 80 * 100 / 5) * 5
        config["animation"]["cover_guest_name_size"] = min(160, max(50, size))
    # The names' and the guest name's sizes on the cover used to be one for both languages: an older design keeps
    # that size in each.
    for lang in LANGUAGES:
        if f"cover_names_size_{lang}" not in (data.get("design") or {}):
            config["design"][f"cover_names_size_{lang}"] = config["design"]["cover_names_size"]
        if f"cover_guest_name_size_{lang}" not in animation:
            config["animation"][f"cover_guest_name_size_{lang}"] = config["animation"]["cover_guest_name_size"]

    text = (data.get("content") or {}).get("text") or {}
    if not isinstance(text, dict):
        raise ValidationError({"content.text": "Must be an object."})
    for lang in LANGUAGES:
        words = text.get(lang) or {}
        if not isinstance(words, dict):
            raise ValidationError({f"content.text.{lang}": "Must be an object."})
        for key, check in TEXT_FIELDS.items():
            if key in words:
                config["content"]["text"][lang][key] = check(words[key], f"content.text.{lang}.{key}")

    for section, fields in FILE_FIELDS.items():
        given = data.get(section) or {}
        for key, (many, kind) in fields.items():
            field = f"{section}.{key}"
            kinds = kind if isinstance(kind, tuple) else (kind,)
            unknown = UNKNOWN_FILE[kinds[0]]
            value = given.get(key)
            if many:
                value = value or []
                if not isinstance(value, list) or not all(isinstance(v, int) for v in value):
                    raise ValidationError({field: "Must be a list of picture ids."})
                if len(value) > MAX_GALLERY:
                    raise ValidationError({field: f"At most {MAX_GALLERY} photos."})
                if any(files.get(v) not in kinds for v in value):
                    raise ValidationError({field: unknown})
                config[section][key] = list(dict.fromkeys(value))  # no duplicates, order kept
            else:
                if value is not None and (isinstance(value, bool) or not isinstance(value, int) or files.get(value) not in kinds):
                    raise ValidationError({field: unknown})
                config[section][key] = value

    config["content"]["bank_qrs"] = _bank_qrs(
        (data.get("content") or {}).get("bank_qrs"), files, bank_qr_ids, legacy_bank_images,
    )
    config["animation"]["intro"] = _intro(animation.get("intro"), openings)
    config["features"] = _features(data.get("features"), files)
    return config


def _intro(value, openings):
    """The intro animation from the library (an OpeningStyle id), or None."""
    if value is not None and (not _is_id(value) or value not in openings):
        raise ValidationError({"animation.intro": "Unknown intro animation. Choose another."})
    return value


def opening_id_in(config):
    """The intro animation a design plays (an OpeningStyle id), or None."""
    animation = upgrade(config).get("animation") if isinstance(config, dict) else None
    value = animation.get("intro") if isinstance(animation, dict) else None
    return value if _is_id(value) else None


# Bank QR codes for gifts (content.bank_qrs): at most two, each with an optional label (the bank or the
# account name, e.g. "ABA · Sokha Chan"), shown below the message. Each is either {"qr": id}, a protected
# code (invites.models.BankQr: checked on every request), or {"image": id}, an ordinary picture as codes
# were before; those may stay where they already are, but new codes are protected ones.
MAX_BANK_QRS = 2
_label = _text(80)


def _is_id(value):
    return isinstance(value, int) and not isinstance(value, bool)


def _bank_qrs(value, files, bank_qr_ids, legacy_images):
    field = "content.bank_qrs"
    entries = []
    for i, given in enumerate(_list(value, field, MAX_BANK_QRS)):
        where = f"{field}.{i}"
        given = _object(given, where)
        label = _label(given.get("label"), f"{where}.label")
        qr, image = given.get("qr"), given.get("image")
        if qr is not None:
            if not _is_id(qr) or qr not in bank_qr_ids:
                raise ValidationError({f"{where}.qr": "Unknown bank QR code. Upload it again."})
            entries.append({"qr": qr, "label": label})
        elif _is_id(image) and files.get(image) == "image" and image in legacy_images:
            entries.append({"image": image, "label": label})
        else:
            raise ValidationError({f"{where}.image": "Unknown picture: upload the bank QR code again."})
    return entries


def bank_qrs_of(config):
    """A design's bank QR codes ([{"qr" or "image", "label"}, ...]); [] for none or no design."""
    return (upgrade(config) or {}).get("content", {}).get("bank_qrs") or []


def bank_qr_ids_in(config):
    """The protected bank QR codes (BankQr ids) a design uses."""
    return {qr["qr"] for qr in bank_qrs_of(config) if isinstance(qr, dict) and _is_id(qr.get("qr"))}


def legacy_bank_images_in(config):
    """The ordinary pictures a design uses as bank QR codes (from before they were protected)."""
    return {qr["image"] for qr in bank_qrs_of(config) if isinstance(qr, dict) and _is_id(qr.get("image"))}


def file_ids_in(config):
    """Every upload id a design uses (pictures, older unprotected bank QR codes and song); protected bank
    QR codes are BankQr ids (bank_qr_ids_in)."""
    ids = set()
    config = upgrade(config) or {}
    for section, fields in FILE_FIELDS.items():
        for key, (many, _) in fields.items():
            value = config.get(section, {}).get(key)
            if many:
                ids.update(value or [])
            elif value is not None:
                ids.add(value)
    ids.update(qr.get("image") for qr in config.get("content", {}).get("bank_qrs") or [] if isinstance(qr, dict) and qr.get("image"))
    features = config.get("features")
    outfit = features.get("outfit") if isinstance(features, dict) else None
    items = outfit.get("items") if isinstance(outfit, dict) else None
    ids.update(item["image"] for item in items or [] if isinstance(item, dict) and _is_id(item.get("image")))
    return ids
