"""Dates for the business. 'Today' means today in the business's own time zone, not the server's.

A server runs on UTC. At 1 a.m. in Ahmedabad it is still yesterday in UTC, so using the server's date
would show the technician yesterday's jobs and start warranties a day early.
"""
from datetime import date, datetime
from zoneinfo import ZoneInfo

from app.config import settings


def today_local() -> date:
    return datetime.now(ZoneInfo(settings.business_timezone)).date()
