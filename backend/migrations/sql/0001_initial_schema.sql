-- Pest control app: first schema (PostgreSQL)
-- Based on docs/friend-answers.md and docs/security.md. This becomes the first Alembic migration.
--
-- Rules:
--   * Every business-owned table has business_id, and every query filters by it.
--   * The database enforces tenant isolation too (composite foreign keys + row-level security),
--     so one forgotten WHERE clause in the app cannot leak another business's data.
--   * Status columns are text + CHECK, not Postgres enums (easier to change later).
--   * Money is numeric(10,2) in rupees.
--   * Yearly contracts (AMC) are NOT here. Add a `contracts` table when the first one exists.

CREATE TABLE businesses (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name        text NOT NULL,
    settings    jsonb NOT NULL DEFAULT '{}',   -- e.g. bill header, UPI id, default warranty text
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
    id                   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    business_id          bigint NOT NULL REFERENCES businesses(id),
    name                 text NOT NULL,
    phone                text NOT NULL UNIQUE,      -- login id; globally unique so login can find the business
    password_hash        text NOT NULL,             -- argon2id hash, never the password
    role                 text NOT NULL CHECK (role IN ('owner', 'staff', 'technician')),
    is_active            boolean NOT NULL DEFAULT true,
    token_version        integer NOT NULL DEFAULT 0,   -- bump to log this user out everywhere
    failed_login_count   integer NOT NULL DEFAULT 0,   -- account lockout after repeated failures
    locked_until         timestamptz,
    created_at           timestamptz NOT NULL DEFAULT now(),
    UNIQUE (business_id, id)                        -- target for composite foreign keys
);

CREATE TABLE customers (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    business_id bigint NOT NULL REFERENCES businesses(id),
    name        text NOT NULL,
    phone       text NOT NULL,
    address     text,
    area        text,                           -- neighbourhood, e.g. "Satellite"
    notes       text,
    created_at  timestamptz NOT NULL DEFAULT now(),
    UNIQUE (business_id, id)
);
-- Warranty lookup: "find the customer by phone" must be fast and tenant-scoped.
CREATE INDEX customers_business_phone_idx ON customers (business_id, phone);

-- The price list: one row per service he sells.
-- e.g. "Cockroach - indoor spraying", "Cockroach - drilling treatment", "Cockroach - gel", "Termite", "Rodent"
CREATE TABLE services (
    id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    business_id         bigint NOT NULL REFERENCES businesses(id),
    name                text NOT NULL,
    pest_type           text NOT NULL CHECK (pest_type IN ('cockroach', 'termite', 'rodent', 'other')),
    rate_per_sqft       numeric(10,2) NOT NULL CHECK (rate_per_sqft >= 0),
    warranty_months     integer NOT NULL DEFAULT 0 CHECK (warranty_months >= 0),
    is_active           boolean NOT NULL DEFAULT true,
    UNIQUE (business_id, name),
    UNIQUE (business_id, id)
);

-- One visit to a customer's property. Status is the pipeline:
--   quoted -> scheduled -> completed      (or cancelled at any point)
CREATE TABLE jobs (
    id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    business_id         bigint NOT NULL REFERENCES businesses(id),
    customer_id         bigint NOT NULL,
    technician_id       bigint,                               -- null until assigned
    status              text NOT NULL DEFAULT 'quoted'
                        CHECK (status IN ('quoted', 'scheduled', 'completed', 'cancelled')),
    scheduled_date      date,
    customer_confirmed  boolean NOT NULL DEFAULT false,       -- the day-before confirmation
    completed_at        timestamptz,
    notes               text,                                 -- technician notes
    total_amount        numeric(10,2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),   -- sum of job_items.amount
    technician_cut      numeric(10,2) NOT NULL DEFAULT 0 CHECK (technician_cut >= 0), -- fixed amount per job
    technician_paid_at  timestamptz,                          -- when he handed over the cut
    created_at          timestamptz NOT NULL DEFAULT now(),
    UNIQUE (business_id, id),
    -- A job can only point at a customer/technician of the SAME business.
    FOREIGN KEY (business_id, customer_id)   REFERENCES customers (business_id, id),
    FOREIGN KEY (business_id, technician_id) REFERENCES users (business_id, id)
);
-- Technician's "today" screen and the owner's "this week" screen.
CREATE INDEX jobs_business_date_idx ON jobs (business_id, scheduled_date);
CREATE INDEX jobs_business_customer_idx ON jobs (business_id, customer_id);

-- What was sold in a job. A job can have several lines (e.g. drilling + gel).
-- rate and warranty are COPIED from services at quote time, so later price changes
-- never alter an old quote or bill.
CREATE TABLE job_items (
    id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    business_id       bigint NOT NULL REFERENCES businesses(id),
    job_id            bigint NOT NULL,
    service_id        bigint NOT NULL,
    area_sqft         numeric(10,2) NOT NULL CHECK (area_sqft > 0),
    rate_per_sqft     numeric(10,2) NOT NULL CHECK (rate_per_sqft >= 0),
    amount            numeric(10,2) NOT NULL CHECK (amount >= 0),  -- area_sqft * rate_per_sqft (may be edited by hand)
    warranty_months   integer NOT NULL DEFAULT 0 CHECK (warranty_months >= 0),
    warranty_ends_on  date,                                   -- set when the job is completed
    FOREIGN KEY (business_id, job_id)     REFERENCES jobs (business_id, id) ON DELETE CASCADE,
    FOREIGN KEY (business_id, service_id) REFERENCES services (business_id, id)
);
-- "Which warranties expire soon?" drives the renewal reminders.
CREATE INDEX job_items_warranty_idx ON job_items (business_id, warranty_ends_on);

CREATE TABLE job_photos (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    business_id  bigint NOT NULL REFERENCES businesses(id),
    job_id       bigint NOT NULL,
    storage_key  text NOT NULL,                               -- random key in PRIVATE object storage, never the file itself
    created_at   timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (business_id, job_id) REFERENCES jobs (business_id, id) ON DELETE CASCADE
);

CREATE TABLE invoices (
    id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    business_id     bigint NOT NULL REFERENCES businesses(id),
    job_id          bigint NOT NULL,
    invoice_number  text NOT NULL,
    amount          numeric(10,2) NOT NULL CHECK (amount >= 0),
    status          text NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid', 'paid')),
    payment_method  text CHECK (payment_method IN ('cash', 'upi', 'other')),
    issued_at       timestamptz NOT NULL DEFAULT now(),
    paid_at         timestamptz,
    UNIQUE (business_id, invoice_number),
    UNIQUE (job_id),                                          -- one invoice per job in v1
    FOREIGN KEY (business_id, job_id) REFERENCES jobs (business_id, id)
);

-- A to-do list of messages to send. With click-to-send WhatsApp, a reminder is
-- "pending" until a person taps the link, then it becomes "sent".
CREATE TABLE reminders (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    business_id  bigint NOT NULL REFERENCES businesses(id),
    customer_id  bigint NOT NULL,
    job_id       bigint,
    kind         text NOT NULL CHECK (kind IN ('job_confirmation', 'followup', 'warranty_expiry')),
    channel      text NOT NULL DEFAULT 'whatsapp_link',
    due_on       date NOT NULL,
    status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'skipped')),
    sent_at      timestamptz,
    FOREIGN KEY (business_id, customer_id) REFERENCES customers (business_id, id),
    FOREIGN KEY (business_id, job_id)      REFERENCES jobs (business_id, id)
);
CREATE INDEX reminders_business_due_idx ON reminders (business_id, status, due_on);

-- Append-only record of who did what. The app role can INSERT and SELECT, never UPDATE or DELETE.
-- Never put passwords, tokens, or full customer details in `detail`.
CREATE TABLE audit_log (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    business_id  bigint NOT NULL REFERENCES businesses(id),
    user_id      bigint,
    action       text NOT NULL,                -- e.g. 'login_failed', 'invoice_marked_paid', 'customer_deleted'
    entity       text,
    entity_id    bigint,
    detail       jsonb NOT NULL DEFAULT '{}',
    ip           inet,
    created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_business_time_idx ON audit_log (business_id, created_at);

-- ---------------------------------------------------------------------------
-- Row-level security: the database itself hides other businesses' rows.
--
-- How it works: for every request the app opens a transaction and runs
--     SET LOCAL app.business_id = '<id from the verified login token>';
-- Rows whose business_id does not match are invisible and cannot be written.
-- If app.business_id is not set, NO rows are visible (it fails closed).
--
-- Not covered on purpose: `businesses` and `users`. Login has to look up a user
-- before it knows the business. Those two tables are protected in app code and
-- by tests instead (see docs/security.md).
-- ---------------------------------------------------------------------------
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN
        -- NOLOGIN here. Whoever deploys runs ALTER ROLE app_user LOGIN PASSWORD '...'
        -- outside git. The role is not a superuser and cannot bypass RLS.
        CREATE ROLE app_user NOLOGIN NOSUPERUSER NOBYPASSRLS;
    END IF;
END $$;

DO $$
DECLARE
    t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['customers', 'services', 'jobs', 'job_items',
                             'job_photos', 'invoices', 'reminders', 'audit_log']
    LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
        EXECUTE format(
            $p$CREATE POLICY tenant_isolation ON %I
               USING      (business_id = NULLIF(current_setting('app.business_id', true), '')::bigint)
               WITH CHECK (business_id = NULLIF(current_setting('app.business_id', true), '')::bigint)$p$, t);
    END LOOP;
END $$;

-- Least privilege for the app's database role.
GRANT USAGE ON SCHEMA public TO app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_user;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_user;
REVOKE UPDATE, DELETE ON audit_log FROM app_user;
-- Alembic's own bookkeeping table is none of the app's business.
REVOKE ALL ON alembic_version FROM app_user;

-- Reminder for every FUTURE table with business_id: add the composite foreign keys, enable + force
-- row-level security with the tenant_isolation policy, and grant to app_user.
-- tests/test_schema_security.py fails if a business table is missing row-level security.
