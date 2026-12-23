import { formatRupees } from '@/lib/format'

import type { QuoteResult } from './api'
import { showArea } from './quoteInput'

/** The server's price: each line, the total, and (owner only, when asked for) the technician's pay and what is kept. */
export function PriceCard({ quote, showPay, stale }: { quote: QuoteResult; showPay: boolean; stale: boolean }) {
  return (
    <section aria-labelledby="quote-heading" aria-busy={stale} className="rounded-xl border p-4">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 id="quote-heading" className="text-lg font-semibold">
          Price
        </h2>
        {/* Out of date while the next price is worked out. Said in words, not by fading the text (faded text is hard to read). */}
        {stale ? <span className="text-base text-muted-foreground">Updating…</span> : null}
      </div>
      <ul className="mb-4 flex flex-col gap-3">
        {quote.lines.map((line, index) => (
          <li key={`${line.service_id}-${index}`} className="flex items-start justify-between gap-3">
            <span className="min-w-0">
              <span className="block text-base font-medium break-words">{line.service_name}</span>
              <span className="block text-base text-muted-foreground">
                {showArea(line.area_sqft)} sq ft × {formatRupees(line.rate_per_sqft)} · {line.warranty_months === 0 ? 'no warranty' : `${line.warranty_months} months warranty`}
              </span>
            </span>
            <span className="shrink-0 text-base font-medium">{formatRupees(line.amount)}</span>
          </li>
        ))}
      </ul>
      <p className="flex flex-wrap items-baseline justify-between gap-x-3 border-t pt-3">
        <span className="text-lg font-semibold">Total to tell the customer</span>
        <span className="text-3xl font-semibold tabular-nums">{formatRupees(quote.total)}</span>
      </p>
      {showPay && typeof quote.technician_cut === 'string' && typeof quote.owner_keeps === 'string' ? (
        <dl className="mt-3 flex flex-col gap-1 border-t pt-3 text-base">
          <div className="flex justify-between gap-3">
            <dt>Technician pay</dt>
            <dd className="font-medium tabular-nums">{formatRupees(quote.technician_cut)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt>You keep</dt>
            <dd className="font-medium tabular-nums">{formatRupees(quote.owner_keeps)}</dd>
          </div>
        </dl>
      ) : null}
    </section>
  )
}
