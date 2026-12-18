-- Payout receipts: a permanent record of every payment to a technician.
--
-- A payout is one batch of jobs paid at one moment, with its own number (PAY-00001, ...). Its jobs and
-- amounts are frozen in payout_items, so the receipt never changes even if a job's pay is edited later.
-- Voiding a receipt keeps it in the history (marked void) and makes its jobs unpaid again. Nothing is deleted.

ALTER TABLE businesses ADD COLUMN payout_seq integer NOT NULL DEFAULT 0 CHECK (payout_seq >= 0);

CREATE TABLE payouts (
    id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    business_id    bigint NOT NULL REFERENCES businesses(id),
    technician_id  bigint NOT NULL,
    receipt_number text NOT NULL,
    jobs_count     integer NOT NULL CHECK (jobs_count >= 1),
    total          numeric(12,2) NOT NULL CHECK (total >= 0),
    paid_at        timestamptz NOT NULL DEFAULT now(),
    paid_by        bigint NOT NULL,
    voided_at      timestamptz,
    voided_by      bigint,
    UNIQUE (business_id, id),
    UNIQUE (business_id, receipt_number),
    -- everyone involved belongs to the SAME business
    FOREIGN KEY (business_id, technician_id) REFERENCES users (business_id, id),
    FOREIGN KEY (business_id, paid_by)       REFERENCES users (business_id, id),
    FOREIGN KEY (business_id, voided_by)     REFERENCES users (business_id, id),
    CHECK ((voided_at IS NULL) = (voided_by IS NULL))
);
CREATE INDEX payouts_technician_idx ON payouts (business_id, technician_id, id DESC);

-- The jobs on a receipt, with the amount each was paid at the time. Never changes.
CREATE TABLE payout_items (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    business_id  bigint NOT NULL REFERENCES businesses(id),
    payout_id    bigint NOT NULL,
    job_id       bigint NOT NULL,
    amount       numeric(10,2) NOT NULL CHECK (amount >= 0),
    UNIQUE (payout_id, job_id),
    FOREIGN KEY (business_id, payout_id) REFERENCES payouts (business_id, id),
    FOREIGN KEY (business_id, job_id)    REFERENCES jobs (business_id, id)
);
CREATE INDEX payout_items_payout_idx ON payout_items (business_id, payout_id);

-- The job points at the ACTIVE payout that paid it (null once voided), and the two always agree.
ALTER TABLE jobs ADD COLUMN payout_id bigint;
ALTER TABLE jobs ADD CONSTRAINT jobs_payout_fk FOREIGN KEY (business_id, payout_id) REFERENCES payouts (business_id, id);
ALTER TABLE jobs ADD CONSTRAINT jobs_paid_matches_payout CHECK ((technician_paid_at IS NULL) = (payout_id IS NULL));

-- Row-level security: the same tenant rule as every other business table.
DO $$
DECLARE
    t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['payouts', 'payout_items']
    LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
        EXECUTE format(
            $p$CREATE POLICY tenant_isolation ON %I
               USING      (business_id = NULLIF(current_setting('app.business_id', true), '')::bigint)
               WITH CHECK (business_id = NULLIF(current_setting('app.business_id', true), '')::bigint)$p$, t);
    END LOOP;
END $$;

-- Least privilege: history is permanent, so the app can add and read but never delete. A payout may be
-- updated only to void it; payout_items never change.
GRANT SELECT, INSERT, UPDATE ON payouts TO app_user;
GRANT SELECT, INSERT ON payout_items TO app_user;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_user;
