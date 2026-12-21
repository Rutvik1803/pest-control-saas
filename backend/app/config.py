from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """All configuration comes from environment variables (or backend/.env). No secrets in code."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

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

    # 'Today' for jobs and warranties is today in this time zone (an IANA name).
    business_timezone: str = "Asia/Kolkata"

    # A login session lasts this long, then the person must log in again.
    session_hours: int = 12
    # After this many wrong passwords in a row the account locks for lockout_minutes.
    max_failed_logins: int = 5
    lockout_minutes: int = 15


settings = Settings()
