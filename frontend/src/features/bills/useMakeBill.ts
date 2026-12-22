import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'

import { ApiError } from '@/api/client'
import { useOneAtATime } from '@/lib/useOneAtATime'

import { createBill, summaryOf } from './api'

/**
 * Making the bill for a finished job, from the job's own page or from the Money page's "to bill" list. It opens the new bill,
 * and marks everything that lists or counts bills or jobs as out of date. A quick double tap sends one request; "this job
 * already has a bill" (someone made it a moment ago) is shown, and the screens look again so they catch up.
 */
export function useMakeBill(jobId: number) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const oneAtATime = useOneAtATime()
  const mutation = useMutation({
    mutationFn: () => createBill(jobId),
    onSuccess: (made) => {
      queryClient.setQueryData(['bill-of-job', jobId], summaryOf(made))
      void queryClient.invalidateQueries({ queryKey: ['bills'] })
      void queryClient.invalidateQueries({ queryKey: ['jobs'] }) // the "to bill" list no longer has this job
      void queryClient.invalidateQueries({ queryKey: ['overview'] })
      navigate(`/money/bills/${made.id}`, { state: { made: true } })
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) {
        void queryClient.invalidateQueries({ queryKey: ['bill-of-job', jobId] })
        void queryClient.invalidateQueries({ queryKey: ['jobs'] })
      }
    },
    onSettled: oneAtATime.finish,
  })
  const problem = mutation.isError ? (mutation.error instanceof ApiError ? (mutation.error.status === 401 ? null : mutation.error.message) : 'Something went wrong. Please try again.') : null
  return { make: () => oneAtATime.start() && mutation.mutate(), pending: mutation.isPending, problem }
}
