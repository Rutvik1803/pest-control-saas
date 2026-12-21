import { useQuery } from '@tanstack/react-query'

import { fetchOverview } from './api'

/**
 * Today's date in the BUSINESS's own time zone, from the server (the phone's clock and time zone are not trusted for
 * this). It shares the overview's cached answer, so it costs nothing extra on screens that already show the overview.
 */
export function useBusinessTodayQuery() {
  return useQuery({ queryKey: ['overview'], queryFn: fetchOverview, staleTime: 30_000, select: (overview) => overview.today })
}

/** Just the date: undefined until it arrives, or if it cannot be had. */
export function useBusinessToday(): string | undefined {
  return useBusinessTodayQuery().data
}
