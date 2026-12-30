"""A guest's wish, as a little formatted text: only bold, italic, underline, paragraphs, line breaks and lists.

`clean_wish` rebuilds what was sent from an allow-list, so whatever arrives (any tag, attribute, script, style
or comment) leaves only those tags, without attributes, and the text itself (escaped). The page shows the
result as HTML (after a second allow-list pass in the browser, frontend/src/invite/richtext.ts).
"""

import re
from html import escape
from html.parser import HTMLParser

from rest_framework.exceptions import ValidationError

# Tag → what it is kept as (b and strong are the same, i and em too).
TAGS = {"p": "p", "div": "p", "br": "br", "b": "b", "strong": "b", "i": "i", "em": "i", "u": "u", "ul": "ul", "ol": "ol", "li": "li"}
VOID = {"br"}
# Whose contents are dropped altogether, not kept as text.
DROPPED = {"script", "style", "template", "head", "title", "textarea", "select", "noscript", "iframe", "object", "svg", "math"}
MAX_TEXT = 500
MAX_HTML = 4000
MAX_DEPTH = 6


class _Cleaner(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out = []
        self.open = []  # tags kept, still open
        self.dropping = 0

    def handle_starttag(self, tag, attrs):
        if tag in DROPPED:
            self.dropping += 1
            return
        if self.dropping or tag not in TAGS:
            return
        kept = TAGS[tag]
        if kept in VOID:
            self.out.append("<br>")
            return
        if kept == "li" and not any(t in ("ul", "ol") for t in self.open):
            kept = "p"  # a list item outside a list is a paragraph
        innermost = lambda *tags: max((i for i, t in enumerate(self.open) if t in tags), default=-1)  # noqa: E731
        if kept == "li" and innermost("li") > innermost("ul", "ol"):
            # A new item closes the one still open in the same list.
            while self.open:
                top = self.open.pop()
                self.out.append(f"</{top}>")
                if top == "li":
                    break
        if kept in ("ul", "ol", "p", "li"):
            # Block tags don't sit inside inline ones (nor a paragraph in a paragraph): close those first.
            while self.open and self.open[-1] in ("b", "i", "u", "p"):
                self.out.append(f"</{self.open.pop()}>")
        if len(self.open) >= MAX_DEPTH:
            return
        self.open.append(kept)
        self.out.append(f"<{kept}>")

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if TAGS.get(tag) not in VOID:
            self.handle_endtag(tag)

    def handle_endtag(self, tag):
        if tag in DROPPED:
            self.dropping = max(0, self.dropping - 1)
            return
        if self.dropping or tag not in TAGS:
            return
        kept = TAGS[tag]
        if kept == "li" and "li" not in self.open:
            kept = "p"
        if kept not in self.open:
            return
        while self.open:
            top = self.open.pop()
            self.out.append(f"</{top}>")
            if top == kept:
                break

    def handle_data(self, data):
        if self.dropping:
            return
        self.out.append(escape(data, quote=False))

    def result(self):
        self.close()
        while self.open:
            self.out.append(f"</{self.open.pop()}>")
        return "".join(self.out)


def clean_wish(value, field="body"):
    """The wish's sanitised HTML; raises a ValidationError for none, or one over MAX_TEXT characters of text."""
    if not isinstance(value, str):
        raise ValidationError({field: "Write your wish."})
    if len(value) > MAX_HTML * 4:
        raise ValidationError({field: f"At most {MAX_TEXT} characters."})
    cleaner = _Cleaner()
    cleaner.feed(value)
    html = cleaner.result().strip()
    text = plain_text(html)
    if not text.strip():
        raise ValidationError({field: "Write your wish."})
    if len(text) > MAX_TEXT or len(html) > MAX_HTML:
        raise ValidationError({field: f"At most {MAX_TEXT} characters."})
    return html


class _Text(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts = []

    def handle_data(self, data):
        self.parts.append(data)


def plain_text(html):
    """The words of a cleaned wish, without its tags (as counted against MAX_TEXT)."""
    reader = _Text()
    reader.feed(html)
    reader.close()
    return "".join(reader.parts)


# --- The cover's description (content.text.*.cover_description) -------------------------------------------------
# Written by the organizer in the designer's text editor: more than a wish may have (alignment, text size, colour,
# lists and a decorative line), so an allow-list of its own. The browser's editor writes these in its own ways
# (<font size/color>, align=, style="text-align/color/font-size"); they are turned into the few forms kept:
#   p / div / li: class al-left | al-center | al-right;   span: class sz-s | sz-l | sz-xl or style --fs:<px>, and style color:#rrggbb
#   (style="color:#rrggbb;--fs:18").
# Everything else (other tags, attributes, styles, scripts, links) goes; the words stay, escaped. The page cleans it
# again before showing it (frontend/src/invite/richtext.ts, safeCoverText).
# A div stays a div: the editor writes its lines as divs, and one may hold the decorative line (a paragraph can't).
COVER_TAGS = {"p": "p", "div": "div", "br": "br", "hr": "hr", "b": "b", "strong": "b", "i": "i", "em": "i", "u": "u",
              "ul": "ul", "ol": "ol", "li": "li", "span": "span", "font": "span"}
_VOID_HTML = {"br", "hr", "img", "input", "wbr", "meta", "link", "area", "base", "col", "embed", "source", "track"}
COVER_MAX_TEXT = 1000
COVER_MAX_HTML = 6000
COVER_MAX_DEPTH = 8
ALIGNS = ("left", "center", "right")
# <font size> (1–7) and CSS font-size keywords → the sizes kept (3 / medium: the usual size, no class).
FONT_SIZES = {"1": "s", "2": "s", "4": "l", "5": "xl", "6": "xl", "7": "xl"}
CSS_SIZES = {"xx-small": "s", "x-small": "s", "small": "s", "large": "l", "x-large": "xl", "xx-large": "xl", "xxx-large": "xl"}
# A size in pixels (on a phone; a little larger on a wider screen), from the editor's size menu: kept as style --fs.
COVER_PX = (10, 48)
_PX = re.compile(r"^\d{1,2}$")
_HEX = re.compile(r"^#([0-9a-f]{3}|[0-9a-f]{6})$", re.I)
_RGB = re.compile(r"^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*[\d.]+\s*)?\)$", re.I)


def _colour(value):
    """A colour as #rrggbb, or None (only hex and rgb() are understood)."""
    value = (value or "").strip()
    if _HEX.match(value):
        value = value.lower()
        return value if len(value) == 7 else "#" + "".join(c * 2 for c in value[1:])
    match = _RGB.match(value)
    if match and all(int(n) <= 255 for n in match.groups()):
        return "#" + "".join(f"{int(n):02x}" for n in match.groups())
    return None


def _styles(attrs):
    """An element's style attribute, as {property: value} (lower-case properties)."""
    out = {}
    for part in (dict(attrs).get("style") or "").split(";"):
        name, _, value = part.partition(":")
        if name.strip():
            out[name.strip().lower()] = value.strip()
    return out


def _classes(attrs):
    return set((dict(attrs).get("class") or "").split())


def _cover_attrs(kept, tag, attrs):
    """The attributes kept on a cover-description element, as a string (" class=… style=…"), or None for a span
    that would carry nothing (left out, its words kept)."""
    values = dict(attrs)
    styles = _styles(attrs)
    classes = _classes(attrs)
    if kept in ("p", "div", "li"):
        align = (values.get("align") or styles.get("text-align") or "").lower()
        align = next((a for a in ALIGNS if f"al-{a}" in classes), align)
        return f' class="al-{align}"' if align in ALIGNS else ""
    if kept == "span":
        px = styles.get("--fs", "")
        px = int(px) if _PX.match(px) and COVER_PX[0] <= int(px) <= COVER_PX[1] else None
        size = None if px else next((s for s in ("s", "l", "xl") if f"sz-{s}" in classes), None)
        if size is None and not px and tag == "font":
            size = FONT_SIZES.get((values.get("size") or "").strip())
        if size is None and not px:
            size = CSS_SIZES.get(styles.get("font-size", "").lower())
        colour = _colour(values.get("color") if tag == "font" else None) or _colour(styles.get("color"))
        style = ";".join(([f"color:{colour}"] if colour else []) + ([f"--fs:{px}"] if px else []))
        parts = (f' class="sz-{size}"' if size else "") + (f' style="{style}"' if style else "")
        return parts or None
    return ""


class _Node:
    def __init__(self, tag, attrs):
        self.tag, self.attrs, self.children = tag, attrs, []


class _Tree(HTMLParser):
    """The HTML read into a tree (unclosed tags closed, stray end tags ignored), dropping DROPPED's contents."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = _Node("root", [])
        self.stack = [self.root]
        self.dropping = 0

    def handle_starttag(self, tag, attrs):
        if tag in DROPPED:
            self.dropping += 1
            return
        if self.dropping:
            return
        if tag == "li":
            # A new item closes the one still open in the same list (as a browser reads it).
            tags = [n.tag for n in self.stack]
            last_li = max((i for i, t in enumerate(tags) if t == "li"), default=-1)
            if last_li > max((i for i, t in enumerate(tags) if t in ("ul", "ol")), default=-1) and last_li > 0:
                del self.stack[last_li:]
        node = _Node(tag, attrs)
        self.stack[-1].children.append(node)
        if tag not in _VOID_HTML:
            self.stack.append(node)

    def handle_startendtag(self, tag, attrs):
        if tag in DROPPED or self.dropping:
            return
        self.stack[-1].children.append(_Node(tag, attrs))

    def handle_endtag(self, tag):
        if tag in DROPPED:
            self.dropping = max(0, self.dropping - 1)
            return
        if self.dropping:
            return
        for i in range(len(self.stack) - 1, 0, -1):
            if self.stack[i].tag == tag:
                del self.stack[i:]
                break

    def handle_data(self, data):
        if not self.dropping:
            self.stack[-1].children.append(data)


def _cover_html(node, depth):
    out = []
    for child in node.children:
        if isinstance(child, str):
            out.append(escape(child, quote=False))
            continue
        kept = COVER_TAGS.get(child.tag)
        if kept is None or depth >= COVER_MAX_DEPTH:
            out.append(_cover_html(child, depth))  # an unknown tag (or too deep): its words only
            continue
        if kept in ("br", "hr"):
            out.append(f"<{kept}>")
            continue
        attrs = _cover_attrs(kept, child.tag, child.attrs)
        inner = _cover_html(child, depth + 1)
        out.append(inner if attrs is None else f"<{kept}{attrs}>{inner}</{kept}>")
    return "".join(out)


def clean_cover_text(value, field="cover_description"):
    """The cover description's sanitised HTML ("" for none: no words and no line); raises a ValidationError for
    one over COVER_MAX_TEXT characters of text."""
    if value is None:
        return ""
    if not isinstance(value, str):
        raise ValidationError({field: "Must be text."})
    if len(value) > COVER_MAX_HTML * 4:
        raise ValidationError({field: f"At most {COVER_MAX_TEXT} characters."})
    tree = _Tree()
    tree.feed(value)
    tree.close()
    html = _cover_html(tree.root, 0).strip()
    text = plain_text(html)
    if not text.strip() and "<hr>" not in html:
        return ""
    if len(text) > COVER_MAX_TEXT or len(html) > COVER_MAX_HTML:
        raise ValidationError({field: f"At most {COVER_MAX_TEXT} characters."})
    return html
