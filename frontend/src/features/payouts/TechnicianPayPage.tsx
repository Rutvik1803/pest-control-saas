import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'

import { ApiError } from '@/api/client'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { canonicalAmount, toHundredths } from '@/lib/decimal'
import { count, formatMomentDate, formatRupees } from '@/lib/format'
import { parseId } from '@/lib/ids'
import { useOneAtATime } from '@/lib/useOneAtATime'
import { usePageTitle } from '@/lib/usePageTitle'

import { correctPay, JOBS_AT_ONCE, listOwed, listUnpaidJobs, payTechnician, type PayoutJob } from './api'
import { isPay, sumAmounts } from './amounts'

function sentence(error: unknown): string | null {
  if (!(error instanceof ApiError)) return 'Something went wrong. Please try again.'
  return error.status === 401 ? null : error.message // 401: the session ended, and the app is taking the person to sign in
}
const noPay = (job: PayoutJob) => toHundredths(job.technician_cut) === 0n

/** One finished job: tick it to include it in this payment; "Change pay" corrects the amount (for example one that was never set). */
function JobRow({ job, checked, onToggle, onChanged }: { job: PayoutJob; checked: boolean; onToggle: () => void; onChanged: () => void }) {
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState('')
  const lock = useOneAtATime()
  const typed = text.trim()
  const problem = typed !== '' && !isPay(typed) ? 'Use a number up to ₹10,00,000, with at most 2 decimals.' : null
  const save = useMutation({
    mutationFn: () => correctPay(job.job_id, canonicalAmount(typed) as string),
    onSuccess: () => {
      setEditing(false)
      onChanged()
      void queryClient.invalidateQueries({ queryKey: ['payouts'] })
      void queryClient.invalidateQueries({ queryKey: ['overview'] })
    },
    onSettled: lock.finish,
  })
  const serverProblem = save.isError ? sentence(save.error) : null

  return (
    <li className="rounded-xl border p-3">
      <label className="flex min-h-11 cursor-pointer items-start gap-3">
        <input type="checkbox" checked={checked} onChange={onToggle} className="mt-1 size-6 shrink-0 accent-primary" />
        <span className="min-w-0">
          <span className="block text-base font-semibold break-words">{job.customer_name}</span>
          <span className="block text-base text-muted-foreground">Finished {formatMomentDate(job.completed_at)}</span>
        </span>
        <span className={`ml-auto shrink-0 text-base font-medium tabular-nums ${noPay(job) ? 'text-warning' : ''}`}>{formatRupees(job.technician_cut)}</span>
      </label>
      {noPay(job) ? <p className="text-base font-medium text-warning">No pay set for this job.</p> : null}
      {editing ? (
        <form
          noValidate
          className="mt-2 flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            if (typed === '' || problem || !lock.start()) return
            save.mutate()
          }}
        >
          <Label htmlFor={`pay-${job.job_id}`}>New pay for {job.customer_name}</Label>
          <Input id={`pay-${job.job_id}`} inputMode="decimal" autoComplete="off" value={text} onChange={(event) => setText(event.target.value)} aria-invalid={problem ? true : undefined} aria-describedby={problem ? `pay-${job.job_id}-error` : undefined} />
          {problem ? (
            <p id={`pay-${job.job_id}-error`} className="text-base text-destructive">
              {problem}
            </p>
          ) : null}
          {serverProblem ? (
            <p role="alert" className="text-base font-medium text-destructive">
              {serverProblem}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={save.isPending || typed === '' || problem !== null}>
              {save.isPending ? 'Saving…' : 'Save'}
            </Button>
            <Button type="button" variant="ghost" disabled={save.isPending} onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <Button variant="ghost" className="mt-1" onClick={() => { save.reset(); setText(''); setEditing(true) }} aria-label={`Change pay: ${job.customer_name}`}>
          Change pay
        </Button>
      )}
    </li>
  )
}

function NotFound() {
  return (
    <>
      <PageHeader title="Technician not found" />
      <p className="mb-4 text-base">We could not find that technician.</p>
      <Button asChild variant="outline" size="lg">
        <Link to="/money/payouts">Back to technician pay</Link>
      </Button>
    </>
  )
}

/** Paying one technician: choose the finished jobs, see the exact total, and pay (a numbered receipt is made). */
export function TechnicianPayPage() {
  const id = parseId(useParams().id)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const lock = useOneAtATime()
  const owed = useQuery({ queryKey: ['payouts', 'summary'], queryFn: ({ signal }) => listOwed(signal), staleTime: 15_000, enabled: id !== null })
  const jobs = useQuery({ queryKey: ['payouts', 'jobs', id], queryFn: ({ signal }) => listUnpaidJobs(id as number, signal), enabled: id !== null })
  const [left, setLeft] = useState<Set<number>>(new Set()) // jobs the owner un-ticked; everything else is included
  const [asking, setAsking] = useState(false)
  const technician = owed.data?.find((row) => row.technician_id === id)
  usePageTitle(technician ? `Pay ${technician.name}` : 'Pay a technician')

  const list = jobs.data ?? []
  const chosen = list.filter((job) => !left.has(job.job_id))
  const total = sumAmounts(chosen.map((job) => job.technician_cut))
  const withoutPay = chosen.filter(noPay)

  const pay = useMutation({
    mutationFn: () => payTechnician(id as number, chosen.map((job) => job.job_id), total),
    onSuccess: (made) => {
      void queryClient.invalidateQueries({ queryKey: ['payouts'] })
      void queryClient.invalidateQueries({ queryKey: ['overview'] })
      navigate(`/money/payouts/${made.payout_id}`, { state: { paid: true } })
    },
    onError: (error) => {
      // "Some of those jobs are already paid" or "add up to a different amount": the screen was out of date. Show it, and look again.
      if (error instanceof ApiError && error.status === 409) {
        void queryClient.invalidateQueries({ queryKey: ['payouts'] })
        setAsking(false)
      }
    },
    onSettled: lock.finish,
  })
  const problem = pay.isError ? sentence(pay.error) : null

  if (id === null || (owed.isSuccess && !technician) || (jobs.isError && jobs.error instanceof ApiError && jobs.error.status === 404)) return <NotFound />
  if ((owed.isError && !owed.data) || (jobs.isError && !jobs.data)) {
    const failed = owed.isError ? owed : jobs
    return (
      <div role="alert" className="flex flex-col items-start gap-3 rounded-xl border border-destructive/30 bg-destructive-soft p-4">
        <p className="text-base font-medium text-destructive">{failed.error?.message}</p>
        <Button onClick={() => void failed.refetch()}>Try again</Button>
      </div>
    )
  }
  if (!technician || !jobs.data) {
    return (
      <p role="status" className="text-base text-muted-foreground">
        Loading…
      </p>
    )
  }

  return (
    <>
      <Link to="/money/payouts" className="mb-4 inline-flex min-h-11 items-center gap-2 text-base font-medium text-primary underline-offset-4 hover:underline">
        <ArrowLeft aria-hidden className="size-4" />
        Technician pay
      </Link>
      <PageHeader title={technician.name} description={list.length === 0 ? 'Nothing is owed.' : `${count(list.length, 'finished job')} not paid yet`} />

      <div className="flex max-w-2xl flex-col gap-4">
        {problem ? (
          <p role="alert" className="rounded-lg bg-destructive-soft p-3 text-base font-medium text-destructive">
            {problem}
          </p>
        ) : null}

        {list.length === 0 ? (
          <p className="rounded-xl border border-dashed p-6 text-base">Nothing to pay. Finished jobs appear here until they are paid.</p>
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setLeft(new Set())}>
                Tick all
              </Button>
              <Button variant="outline" onClick={() => setLeft(new Set(list.map((job) => job.job_id)))}>
                Tick none
              </Button>
            </div>
            {list.length >= JOBS_AT_ONCE ? <p className="text-base text-muted-foreground">Showing the oldest {JOBS_AT_ONCE} jobs. Pay these first and the rest will appear.</p> : null}
            <ul className="flex flex-col gap-3">
              {list.map((job) => (
                <JobRow
                  key={job.job_id}
                  job={job}
                  checked={!left.has(job.job_id)}
                  onToggle={() => setLeft((was) => { const next = new Set(was); if (next.has(job.job_id)) next.delete(job.job_id); else next.add(job.job_id); return next })}
                  onChanged={() => setAsking(false)}
                />
              ))}
            </ul>

            <section aria-labelledby="pay" className="rounded-xl border p-4">
              <h2 id="pay" className="mb-2 text-lg font-semibold">
                Pay {technician.name}
              </h2>
              <p role="status" className="mb-3 text-base">
                {chosen.length === 0 ? 'No jobs ticked.' : (<><span className="font-semibold tabular-nums">{formatRupees(total)}</span> for {count(chosen.length, 'job')}</>)}
              </p>
              {withoutPay.length > 0 ? (
                <p className="mb-3 text-base font-medium text-warning">
                  {count(withoutPay.length, 'ticked job')} {withoutPay.length === 1 ? 'has' : 'have'} no pay set (₹0.00). Change the pay first, or untick {withoutPay.length === 1 ? 'it' : 'them'}.
                </p>
              ) : null}
              {asking && chosen.length > 0 ? (
                <div role="group" aria-label="Confirm the payment" className="flex flex-col gap-3 rounded-lg border border-primary/40 bg-background p-4">
                  <p className="text-base font-medium">
                    Pay {technician.name} {formatRupees(total)} for {count(chosen.length, 'job')}? This makes a numbered receipt. If it was a mistake, you can void the receipt.
                  </p>
                  <div className="flex flex-wrap gap-3">
                    <Button size="lg" disabled={pay.isPending} onClick={() => lock.start() && pay.mutate()}>
                      {pay.isPending ? 'Saving…' : 'Yes, pay'}
                    </Button>
                    <Button size="lg" variant="outline" disabled={pay.isPending} onClick={() => setAsking(false)}>
                      Not yet
                    </Button>
                  </div>
                </div>
              ) : (
                <Button size="lg" className="w-full sm:w-auto" disabled={chosen.length === 0} onClick={() => { pay.reset(); setAsking(true) }}>
                  {chosen.length === 0 ? 'Pay' : `Pay ${formatRupees(total)}`}
                </Button>
              )}
            </section>
          </>
        )}
      </div>
    </>
  )
}
