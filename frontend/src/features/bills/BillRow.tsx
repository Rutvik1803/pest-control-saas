import { Link } from 'react-router'

import { Badge } from '@/components/Badge'
import { formatMomentDate, formatRupees } from '@/lib/format'

import type { BillSummary } from './api'
import { paidWords } from './payment'

/** One bill in a list. The whole card opens the bill. */
export function BillRow({ bill }: { bill: BillSummary }) {
  const paid = bill.status === 'paid'
  return (
    <li className="relative rounded-xl border p-4 transition-colors hover:bg-accent/50">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 text-lg font-semibold break-words">
          {/* The whole card is the tap area for this link. */}
          <Link to={`/money/bills/${bill.id}`} className="after:absolute after:inset-0 after:rounded-xl">
            {bill.invoice_number}
          </Link>
        </p>
        <Badge tone={paid ? 'success' : 'warning'}>{paid ? 'Paid' : 'Not paid yet'}</Badge>
      </div>
      <p className="text-base break-words">{bill.customer_name}</p>
      <p className="text-base">
        <span className="font-medium tabular-nums">{formatRupees(bill.amount)}</span>
        {` · Made ${formatMomentDate(bill.issued_at)}`}
        {paid ? ` · Paid ${paidWords(bill.payment_method)}${bill.paid_at ? ` on ${formatMomentDate(bill.paid_at)}` : ''}` : ''}
      </p>
    </li>
  )
}
