import { client, unwrap } from '@/api/client'
import type { components } from '@/api/schema'

export type WarrantyHit = components['schemas']['WarrantyOut']

/** The server returns warranties 50 at a time. */
export const WARRANTIES_PAGE_SIZE = 50

/** What the server's `status` filter accepts. */
export type ServerStatus = 'all' | 'covered' | 'expiring' | 'expired'

/** Every warranty that matches: with `q`, those of customers whose name, area, address or phone contains it. */
export function searchWarranties(params: { q: string; status: ServerStatus; offset: number; signal?: AbortSignal }): Promise<WarrantyHit[]> {
  return unwrap(
    client.GET('/warranties', {
      params: { query: { q: params.q || undefined, status: params.status, limit: WARRANTIES_PAGE_SIZE, offset: params.offset } },
      signal: params.signal,
    }),
  )
}
