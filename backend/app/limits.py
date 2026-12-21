"""Two guards in front of every request: how big it may be, and how often one visitor may ask.

* Size: a normal request may be 1 MB; a photo upload a little over the photo limit. Anything bigger is refused with
  413 BEFORE it is read into memory, whether the sender declared a length or sends chunks without one.
* Rate: per visitor address, per minute, with a much lower limit for login attempts. Over the limit gets 429 with
  Retry-After. This is in-memory per process, which is right for one server; with several servers use a shared
  store or the proxy's own limit.
Both read the settings on every request, so they can be tuned (and tested) without restarting.
"""
import math
import re
import time
from collections import deque

from starlette.responses import JSONResponse

from app.config import settings

PHOTO_UPLOAD = re.compile(r"^/(my/)?jobs/\d+/photos$")
UNLIMITED_PATHS = {"/health", "/ready"}   # monitoring must always get through
MULTIPART_OVERHEAD = 1_000_000


class _TooBig(Exception):
    pass


class RequestSizeLimitMiddleware:
    def __init__(self, app):
        self.app = app

    @staticmethod
    def limit_for(scope) -> int:
        if scope["method"] == "POST" and PHOTO_UPLOAD.match(scope["path"]):
            return settings.max_photo_bytes + MULTIPART_OVERHEAD
        return settings.max_request_bytes

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        limit = self.limit_for(scope)
        declared = dict(scope["headers"]).get(b"content-length")
        if declared is not None:
            try:
                too_big = int(declared) > limit
            except ValueError:
                too_big = True
            if too_big:
                return await self._refuse(scope, receive, send)

        received, started, exceeded = 0, False, False

        async def counting_receive():
            nonlocal received, exceeded
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > limit:   # chunked, or lying about its length
                    exceeded = True
                    raise _TooBig()
            return message

        async def tracking_send(message):
            nonlocal started
            if exceeded:
                return   # the app may have turned our stop into its own 400; the answer is 413, sent below
            if message["type"] == "http.response.start":
                started = True
            await send(message)

        try:
            await self.app(scope, counting_receive, tracking_send)
        except _TooBig:
            pass
        if exceeded and not started:
            await self._refuse(scope, receive, send)

    @staticmethod
    async def _refuse(scope, receive, send):
        await JSONResponse({"detail": "The request is too large."}, status_code=413)(scope, receive, send)


class RateLimiter:
    """A sliding one-minute window per key. `clock` can be replaced in tests."""

    def __init__(self, clock=time.monotonic, window: float = 60.0, max_keys: int = 50_000):
        self.clock, self.window, self.max_keys = clock, window, max_keys
        self.hits: dict[str, deque] = {}

    def check(self, key: str, limit: int) -> int:
        """0 if allowed (and counted), otherwise how many seconds to wait."""
        if limit <= 0:
            return 0
        now = self.clock()
        recent = self.hits.setdefault(key, deque())
        while recent and now - recent[0] >= self.window:
            recent.popleft()
        if len(recent) >= limit:
            return max(1, math.ceil(self.window - (now - recent[0])))
        recent.append(now)
        if len(self.hits) > self.max_keys:   # never grow without bound
            self.hits = {k: v for k, v in self.hits.items() if v and now - v[-1] < self.window}
        return 0


limiter = RateLimiter()


def client_address(scope) -> str:
    if settings.trust_proxy_headers:
        forwarded = dict(scope["headers"]).get(b"x-forwarded-for", b"").decode("latin-1").split(",")[0].strip()
        if forwarded:
            return forwarded
    client = scope.get("client")
    return client[0] if client else "unknown"


class RateLimitMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["path"] in UNLIMITED_PATHS:
            return await self.app(scope, receive, send)
        address = client_address(scope)
        wait = 0
        if scope["method"] == "POST" and scope["path"] == "/auth/login":
            wait = limiter.check(f"login:{address}", settings.rate_limit_login_per_minute)
        if not wait:
            wait = limiter.check(f"all:{address}", settings.rate_limit_per_minute)
        if wait:
            return await JSONResponse({"detail": "Too many requests. Please slow down and try again shortly."},
                                      status_code=429, headers={"Retry-After": str(wait)})(scope, receive, send)
        await self.app(scope, receive, send)
