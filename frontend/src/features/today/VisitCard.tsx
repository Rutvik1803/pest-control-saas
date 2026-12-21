import { MapPin, Phone } from 'lucide-react'

import { Badge } from '@/components/Badge'
import { Button } from '@/components/ui/button'
import { showArea } from '@/features/quote/quoteInput'
import { telHref } from '@/lib/phone'

import type { MyJob } from './api'

/** One visit, with everything needed to do it at the door: who, where, the number to call, what to do and the office's notes. */
export function VisitCard({ job }: { job: MyJob }) {
  const done = job.status === 'completed'
  const call = telHref(job.customer.phone)
  const place = [job.customer.address, job.customer.area].filter((part): part is string => Boolean(part))
  return (
    <li className="rounded-xl border p-4">
      <article aria-labelledby={`visit-${job.id}`} className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-3">
          <h2 id={`visit-${job.id}`} className="min-w-0 text-xl font-semibold break-words">
            {job.customer.name}
          </h2>
          <Badge tone={done ? 'success' : 'info'}>{done ? 'Done' : 'To do'}</Badge>
        </div>

        {place.length > 0 ? (
          <p className="flex gap-2 text-base break-words">
            <MapPin aria-hidden className="mt-1 size-4 shrink-0" />
            <span className="min-w-0">
              <span className="sr-only">Address: </span>
              {place.join(', ')}
            </span>
          </p>
        ) : null}

        {call ? (
          <Button asChild variant="outline" size="lg" className="w-full sm:w-auto sm:self-start">
            <a href={call} aria-label={`Call ${job.customer.name} on ${job.customer.phone}`}>
              <Phone aria-hidden />
              {job.customer.phone}
            </a>
          </Button>
        ) : null}

        {job.items.length > 0 ? (
          <div>
            <h3 className="mb-1 text-base font-semibold">The work</h3>
            <ul className="flex flex-col gap-1">
              {job.items.map((item, index) => (
                <li key={index} className="text-base break-words">
                  {item.service_name} · {showArea(item.area_sqft)} sq ft
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {job.notes ? (
          <div className="rounded-lg bg-muted p-3">
            <h3 className="mb-1 text-base font-semibold">Notes from the office</h3>
            <p className="text-base break-words whitespace-pre-wrap">{job.notes}</p>
          </div>
        ) : null}

        {done && job.completion_notes ? (
          <div className="rounded-lg bg-success-soft p-3">
            <h3 className="mb-1 text-base font-semibold">Your note</h3>
            <p className="text-base break-words whitespace-pre-wrap">{job.completion_notes}</p>
          </div>
        ) : null}
      </article>
    </li>
  )
}
