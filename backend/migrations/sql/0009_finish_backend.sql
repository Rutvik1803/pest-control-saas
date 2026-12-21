-- Finishing the backend: photos, password changes, customer erasure, and a payment reminder.

-- Photos: who uploaded each one, and what was stored. The file itself lives in private storage under a random
-- key (never the uploader's file name). storage_key is unique so two rows can never share a file.
ALTER TABLE job_photos ADD COLUMN uploaded_by bigint;
ALTER TABLE job_photos ADD COLUMN content_type text NOT NULL DEFAULT 'image/jpeg';
ALTER TABLE job_photos ADD COLUMN size_bytes integer NOT NULL DEFAULT 0 CHECK (size_bytes >= 0);
ALTER TABLE job_photos ADD COLUMN width integer;
ALTER TABLE job_photos ADD COLUMN height integer;
ALTER TABLE job_photos ADD CONSTRAINT job_photos_uploaded_by_fk
    FOREIGN KEY (business_id, uploaded_by) REFERENCES users (business_id, id);
ALTER TABLE job_photos ADD CONSTRAINT job_photos_key_unique UNIQUE (storage_key);

-- When a person last changed their password.
ALTER TABLE users ADD COLUMN password_changed_at timestamptz;

-- A customer who asked to be erased keeps their id (jobs and bills still point at it) but loses everything personal.
ALTER TABLE customers ADD COLUMN anonymized_at timestamptz;

-- A reminder for an unpaid bill.
ALTER TABLE reminders DROP CONSTRAINT reminders_kind_check;
ALTER TABLE reminders ADD CONSTRAINT reminders_kind_check
    CHECK (kind IN ('job_confirmation', 'followup', 'warranty_expiry', 'payment_due'));
