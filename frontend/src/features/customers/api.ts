import { client, unwrap } from '@/api/client'
import type { components } from '@/api/schema'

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

/** A customer id from the address bar: a plain positive whole number, or null. Anything else never reaches the server. */
export function parseCustomerId(raw: string | undefined): number | null {
  return raw !== undefined && /^[1-9][0-9]{0,15}$/.test(raw) ? Number(raw) : null
}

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
