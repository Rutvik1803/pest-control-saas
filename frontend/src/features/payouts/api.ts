import { BASE_URL, client, unwrap } from '@/api/client'
import type { components } from '@/api/schema'

export type TechnicianSummary = components['schemas']['TechnicianSummary']
export type PayoutJob = components['schemas']['PayoutJob']
export type PayoutResult = components['schemas']['PayoutResult']
export type PayoutRow = components['schemas']['PayoutSummaryRow']
export type PayoutDetail = components['schemas']['PayoutDetail']

/** The server returns receipts 50 at a time, newest first. */
export const HISTORY_PAGE_SIZE = 50
/** The server pays at most 200 jobs at once, and lists at most 200: the oldest come first. */
export const JOBS_AT_ONCE = 200

/** What is owed to each technician, and what has been paid. Owner only. */
export function listOwed(signal?: AbortSignal): Promise<TechnicianSummary[]> {
  return unwrap(client.GET('/payouts/summary', { signal }))
}

/** A technician's finished jobs that have not been paid out, oldest first. */
export function listUnpaidJobs(technicianId: number, signal?: AbortSignal): Promise<PayoutJob[]> {
  return unwrap(client.GET('/payouts/jobs', { params: { query: { technician_id: technicianId, status: 'unpaid', limit: JOBS_AT_ONCE } }, signal }))
}

/**
 * Pays a technician for these jobs and makes a numbered receipt. All or nothing: if any job cannot be paid, nothing changes.
 * `expectedTotal` is what the screen showed; the server refuses if the jobs add up to something else (the screen was out of date).
 */
export function payTechnician(technicianId: number, jobIds: number[], expectedTotal: string): Promise<PayoutResult> {
  return unwrap(client.POST('/payouts/pay', { body: { technician_id: technicianId, job_ids: jobIds, expected_total: expectedTotal } }))
}

export function listReceipts(params: { offset: number; signal?: AbortSignal }): Promise<PayoutRow[]> {
  return unwrap(client.GET('/payouts/history', { params: { query: { limit: HISTORY_PAGE_SIZE, offset: params.offset } }, signal: params.signal }))
}

export function getReceipt(id: number, signal?: AbortSignal): Promise<PayoutDetail> {
  return unwrap(client.GET('/payouts/{payout_id}', { params: { path: { payout_id: id } }, signal }))
}

/** Voids a receipt made by mistake: it stays in the history marked VOID, and its jobs are owed again. */
export function voidReceipt(id: number): Promise<PayoutDetail> {
  return unwrap(client.POST('/payouts/{payout_id}/void', { params: { path: { payout_id: id } } }))
}

/** Corrects the pay on one finished job that has not been paid out yet. */
export function correctPay(jobId: number, amount: string): Promise<PayoutJob> {
  return unwrap(client.PATCH('/payouts/jobs/{job_id}', { params: { path: { job_id: jobId } }, body: { technician_cut: amount } }))
}

/** Where the printable receipt is (a page to hand to the technician; it opens in a new tab and needs the sign-in cookie). */
export function printableReceiptHref(id: number): string {
  return `${BASE_URL}/payouts/${Math.trunc(id)}/receipt`
}
