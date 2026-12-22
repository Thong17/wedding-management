"""A guest's wish, as a little formatted text: only bold, italic, underline, paragraphs, line breaks and lists.

`clean_wish` rebuilds what was sent from an allow-list, so whatever arrives (any tag, attribute, script, style
or comment) leaves only those tags, without attributes, and the text itself (escaped). The page shows the
result as HTML (after a second allow-list pass in the browser, frontend/src/invite/richtext.ts).
"""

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
