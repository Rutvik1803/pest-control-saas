"""Shared input rules. Every text field that is saved to or searched in the database must use SafeText."""
import re
from typing import Annotated

from pydantic import AfterValidator, BeforeValidator


def _no_nul(value: str) -> str:
    # PostgreSQL text cannot hold a NUL (0x00) character. Left alone, one in a name or a search box
    # makes the database fail and the user sees a 500 error. Refuse it up front with a clear 422.
    if "\x00" in value:
        raise ValueError("Text cannot contain NUL (0x00) characters.")
    return value


SafeText = Annotated[str, AfterValidator(_no_nul)]


def _clean_phone(value):
    if not isinstance(value, str):
        raise ValueError("Phone must be text.")
    value = re.sub(r"[ \-]", "", value.strip())  # accept "98765 43210" and "98765-43210"
    if not re.fullmatch(r"\+?[0-9]{5,15}", value):
        raise ValueError("Phone must be 5 to 15 digits, with an optional leading +.")
    return value


# A cleaned phone number: spaces and dashes removed, digits only (optional leading +).
Phone = Annotated[str, BeforeValidator(_clean_phone)]
