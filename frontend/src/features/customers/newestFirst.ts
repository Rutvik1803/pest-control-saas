import type { JobSummary } from './api'

/** Newest first; jobs with no date yet (quotes) at the top, where they are easy to see. */
export function newestFirst(jobs: JobSummary[]): JobSummary[] {
  return [...jobs].sort((a, b) => {
    if (a.scheduled_date === b.scheduled_date) return b.id - a.id
    if (a.scheduled_date === null) return -1
    if (b.scheduled_date === null) return 1
    return a.scheduled_date < b.scheduled_date ? 1 : -1
  })
}
