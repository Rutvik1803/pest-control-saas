"""Turning an uploaded file into a safe photo, or refusing it.

We never trust what a file CLAIMS to be (its name, or the content type the sender gave). We open it, check what it
really is, decode it fully, and save a brand-new JPEG. That one step removes a whole class of problems:
  * hidden data (GPS location, camera details, thumbnails, comments) is not copied across,
  * anything appended after the image, or a file that is also valid as something else, is dropped,
  * a phone photo that is rotated by a flag is rotated for real,
  * huge or malicious dimensions are refused BEFORE the pixels are decoded (a "decompression bomb").
"""
from io import BytesIO

from PIL import Image, ImageOps, UnidentifiedImageError

from app.config import settings

ALLOWED_FORMATS = {"JPEG", "PNG", "WEBP"}
MAX_SIDE = 2000  # longest side after saving; plenty for a report, and keeps files small


class BadImage(Exception):
    """The file cannot be accepted. The message is safe to show the person."""


def process(data: bytes) -> tuple[bytes, int, int]:
    """Returns (jpeg_bytes, width, height), or raises BadImage."""
    if not data:
        raise BadImage("The file is empty.")
    if len(data) > settings.max_photo_bytes:
        raise BadImage("The photo is too large.")
    Image.MAX_IMAGE_PIXELS = settings.max_image_pixels
    try:
        image = Image.open(BytesIO(data))
        if image.format not in ALLOWED_FORMATS:
            raise BadImage("Only JPEG, PNG, or WebP photos are accepted.")
        if image.width * image.height > settings.max_image_pixels:   # known from the header, before decoding anything
            raise BadImage("The photo has too many pixels.")
        image.load()  # decode everything now, so a truncated or corrupt file fails here
    except BadImage:
        raise
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError, Image.DecompressionBombError, MemoryError):
        raise BadImage("That is not a valid photo.")

    image = ImageOps.exif_transpose(image)  # apply the phone's rotation flag for real
    if image.mode in ("RGBA", "LA") or "transparency" in image.info:  # flatten transparency onto white
        background = Image.new("RGB", image.size, (255, 255, 255))
        background.paste(image.convert("RGBA"), mask=image.convert("RGBA").split()[-1])
        image = background
    image = image.convert("RGB")
    image.thumbnail((MAX_SIDE, MAX_SIDE), Image.LANCZOS)
    out = BytesIO()
    image.save(out, format="JPEG", quality=85, optimize=True)  # no exif= argument, so no metadata is written
    return out.getvalue(), image.width, image.height
