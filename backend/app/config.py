from typing import Literal

from pydantic import SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """All configuration comes from environment variables (or backend/.env). No secrets in code."""

    # hide_input_in_errors: a start-up error must never print the values it was given (they include secret keys).
    model_config = SettingsConfigDict(env_file=".env", extra="ignore", hide_input_in_errors=True)

    environment: str = "development"
    # Only our own frontend may call the API from a browser. Never use "*".
    cors_origins: list[str] = ["http://localhost:5173"]
    # The app connects as the limited `app_user` role (row-level security applies to it).
    database_url: str | None = None
    # Migrations connect as the table owner. Used only by Alembic, never by the running app.
    migration_database_url: str | None = None

    # How big a request may be. Photos are the only large uploads.
    max_request_bytes: int = 1_000_000
    max_photo_bytes: int = 8_000_000
    max_photos_per_job: int = 12
    max_image_pixels: int = 40_000_000
    # Where uploaded photos are kept (a private folder; never served directly). Use a persistent volume in production.
    upload_dir: str = "uploads"
    # Where photo files live: "disk" (the private folder above) or "s3" (a PRIVATE bucket on any S3-compatible service,
    # for example Cloudflare R2). Use "s3" wherever the disk does not last, such as a serverless host.
    storage_backend: Literal["disk", "s3"] = "disk"
    s3_bucket: str | None = None
    s3_endpoint_url: str | None = None  # e.g. https://<account id>.r2.cloudflarestorage.com ; empty for AWS itself
    s3_access_key_id: str | None = None
    s3_secret_access_key: SecretStr | None = None  # a secret: never printed, never logged
    s3_region: str = "auto"  # Cloudflare R2 uses "auto"; AWS needs the real region name
    # Ask the service to refuse writing over an existing file (the S3 "If-None-Match" header). Turn off for a service that
    # does not understand it: Backblaze B2 answers by dropping the connection (checked against the real service).
    s3_conditional_write: bool = True

    # Per visitor address, per minute. 0 turns a limit off. Login is limited much harder than the rest.
    rate_limit_login_per_minute: int = 20
    rate_limit_per_minute: int = 600
    # true ONLY behind a proxy that sets X-Forwarded-For itself; otherwise anyone could fake their address.
    trust_proxy_headers: bool = False

    # The longest any single request may take before the visitor gets a clean 504.
    request_timeout_seconds: int = 30

    # How long the app waits for the database before giving up, so a database problem becomes a quick,
    # clean "try again" instead of a request that hangs.
    db_connect_timeout_seconds: int = 5
    # Longest a single query may run. A runaway query (for example a huge search) is cancelled.
    db_statement_timeout_ms: int = 15000
    # true when DATABASE_URL goes through a connection pooler (for example Neon's "-pooler" address, used by serverless
    # hosts). A pooler in transaction mode refuses connection start-up options and shares connections between visitors, so
    # the app then (1) sets the query time limit inside every transaction instead and (2) turns off prepared statements.
    db_pooler_mode: bool = False

    # Push notifications to a phone (the web "VAPID" standard). All three together, or none: without them the feature is simply off
    # and nothing else changes. The private key is a secret; make the pair with  python scripts/make_vapid_keys.py
    vapid_public_key: str | None = None    # shown to the browser so it can subscribe (not secret)
    vapid_private_key: SecretStr | None = None
    vapid_subject: str | None = None       # who is sending: an https:// address or a mailto: address

    # 'Today' for jobs and warranties is today in this time zone (an IANA name).
    business_timezone: str = "Asia/Kolkata"

    # A login session lasts this long, then the person must log in again.
    session_hours: int = 12
    # After this many wrong passwords in a row the account locks for lockout_minutes.
    max_failed_logins: int = 5
    lockout_minutes: int = 15


    @property
    def push_enabled(self) -> bool:
        return bool(self.vapid_public_key and self.vapid_private_key and self.vapid_subject)

    @model_validator(mode="after")
    def _push_is_complete_and_matched(self) -> "Settings":
        """Half-set or mismatched keys would only show up as notifications that silently never arrive, so refuse to start."""
        given = [bool(self.vapid_public_key), bool(self.vapid_private_key), bool(self.vapid_subject)]
        if any(given) and not all(given):
            raise ValueError("Push notifications need VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT together (or none of them).")
        if all(given):
            from app.vapid import public_key_of, subject_is_valid

            if not subject_is_valid(self.vapid_subject):
                raise ValueError("VAPID_SUBJECT must be a mailto: address or a bare https://host name (no path), e.g. https://example.org")

            if public_key_of(self.vapid_private_key.get_secret_value()) != self.vapid_public_key:
                raise ValueError("VAPID_PUBLIC_KEY does not belong to VAPID_PRIVATE_KEY (they must be made together).")
        return self

    @model_validator(mode="after")
    def _storage_is_complete(self) -> "Settings":
        """Fail at start-up, with a clear message, rather than on the first photo upload."""
        if self.storage_backend == "s3":
            missing = [name for name in ("s3_bucket", "s3_access_key_id", "s3_secret_access_key") if not getattr(self, name)]
            if missing:
                raise ValueError("STORAGE_BACKEND=s3 needs these settings too: " + ", ".join(m.upper() for m in missing))
        return self


settings = Settings()
