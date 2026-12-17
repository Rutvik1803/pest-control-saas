"""Money and area rules. Prices are exact decimals, never floating point (0.1 + 0.2 must be 0.30).

The limits match the database CHECK constraints (migration 0003), and are chosen so that the biggest
possible price, 50,000 sq ft at 1,000 per sq ft, still fits the numeric(10,2) money columns.
"""
from decimal import ROUND_HALF_UP, Decimal
from typing import Annotated

from pydantic import Field

CENTS = Decimal("0.01")
MAX_TOTAL = Decimal("99999999.99")  # the largest value numeric(10,2) can hold

Rate = Annotated[Decimal, Field(ge=0, le=1000, max_digits=10, decimal_places=2)]        # price per sq ft
Area = Annotated[Decimal, Field(gt=0, le=50000, max_digits=10, decimal_places=2)]       # square feet
JobCut = Annotated[Decimal, Field(ge=0, le=1_000_000, max_digits=10, decimal_places=2)]  # technician pay per job


def money(value: Decimal) -> Decimal:
    """Round to whole paise, half-up (2.525 becomes 2.53), the way a person with a calculator would."""
    return value.quantize(CENTS, rounding=ROUND_HALF_UP)
