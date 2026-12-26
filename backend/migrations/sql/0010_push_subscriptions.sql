-- Push notifications: one row per phone or browser that agreed to receive them.
--
-- A subscription is the push service's address for one device (the endpoint) plus the two keys that let us encrypt a message
-- only that device can read. The endpoint is a capability: whoever holds it can send to the device. So the table is private to the
-- business like every other business table (row-level security, forced), and the server only ever sends to endpoints of a
-- few known push services (checked in the application, see app/push.py).
--
-- One endpoint is one device. If another person of the SAME business signs in on that device and turns notifications on, the
-- row moves to them (ON CONFLICT in the application). A different business can never see or touch it.

CREATE TABLE push_subscriptions (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    business_id  bigint NOT NULL REFERENCES businesses(id),
    user_id      bigint NOT NULL,
    endpoint     text NOT NULL CHECK (char_length(endpoint) BETWEEN 20 AND 2048 AND endpoint LIKE 'https://%'),
    p256dh       text NOT NULL CHECK (char_length(p256dh) BETWEEN 20 AND 200),   -- the device's public key (base64url)
    auth         text NOT NULL CHECK (char_length(auth) BETWEEN 10 AND 100),      -- the device's shared secret (base64url)
    created_at   timestamptz NOT NULL DEFAULT now(),
    UNIQUE (business_id, endpoint),
    FOREIGN KEY (business_id, user_id) REFERENCES users (business_id, id) ON DELETE CASCADE
);
CREATE INDEX push_subscriptions_user_idx ON push_subscriptions (business_id, user_id);

ALTER TABLE push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE push_subscriptions FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON push_subscriptions
    USING      (business_id = NULLIF(current_setting('app.business_id', true), '')::bigint)
    WITH CHECK (business_id = NULLIF(current_setting('app.business_id', true), '')::bigint);

GRANT SELECT, INSERT, UPDATE, DELETE ON push_subscriptions TO app_user;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_user;
