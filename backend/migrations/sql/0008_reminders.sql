-- WhatsApp reminders (click-to-send): who handled a reminder, no duplicates, and customers who opt out.

-- A customer who says "STOP" must never be messaged again. The owner flips this flag, and the app then
-- skips all their pending reminders and creates no new ones.
ALTER TABLE customers ADD COLUMN whatsapp_opt_out boolean NOT NULL DEFAULT false;

-- Who tapped "sent" or "skip" (a pending reminder has nobody yet).
ALTER TABLE reminders ADD COLUMN handled_by bigint;
ALTER TABLE reminders ADD CONSTRAINT reminders_handled_by_fk
    FOREIGN KEY (business_id, handled_by) REFERENCES users (business_id, id);

-- A reminder is "sent" exactly when it has a sent time, and "pending" exactly when nobody has handled it.
ALTER TABLE reminders ADD CONSTRAINT reminders_sent_has_time CHECK ((status = 'sent') = (sent_at IS NOT NULL));
ALTER TABLE reminders ADD CONSTRAINT reminders_pending_unhandled CHECK ((status = 'pending') = (handled_by IS NULL));

-- One reminder of each kind per job, so a reschedule updates it and nothing is ever sent twice.
CREATE UNIQUE INDEX reminders_one_per_job_kind ON reminders (business_id, job_id, kind) WHERE job_id IS NOT NULL;
