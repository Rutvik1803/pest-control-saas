import { client, unwrap } from '@/api/client'
import type { components } from '@/api/schema'

export type QuoteRequest = components['schemas']['QuoteIn']
export type QuoteResult = components['schemas']['QuoteOut']
/** The price, worked out by the server (the only place prices are calculated). Nothing is saved. */
export function calculateQuote(body: QuoteRequest, signal?: AbortSignal): Promise<QuoteResult> {
  return unwrap(client.POST('/quotes/calculate', { body, signal }))
}
