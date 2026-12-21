import { useQuery } from '@tanstack/react-query'

import { getCustomer } from './api'

/** One customer, kept in memory under their id so the page, the edit form and the list stay in step. */
export function useCustomer(id: number | null) {
  return useQuery({
    queryKey: ['customer', id],
    queryFn: ({ signal }) => getCustomer(id as number, signal),
    enabled: id !== null,
    staleTime: 30_000,
  })
}
