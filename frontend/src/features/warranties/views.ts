import type { ServerStatus } from './api'

/** The ways of looking at warranties. Each is one of the server's own filters. */
export const WARRANTY_VIEWS = ['all', 'running', 'ending', 'ended'] as const
export type WarrantyView = (typeof WARRANTY_VIEWS)[number]
export const DEFAULT_VIEW: WarrantyView = 'all'

export const VIEW_LABELS: Record<WarrantyView, string> = { all: 'All', running: 'Running', ending: 'Ending soon', ended: 'Ended' }

export const VIEW_HELP: Record<WarrantyView, string> = {
  all: 'Every warranty, the ones that end last first.',
  running: 'Warranties that have not ended yet, the ones that end last first.',
  ending: 'Warranties that end within the next 30 days, soonest first.',
  ended: 'Warranties that have already ended, the most recent first.',
}

/** What the server is asked for, for each view. */
export const VIEW_STATUS: Record<WarrantyView, ServerStatus> = { all: 'all', running: 'covered', ending: 'expiring', ended: 'expired' }

export const VIEW_EMPTY: Record<WarrantyView, string> = {
  all: 'No warranties yet. A warranty starts when a job is finished.',
  running: 'No running warranties.',
  ending: 'No warranty ends in the next 30 days.',
  ended: 'No warranty has ended yet.',
}

export const MAX_SEARCH = 100

/** Reads ?view= from the address safely: anything unexpected falls back to the default instead of failing. */
export function readView(params: URLSearchParams): WarrantyView {
  const raw = params.get('view') ?? ''
  return (WARRANTY_VIEWS as readonly string[]).includes(raw) ? (raw as WarrantyView) : DEFAULT_VIEW
}

/** Reads ?q= from the address: at most what the server accepts, and never anything that is not text. */
export function readSearch(params: URLSearchParams): string {
  return (params.get('q') ?? '').slice(0, MAX_SEARCH)
}

/** Writes the view and the search back to the address, leaving out whatever is the default. */
export function writeParams(view: WarrantyView, q: string): URLSearchParams {
  const params = new URLSearchParams()
  if (view !== DEFAULT_VIEW) params.set('view', view)
  if (q) params.set('q', q)
  return params
}
