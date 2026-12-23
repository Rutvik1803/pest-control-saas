import { client, unwrap } from '@/api/client'
import type { components } from '@/api/schema'
import { parseId } from '@/lib/ids'

export type Customer = components['schemas']['CustomerOut']
export type NewCustomer = components['schemas']['CustomerIn']

/** The server returns customers 50 at a time. */
export const PAGE_SIZE = 50

/** Customers A to Z; with `q`, those whose name or area contains it, or whose phone contains the digits. */
export function listCustomers(params: { q: string; offset: number; limit?: number; signal?: AbortSignal }): Promise<Customer[]> {
  return unwrap(
    client.GET('/customers', {
      params: { query: { q: params.q || undefined, offset: params.offset, limit: params.limit ?? PAGE_SIZE } },
      signal: params.signal,
    }),
  )
}

export function createCustomer(values: NewCustomer): Promise<Customer> {
  return unwrap(client.POST('/customers', { body: values }))
}

export type CustomerPatch = components['schemas']['CustomerUpdate']
export type Warranty = components['schemas']['WarrantyOut']
export type JobSummary = components['schemas']['JobSummary']
export type CustomerExport = components['schemas']['ExportOut']
export type Erasure = components['schemas']['ErasureOut']

/** A customer id from the address bar: a plain positive whole number, or null. Anything else never reaches the server. */
export const parseCustomerId = parseId

export function getCustomer(id: number, signal?: AbortSignal): Promise<Customer> {
  return unwrap(client.GET('/customers/{customer_id}', { params: { path: { customer_id: id } }, signal }))
}

/** Send only the fields that changed. `null` clears address, area or notes. */
export function updateCustomer(id: number, patch: CustomerPatch): Promise<Customer> {
  return unwrap(client.PATCH('/customers/{customer_id}', { params: { path: { customer_id: id } }, body: patch }))
}

/** Every warranty this customer has, running or ended. */
export function listWarranties(customerId: number, signal?: AbortSignal): Promise<Warranty[]> {
  return unwrap(client.GET('/warranties', { params: { query: { customer_id: customerId, limit: 100 } }, signal }))
}

/** This customer's jobs (quotes, scheduled, done, cancelled). */
export function listCustomerJobs(customerId: number, signal?: AbortSignal): Promise<JobSummary[]> {
  return unwrap(client.GET('/jobs', { params: { query: { customer_id: customerId, limit: 100 } }, signal }))
}

/** Everything held about one customer (owner only), to give them a copy of their data. It holds personal details: use it, do not keep it. */
export function exportCustomer(id: number): Promise<CustomerExport> {
  return unwrap(client.GET('/customers/{customer_id}/export', { params: { path: { customer_id: id } } }))
}

/** Replaces their personal details and deletes their photos, for good (owner only). Jobs and bills stay. The words ERASE must be sent. */
export function eraseCustomer(id: number): Promise<Erasure> {
  return unwrap(client.POST('/customers/{customer_id}/erase', { params: { path: { customer_id: id } }, body: { confirm: 'ERASE' } }))
}
