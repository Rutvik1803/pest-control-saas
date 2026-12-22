import { FileText } from 'lucide-react'

import { Button } from '@/components/ui/button'

import { reportHref, type Job } from './api'

/** The printable report for the customer. The server makes the page; it opens in a new tab, ready to print or save as a PDF. */
export function ServiceReportCard({ job }: { job: Job }) {
  return (
    <section aria-labelledby="report" className="rounded-xl border p-4">
      <h2 id="report" className="mb-2 text-lg font-semibold">
        Service report for the customer
      </h2>
      <p className="mb-2 text-base">
        A page for the customer to keep: what was treated, the area, and when the warranty ends. It never shows prices, the technician&apos;s name or their pay.
      </p>
      <p className="mb-3 text-base font-medium">
        {job.completion_notes ? "The technician's note is shown on it exactly as written, so read it first." : 'The technician left no note, so the report has none.'}
      </p>
      <Button asChild size="lg" className="w-full sm:w-auto">
        <a href={reportHref(job.id)} target="_blank" rel="noopener noreferrer">
          <FileText aria-hidden />
          Open the service report
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      </Button>
      <p className="mt-3 text-base text-muted-foreground">To print it or save it as a PDF, use your browser&apos;s Print or Share option on that page.</p>
    </section>
  )
}
