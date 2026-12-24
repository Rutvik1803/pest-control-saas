"""The way into the backend on a serverless host (Vercel).

The web app and the API share one address, and the API lives under /api there. The backend's own routes have no
/api in front (`/customers`, not `/api/customers`), exactly as when the dev server's proxy or a reverse proxy removes
the prefix. So this wrapper removes a leading "/api" and hands the rest to the normal backend. Nothing else changes:
every rule (login, the site check, roles, limits) is the backend's own.
"""
from app.main import app as backend

PREFIX = "/api"


class StripApiPrefix:
    """Plain ASGI wrapper: '/api/customers' becomes '/customers'. '/apix' and '/customers' are left exactly as they are."""

    def __init__(self, inner, prefix: str = PREFIX):
        self.inner = inner
        self.prefix = prefix

    async def __call__(self, scope, receive, send):
        if scope["type"] in ("http", "websocket"):
            path = scope.get("path", "")
            if path == self.prefix or path.startswith(self.prefix + "/"):
                scope = dict(scope)
                scope["path"] = path[len(self.prefix):] or "/"
                raw = scope.get("raw_path")
                if raw is not None and raw.startswith(self.prefix.encode()):
                    scope["raw_path"] = raw[len(self.prefix):] or b"/"
        await self.inner(scope, receive, send)


application = StripApiPrefix(backend)
