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

    # 'Today' for jobs and warranties is today in this time zone (an IANA name).
    business_timezone: str = "Asia/Kolkata"

    # A login session lasts this long, then the person must log in again.
    session_hours: int = 12
    # After this many wrong passwords in a row the account locks for lockout_minutes.
    max_failed_logins: int = 5
    lockout_minutes: int = 15


settings = Settings()
