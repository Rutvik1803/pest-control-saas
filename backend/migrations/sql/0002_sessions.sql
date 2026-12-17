-- Server-side login sessions (replaces the stateless signed token).
--
-- The browser holds a random token. We store only its SHA-256 hash, so a database leak does not
-- hand out working sessions. Logging out deletes the row, so a copied cookie stops working at once.
--
-- No business_id column and no row-level security, on purpose (same reason as `users`): the session
-- is looked up BEFORE we know which business the request belongs to. The token is 256 bits of
-- randomness, so it cannot be guessed.

CREATE TABLE sessions (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id     bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash  text NOT NULL UNIQUE,
    created_at  timestamptz NOT NULL DEFAULT now(),
    expires_at  timestamptz NOT NULL
);
CREATE INDEX sessions_user_idx ON sessions (user_id);

GRANT SELECT, INSERT, DELETE ON sessions TO app_user;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_user;

-- "Log out everywhere" is now: DELETE FROM sessions WHERE user_id = ...
ALTER TABLE users DROP COLUMN token_version;
