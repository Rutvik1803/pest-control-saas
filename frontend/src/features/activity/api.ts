import { client, unwrap } from '@/api/client'
import type { components } from '@/api/schema'

export type AuditEntry = components['schemas']['AuditOut']

/** The server returns the log 50 entries at a time, newest first. */
export const AUDIT_PAGE_SIZE = 50

export type AuditFilters = { action: string; userId: number | null; dateFrom: string; dateTo: string }

/** Who did what, newest first. Owner only. An empty filter means "no filter". */
export function listAudit(params: AuditFilters & { offset: number; signal?: AbortSignal }): Promise<AuditEntry[]> {
  return unwrap(
    client.GET('/audit', {
      params: {
        query: {
          action: params.action || undefined,
          user_id: params.userId ?? undefined,
          date_from: params.dateFrom || undefined,
          date_to: params.dateTo || undefined,
          limit: AUDIT_PAGE_SIZE,
          offset: params.offset,
        },
      },
      signal: params.signal,
    }),
  )
}
