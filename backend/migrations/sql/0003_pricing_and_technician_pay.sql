-- Per-technician pay, and sanity limits on money columns.

-- Each technician has their own fixed pay per job. It becomes the default when a job is assigned to them
-- (jobs.technician_cut will hold a COPY, so changing this later never rewrites old jobs).
-- Only meaningful for technicians; the API refuses a non-zero value for anyone else.
ALTER TABLE users ADD COLUMN job_cut numeric(10,2) NOT NULL DEFAULT 0
    CHECK (job_cut >= 0 AND job_cut <= 1000000);

-- Limits that keep every price inside numeric(10,2) even when an area and a rate are multiplied.
-- 50,000 sq ft x 1,000 per sq ft = 50,000,000, which fits. The API enforces the same limits.
ALTER TABLE services ADD CONSTRAINT services_rate_sane CHECK (rate_per_sqft <= 1000);
ALTER TABLE job_items ADD CONSTRAINT job_items_area_sane CHECK (area_sqft <= 50000);
