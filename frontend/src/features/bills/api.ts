import { BASE_URL, client, unwrap } from '@/api/client'
import type { components } from '@/api/schema'

export type Bill = components['schemas']['InvoiceOut']
export type BillSummary = components['schemas']['InvoiceSummary']
export type PaymentMethod = components['schemas']['PayIn']['payment_method']

/** The server returns bills 50 at a time, newest first. */
export const BILLS_PAGE_SIZE = 50

/** Bills for the Money page: the unpaid ones, the paid ones, optionally narrowed to a bill number or customer name. */
export function listBills(params: { status: 'unpaid' | 'paid'; q: string; offset: number; signal?: AbortSignal }): Promise<BillSummary[]> {
  return unwrap(
    client.GET('/invoices', {
      params: { query: { status: params.status, ...(params.q ? { q: params.q } : {}), limit: BILLS_PAGE_SIZE, offset: params.offset } },
      signal: params.signal,
    }),
  )
}

/** A job's own bill (a job has at most one), or null if it has none yet. */
export async function findJobBill(jobId: number, signal?: AbortSignal): Promise<BillSummary | null> {
  const found = await unwrap(client.GET('/invoices', { params: { query: { job_id: jobId, limit: 1 } }, signal }))
  return found[0] ?? null
}

/** Makes the bill for a finished job. It takes the next bill number, and a job can only have one. */
export function createBill(jobId: number): Promise<Bill> {
  return unwrap(client.POST('/jobs/{job_id}/invoice', { params: { path: { job_id: jobId } } }))
}

export function getBill(id: number, signal?: AbortSignal): Promise<Bill> {
  return unwrap(client.GET('/invoices/{invoice_id}', { params: { path: { invoice_id: id } }, signal }))
}

/** Records that the customer paid. Only an unpaid bill can be paid, and only once (the second press is refused). */
export function recordPayment(id: number, method: PaymentMethod): Promise<Bill> {
  return unwrap(client.POST('/invoices/{invoice_id}/pay', { params: { path: { invoice_id: id } }, body: { payment_method: method } }))
}

/** Puts a paid bill back to unpaid. The owner only; the server records it in the audit log. */
export function undoPayment(id: number): Promise<Bill> {
  return unwrap(client.POST('/invoices/{invoice_id}/undo-payment', { params: { path: { invoice_id: id } } }))
}

/** Where the printable bill is (a page for the customer; it opens in a new tab and needs the sign-in cookie). */
export function printableBillHref(id: number): string {
  return `${BASE_URL}/invoices/${Math.trunc(id)}/bill`
}

export function summaryOf(bill: Bill): BillSummary {
  return {
    id: bill.id, invoice_number: bill.invoice_number, status: bill.status, amount: bill.amount, issued_at: bill.issued_at,
    paid_at: bill.paid_at, payment_method: bill.payment_method, job_id: bill.job_id, customer_name: bill.customer.name,
  }
}
