"""A time limit on every request, so a stuck dependency (a frozen database, say) cannot leave a visitor waiting forever.

Why this needs care: our endpoints are ordinary functions that run in worker threads, and a thread
cannot be cancelled while it waits on the database. So instead of cancelling, we STOP WAITING: after the
limit we answer 504 ourselves and let the stuck work finish (or fail) on its own, discarding whatever it
tries to send later. The stuck thread is still tied up until the database answers, which is why the
database also has its own connect and statement time limits (see app/db.py).
"""
import asyncio
import logging

from starlette.responses import JSONResponse

logger = logging.getLogger("app")


def _log_late_failure(task: asyncio.Task) -> None:
    """Work we gave up waiting for finished later. Record a failure, never raise from here."""
    if not task.cancelled() and task.exception() is not None:
        logger.warning("abandoned request failed later: %s", type(task.exception()).__name__)


class RequestTimeoutMiddleware:
    def __init__(self, app, seconds: float):
        self.app = app
        self.seconds = seconds

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)

        started = False   # has the app begun sending a response?
        abandoned = False  # have we already answered 504 ourselves?

        async def guarded_send(message):
            nonlocal started
            if abandoned:
                return  # we already answered; ignore whatever the slow work eventually produces
            if message["type"] == "http.response.start":
                started = True
            await send(message)

        task = asyncio.ensure_future(self.app(scope, receive, guarded_send))
        done, _ = await asyncio.wait({task}, timeout=self.seconds)
        if task in done:
            task.result()  # a normal finish, or re-raise the app's own error as usual
            return
        if started:
            await task  # a response is already streaming; it is too late to change the status
            return

        abandoned = True
        task.add_done_callback(_log_late_failure)
        logger.warning("request abandoned after %ss: %s %s", self.seconds, scope.get("method"), scope.get("path"))
        await JSONResponse({"detail": "The request took too long. Please try again."}, status_code=504,
                           headers={"Retry-After": "5"})(scope, receive, send)
