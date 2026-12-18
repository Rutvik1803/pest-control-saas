-- Technician payouts: rules that keep payout data consistent, and an index for the owner's payout screens.

-- A technician can only have been paid for a job that is completed.
ALTER TABLE jobs ADD CONSTRAINT jobs_paid_out_only_when_completed
    CHECK (technician_paid_at IS NULL OR status = 'completed');

-- Same sanity limit the API applies to a technician's pay per job.
ALTER TABLE jobs ADD CONSTRAINT jobs_cut_sane CHECK (technician_cut <= 1000000);

-- "What do I owe this technician?" only ever looks at completed jobs.
CREATE INDEX jobs_payout_idx ON jobs (business_id, technician_id) WHERE status = 'completed';
