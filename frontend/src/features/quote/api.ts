import { client, unwrap } from '@/api/client'
import type { components } from '@/api/schema'

export type QuoteRequest = components['schemas']['QuoteIn']
export type QuoteResult = components['schemas']['QuoteOut']
export type Technician = Pick<components['schemas']['TeamMemberOut'], 'id' | 'name' | 'job_cut'>

/** The price, worked out by the server (the only place prices are calculated). Nothing is saved. */
export function calculateQuote(body: QuoteRequest, signal?: AbortSignal): Promise<QuoteResult> {
  return unwrap(client.POST('/quotes/calculate', { body, signal }))
}

/** Active technicians, for the owner to see what a job would pay. (The team list is owner-only on the server.) */
export async function listTechnicians(signal?: AbortSignal): Promise<Technician[]> {
  const team = await unwrap(client.GET('/users', { signal }))
  return team.filter((member) => member.role === 'technician' && member.is_active).map(({ id, name, job_cut }) => ({ id, name, job_cut }))
}
