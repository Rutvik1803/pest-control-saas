import { Phone } from 'lucide-react'
import { Link } from 'react-router'

import { Badge } from '@/components/Badge'
import { showArea } from '@/features/quote/quoteInput'
import { formatShortDate, warrantyTimeLeft } from '@/lib/format'
import { telHref } from '@/lib/phone'

import type { WarrantyHit } from './api'

const BADGE = { active: ['success', 'Running'], expiring: ['warning', 'Ending soon'], expired: ['quiet', 'Ended'] } as const

/** One warranty: whose house, what was treated, and how long it still lasts. */
export function WarrantyCard({ warranty }: { warranty: WarrantyHit }) {
  const [tone, label] = BADGE[warranty.status]
  const { customer } = warranty
  const href = telHref(customer.phone)
  const place = [customer.area, customer.address].filter(Boolean).join(' · ')
  return (
    <li className="flex min-w-0 flex-col gap-1 rounded-xl border p-4">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 text-lg font-semibold break-words">
          <Link to={`/customers/${customer.id}`} className="underline-offset-4 hover:underline">
            {customer.name}
          </Link>
        </p>
        <Badge tone={tone}>{label}</Badge>
      </div>
      {href ? (
        <a href={href} aria-label={`Call ${customer.name} on ${customer.phone}`} className="inline-flex min-h-11 items-center gap-2 self-start text-base font-medium text-primary underline-offset-4 hover:underline">
          <Phone aria-hidden className="size-4" />
          {customer.phone}
        </a>
      ) : customer.phone ? (
        <p className="text-base">{customer.phone}</p>
      ) : null}
      {place ? <p className="line-clamp-2 text-base break-words text-muted-foreground">{place}</p> : null}
      <div className="mt-1 border-t pt-3">
        <p className="text-base font-semibold break-words">{warranty.service_name}</p>
        <p className="text-base">
          Ends {formatShortDate(warranty.warranty_ends_on)} · {warrantyTimeLeft(warranty.days_left)}
        </p>
        <p className="text-base break-words text-muted-foreground">
          {warranty.warranty_months} months warranty
          {warranty.completed_at ? ` · treated on ${formatShortDate(warranty.completed_at)}` : ''} · {showArea(warranty.area_sqft)} sq ft
        </p>
        <Link
          to={`/jobs/${warranty.job_id}`}
          aria-label={`Open the job: ${warranty.service_name} for ${customer.name}`}
          className="mt-1 inline-flex min-h-11 items-center self-start text-base font-medium text-primary underline underline-offset-4"
        >
          Open the job
        </Link>
      </div>
    </li>
  )
}
