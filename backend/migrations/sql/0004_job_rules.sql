-- Jobs: a separate note for the technician, and rules that keep a job's data consistent.

-- `notes` is the office's instructions for the job. `completion_notes` is what the technician writes when done.
ALTER TABLE jobs ADD COLUMN completion_notes text;
ALTER TABLE jobs ADD CONSTRAINT jobs_notes_len CHECK (char_length(notes) <= 2000);
ALTER TABLE jobs ADD CONSTRAINT jobs_completion_notes_len CHECK (char_length(completion_notes) <= 2000);

-- A scheduled job always has a date AND a technician.
ALTER TABLE jobs ADD CONSTRAINT jobs_scheduled_needs_date_and_technician
    CHECK (status <> 'scheduled' OR (scheduled_date IS NOT NULL AND technician_id IS NOT NULL));

-- A job is completed exactly when it has a completion time.
ALTER TABLE jobs ADD CONSTRAINT jobs_completed_matches_time
    CHECK ((status = 'completed') = (completed_at IS NOT NULL));
