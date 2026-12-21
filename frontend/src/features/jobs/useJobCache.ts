import { useQueryClient } from '@tanstack/react-query'

import type { Job } from './api'

/** After a job changes: show the new version at once, and mark everything that lists or counts jobs as out of date. */
export function useAfterJobChange() {
  const queryClient = useQueryClient()
  return (job: Job) => {
    queryClient.setQueryData(['job', job.id], job)
    void queryClient.invalidateQueries({ queryKey: ['jobs'] })
    void queryClient.invalidateQueries({ queryKey: ['customer', job.customer.id, 'jobs'] })
    void queryClient.invalidateQueries({ queryKey: ['overview'] })
  }
}
