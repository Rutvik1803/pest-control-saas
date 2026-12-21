import { ChevronRight } from 'lucide-react'
import { Link } from 'react-router'

import { Badge } from '@/components/Badge'
import { Button } from '@/components/ui/button'

import type { MyJob } from './api'
import { VisitFacts } from './VisitFacts'

/** One visit in the day's list: everything needed at the door, and a way into the visit to finish it or add photos. */
export function VisitCard({ job }: { job: MyJob }) {
  const done = job.status === 'completed'
  return (
    <li className="rounded-xl border p-4">
      <article aria-labelledby={`visit-${job.id}`} className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-3">
          <h2 id={`visit-${job.id}`} className="min-w-0 text-xl font-semibold break-words">
            {job.customer.name}
          </h2>
          <Badge tone={done ? 'success' : 'info'}>{done ? 'Done' : 'To do'}</Badge>
        </div>
        <VisitFacts job={job} />
        <Button asChild size="lg" variant={done ? 'outline' : 'default'} className="w-full">
          <Link to={`/today/${job.id}`} aria-label={`${done ? 'Open this visit' : 'Finish this visit'}: ${job.customer.name}`}>
            {done ? 'Open this visit' : 'Finish this visit'}
            <ChevronRight aria-hidden />
          </Link>
        </Button>
      </article>
    </li>
  )
}
