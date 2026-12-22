/** The ways of looking at the Money page. */
export const MONEY_VIEWS = ['collect', 'bill', 'paid'] as const
export type MoneyView = (typeof MONEY_VIEWS)[number]

export const DEFAULT_VIEW: MoneyView = 'collect'

export const MONEY_LABELS: Record<MoneyView, string> = {
  collect: 'To collect',
  bill: 'To bill',
  paid: 'Paid',
}

/** What each view means, in a sentence, for people (and screen readers). */
export const MONEY_HELP: Record<MoneyView, string> = {
  collect: 'Bills the customer has not paid yet.',
  bill: 'Finished jobs that have no bill yet. Make the bill so the customer can pay.',
  paid: 'Bills that have been paid, newest first.',
}

export const MONEY_EMPTY: Record<MoneyView, string> = {
  collect: 'No unpaid bills. Everything is collected.',
  bill: 'Every finished job has a bill.',
  paid: 'No paid bills yet.',
}

/** Reads ?view= from the address safely: anything unexpected falls back to the default instead of failing. */
export function readView(params: URLSearchParams): MoneyView {
  const raw = params.get('view') ?? ''
  return (MONEY_VIEWS as readonly string[]).includes(raw) ? (raw as MoneyView) : DEFAULT_VIEW
}

/** Writes the view back to the address, leaving it out when it is the default. */
export function writeView(view: MoneyView): URLSearchParams {
  const params = new URLSearchParams()
  if (view !== DEFAULT_VIEW) params.set('view', view)
  return params
}
