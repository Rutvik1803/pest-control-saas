"""Vercel starts this file for every request to /api/... and looks for the name `app`.

All the real code is in backend/app. This file only makes it importable and hands over the wrapped backend
(backend/app/serverless.py removes the leading /api).
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))

from app.serverless import application as app  # noqa: E402  (the path above must be set first)
