import type { JobSummary } from '@/features/customers/api'

export type JobStatus = JobSummary['status']

/** How each job status is shown: a tone and a plain word. */
export const JOB_STATUS: Record<JobStatus, readonly ['success' | 'warning' | 'info' | 'quiet', string]> = {
  quoted: ['info', 'Quote'],
  scheduled: ['info', 'Scheduled'],
  completed: ['success', 'Done'],
  cancelled: ['quiet', 'Cancelled'],
}
