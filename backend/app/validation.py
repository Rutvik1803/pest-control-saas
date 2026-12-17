"""Shared input rules. Every text field that is saved to or searched in the database must use SafeText."""
from typing import Annotated

from pydantic import AfterValidator


def _no_nul(value: str) -> str:
    # PostgreSQL text cannot hold a NUL (0x00) character. Left alone, one in a name or a search box
    # makes the database fail and the user sees a 500 error. Refuse it up front with a clear 422.
    if "\x00" in value:
        raise ValueError("Text cannot contain NUL (0x00) characters.")
    return value


SafeText = Annotated[str, AfterValidator(_no_nul)]
