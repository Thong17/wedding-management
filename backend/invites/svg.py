"""Uploaded SVG drawings for an invitation's own frame ornaments (a corner, the top ornament, a divider).

Uploads are served on the app's own domain, so a file is rebuilt from an allowlist before it is kept: only
drawing elements and their presentation attributes survive. Scripts, event handlers, embedded documents,
links to anything outside the drawing itself, and pictures other than embedded PNG, JPEG or WebP ones are
removed, so opening the file runs nothing and loads nothing.

A PNG (or JPEG, WebP) ornament comes as such an SVG: the designer wraps the picture in one
(<image href="data:image/png;base64,...">) so it is mirrored and painted like a drawing.
"""

import base64
import binascii
import io
import re
import xml.etree.ElementTree as ET

from accounts.uploads import ImageError, image_extension, strip_image_metadata

# A drawing of lines and shapes; one carrying an embedded picture (a wrapped PNG) may be larger.
MAX_BYTES = 100 * 1024
MAX_BYTES_WITH_PICTURE = 1024 * 1024

SVG_NS = "http://www.w3.org/2000/svg"
XLINK_NS = "http://www.w3.org/1999/xlink"
ET.register_namespace("", SVG_NS)
ET.register_namespace("xlink", XLINK_NS)

# Elements kept (with their content); anything else is dropped with everything inside it.
ALLOWED_ELEMENTS = {
    "svg", "g", "path", "circle", "ellipse", "rect", "line", "polyline", "polygon", "defs", "symbol", "use",
    "clipPath", "mask", "linearGradient", "radialGradient", "stop", "style", "title", "desc",
}
DRAWING_ELEMENTS = {"path", "circle", "ellipse", "rect", "line", "polyline", "polygon", "use", "image"}
# An embedded picture: its type as declared → the extension its bytes must sniff as (accounts.uploads).
_PICTURE = re.compile(r"^data:image/(png|jpeg|webp);base64,([A-Za-z0-9+/=\s]+)$")
_PICTURE_TYPES = {"png": "png", "jpeg": "jpg", "webp": "webp"}
_IMAGE_ATTRIBUTES = {"x", "y", "width", "height", "preserveAspectRatio", "transform", "opacity"}
# url(...) pointing anywhere but an element of this drawing (url(#id)).
_OUTSIDE_URL = re.compile(r"url\(\s*['\"]?\s*(?!#)", re.IGNORECASE)
# A DOCTYPE that only names a DTD (as tracing tools like potrace write): harmless, as the parser never loads
# it; removed before parsing. One with its own declarations ([...], where entities live) is refused.
_PLAIN_DOCTYPE = re.compile(r"<!DOCTYPE[^\[>]*>", re.IGNORECASE)
_NUMBER = re.compile(r"^\s*(-?\d+(?:\.\d+)?)\s*(?:px)?\s*$")


class SvgError(ValueError):
    """Why an upload is not a usable drawing; the message is shown to the organizer."""


def _split(tag):
    """'{namespace}name' → (namespace, name); a plain name has no namespace."""
    if tag.startswith("{"):
        ns, _, name = tag[1:].partition("}")
        return ns, name
    return "", tag


def _unsafe_value(value):
    lowered = value.lower()
    return (
        "javascript:" in lowered
        or "data:" in lowered
        or "@import" in lowered
        or "expression(" in lowered
        or bool(_OUTSIDE_URL.search(value))
    )


def _clean_attributes(element):
    for key in list(element.attrib):
        ns, name = _split(key)
        value = element.attrib[key]
        keep = (
            # Plain attributes, and the old xlink:href; not inkscape:/sodipodi:/xml: and the like.
            (ns == "" or (ns == XLINK_NS and name == "href"))
            and not name.lower().startswith("on")
            and (name != "href" or value.strip().startswith("#"))
            and not _unsafe_value(value)
        )
        if not keep:
            del element.attrib[key]


def _picture(element):
    """The embedded picture's data: URL if `element` (an <image>) carries a real PNG, JPEG or WebP; else None."""
    href = element.attrib.get("href") or element.attrib.get(f"{{{XLINK_NS}}}href") or ""
    match = _PICTURE.match(href.strip())
    if not match:
        return None
    try:
        data = base64.b64decode(re.sub(r"\s", "", match.group(2)), validate=True)
    except (binascii.Error, ValueError):
        return None
    ext = _PICTURE_TYPES[match.group(1)]
    if image_extension(io.BytesIO(data)) != ext:
        return None
    try:
        data = strip_image_metadata(data, ext)  # the drawing is public: no EXIF (GPS, camera) inside it
    except ImageError:
        return None
    return f"data:image/{match.group(1)};base64,{base64.b64encode(data).decode()}"


def _clean_image(element):
    """Keep an <image> only as an embedded picture with its place and size; False if it must go."""
    href = _picture(element)
    if href is None:
        return False
    kept = {k: v for k, v in element.attrib.items() if k in _IMAGE_ATTRIBUTES and not _unsafe_value(v)}
    element.attrib.clear()
    element.attrib.update(kept)
    element.set("href", href)
    for child in list(element):
        element.remove(child)
    element.text = None
    return True


def _clean(element, pictures):
    """Drop disallowed children (whole), clean what stays; True if anything drawable is left inside.
    Embedded pictures kept are counted in `pictures` (a list)."""
    drawable = False
    for child in list(element):
        ns, name = _split(child.tag)
        if ns not in ("", SVG_NS) or name not in ALLOWED_ELEMENTS | {"image"}:
            element.remove(child)
            continue
        if name == "image":
            if not _clean_image(child):
                element.remove(child)
                continue
            child.tag = f"{{{SVG_NS}}}image"
            child.tail = None
            pictures.append(child)
            drawable = True
            continue
        if name == "style" and _unsafe_value(child.text or ""):
            element.remove(child)
            continue
        child.tag = f"{{{SVG_NS}}}{name}"  # an SVG written without xmlns gets it, so it still renders
        _clean_attributes(child)
        child.tail = None
        drawable = _clean(child, pictures) or drawable or name in DRAWING_ELEMENTS
    return drawable


def _view_box(root):
    view_box = root.attrib.get("viewBox")
    if view_box:
        parts = view_box.replace(",", " ").split()
        try:
            numbers = [float(p) for p in parts]
        except ValueError:
            numbers = []
        if len(numbers) == 4 and numbers[2] > 0 and numbers[3] > 0:
            return " ".join(parts)
    width, height = (_NUMBER.match(root.attrib.get(k, "")) for k in ("width", "height"))
    if width and height and float(width.group(1)) > 0 and float(height.group(1)) > 0:
        return f"0 0 {width.group(1)} {height.group(1)}"
    raise SvgError("The SVG needs a viewBox (or a width and height in pixels).")


def sanitize_svg(data):
    """The upload `data` (bytes) rebuilt as a safe SVG document (str); SvgError if it is not a usable one."""
    if len(data) > MAX_BYTES_WITH_PICTURE:
        raise SvgError("The file is too large. Use an SVG up to 100 KB, or a smaller picture.")
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise SvgError("Upload an SVG file (saved as UTF-8 text).") from None
    text = _PLAIN_DOCTYPE.sub("", text, count=1)
    if re.search(r"<!(DOCTYPE|ENTITY)", text, re.IGNORECASE):
        raise SvgError("Save the SVG without a DOCTYPE (most editors have a plain SVG export).")
    try:
        root = ET.fromstring(text)
    except ET.ParseError:
        raise SvgError("This file is not a valid SVG.") from None
    ns, name = _split(root.tag)
    if name != "svg" or ns not in ("", SVG_NS):
        raise SvgError("This file is not an SVG drawing.")
    view_box = _view_box(root)
    root.tag = f"{{{SVG_NS}}}svg"
    _clean_attributes(root)
    for key in ("width", "height", "x", "y"):
        root.attrib.pop(key, None)
    root.set("viewBox", view_box)
    root.text = None
    pictures = []
    try:
        drawable = _clean(root, pictures)
    except RecursionError:
        raise SvgError("The SVG is nested too deeply. Export it again, flattened.") from None
    if not drawable:
        raise SvgError("The SVG has nothing to draw (no paths or shapes).")
    if not pictures and len(data) > MAX_BYTES:
        raise SvgError("The SVG must be 100 KB or smaller. Simplify the drawing or export it without extras.")
    return ET.tostring(root, encoding="unicode")
