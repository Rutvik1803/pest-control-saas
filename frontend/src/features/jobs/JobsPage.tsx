import { Plus } from 'lucide-react'
import { Link } from 'react-router'

import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { usePageTitle } from '@/lib/usePageTitle'

/** For now: start a new job. The list of jobs, with filters, comes in the next step. */
export function JobsPage() {
  usePageTitle('Jobs')
  return (
    <>
      <PageHeader
        title="Jobs"
        action={
          <Button asChild size="lg">
            <Link to="/jobs/new">
              <Plus aria-hidden />
              New job
            </Link>
          </Button>
        }
      />
      <p className="max-w-xl rounded-xl border border-dashed p-6 text-base text-muted-foreground">
        The list of jobs, with today, tomorrow and overdue, arrives in the next step. For now you can make a job here, and see a customer&apos;s jobs on their page.
      </p>
    </>
  )
}
