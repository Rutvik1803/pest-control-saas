import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router'

import { ApiError } from '@/api/client'
import { Badge } from '@/components/Badge'
import { PageHeader } from '@/components/PageHeader'
import { PasswordInput } from '@/components/PasswordInput'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useSignedInUser } from '@/features/auth/sessionContext'
import { canonicalAmount, toHundredths } from '@/lib/decimal'
import { formatMomentDate, formatRupees } from '@/lib/format'
import { parseId } from '@/lib/ids'
import { telHref } from '@/lib/phone'
import { useOneAtATime } from '@/lib/useOneAtATime'
import { usePageTitle } from '@/lib/usePageTitle'

import { deactivateMember, listTeam, reactivateMember, resetMemberPassword, setMemberPay, type TeamMember } from './api'
import { MAX_PAY_HUNDREDTHS, PAY_PROBLEM } from './memberSchema'
import { passwordProblem, suggestPassword } from './password'
import { ROLE_LABEL } from './roles'

/** The words for a failed request; nothing for a 401, because then the session ended and the app is already taking the person to sign in. */
function sentence(error: unknown): string | null {
  if (!(error instanceof ApiError)) return 'Something went wrong. Please try again.'
  return error.status === 401 ? null : error.message
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex max-w-xl flex-col gap-3 rounded-xl border p-4">
      <h2 id={id} className="text-lg font-semibold">
        {title}
      </h2>
      {children}
    </section>
  )
}

function Problem({ message }: { message: string | null }) {
  return message ? (
    <p role="alert" className="rounded-lg bg-destructive-soft p-3 text-base font-medium text-destructive">
      {message}
    </p>
  ) : null
}

/** A question that must be answered twice: what will happen, then yes or not yet. */
function Confirm({ label, question, yes, busy, pending, onYes, onNo }: { label: string; question: string; yes: string; busy: boolean; pending: boolean; onYes: () => void; onNo: () => void }) {
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-3 rounded-lg border border-destructive/40 bg-background p-4">
      <p className="text-base font-medium text-destructive">{question}</p>
      <div className="flex flex-wrap gap-3">
        <Button variant="destructive" size="lg" disabled={busy} onClick={onYes}>
          {pending ? 'Saving…' : yes}
        </Button>
        <Button variant="outline" size="lg" disabled={busy} onClick={onNo}>
          Not yet
        </Button>
      </div>
    </div>
  )
}

function PaySection({ member, onDone }: { member: TeamMember; onDone: (message: string) => void }) {
  const queryClient = useQueryClient()
  const [text, setText] = useState('')
  const lock = useOneAtATime()
  const typed = text.trim()
  const hundredths = toHundredths(typed)
  const invalid = typed !== '' && (hundredths === null || hundredths > MAX_PAY_HUNDREDTHS)
  const amount = typed !== '' && !invalid ? canonicalAmount(typed) : null
  const changed = amount !== null && amount !== member.job_cut
  const save = useMutation({
    mutationFn: () => setMemberPay(member.id, amount as string),
    onSuccess: (updated) => {
      setText('')
      onDone(`Pay for ${updated.name} is now ${formatRupees(updated.job_cut)} per job.`)
      void queryClient.invalidateQueries({ queryKey: ['team'] })
      void queryClient.invalidateQueries({ queryKey: ['quote'] }) // the calculator shows what a technician earns
      void queryClient.invalidateQueries({ queryKey: ['payouts'] })
    },
    onSettled: lock.finish,
  })
  return (
    <Section id="pay-heading" title="Pay per job">
      <p className="text-base">
        Now: <span className="font-medium tabular-nums">{formatRupees(member.job_cut)}</span> for each job.
        {Number(member.job_cut) === 0 ? <span className="font-medium text-warning"> No pay is set.</span> : null}
      </p>
      <form
        noValidate
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault()
          if (changed && lock.start()) save.mutate()
        }}
      >
        <div className="flex flex-col gap-2">
          <Label htmlFor="new-pay">New pay per job (₹)</Label>
          <Input id="new-pay" inputMode="decimal" autoComplete="off" value={text} onChange={(event) => { save.reset(); setText(event.target.value) }} aria-invalid={invalid ? true : undefined} aria-describedby={invalid ? 'new-pay-error' : 'new-pay-hint'} />
          <p id="new-pay-hint" className="text-base text-muted-foreground">
            In rupees, for example 600. It applies to jobs given to {member.name} from now on. Jobs already made keep the pay they were given.
          </p>
          {invalid ? (
            <p id="new-pay-error" className="text-base text-destructive">
              {PAY_PROBLEM}
            </p>
          ) : null}
        </div>
        {changed ? (
          <p role="note" className="rounded-lg bg-info-soft p-3 text-base text-info">
            The pay changes from {formatRupees(member.job_cut)} to {formatRupees(amount)} per job.
          </p>
        ) : null}
        <Problem message={save.isError ? sentence(save.error) : null} />
        <Button type="submit" size="lg" className="self-start" disabled={!changed || save.isPending}>
          {save.isPending ? 'Saving…' : 'Save pay'}
        </Button>
      </form>
    </Section>
  )
}

function PasswordSection({ member, isMe, onDone }: { member: TeamMember; isMe: boolean; onDone: (message: string) => void }) {
  const lock = useOneAtATime()
  const [password, setPassword] = useState('')
  const [shown, setShown] = useState(false)
  const [asking, setAsking] = useState(false)
  const [local, setLocal] = useState<string | null>(null)
  const reset = useMutation({
    mutationFn: () => resetMemberPassword(member.id, password),
    onSuccess: () => {
      setPassword('') // nothing left on screen or in memory
      setShown(false)
      setAsking(false)
      onDone(`New password set for ${member.name}. They are signed out everywhere, and any lock from wrong passwords is cleared. Tell it to them privately. The app does not keep it and cannot show it again.`)
    },
    onError: () => setAsking(false),
    onSettled: lock.finish,
  })

  if (member.role === 'owner') {
    return (
      <Section id="password-heading" title="Password">
        <p className="text-base">{isMe ? 'You change your own password in Account.' : 'An owner changes their own password.'}</p>
        {isMe ? (
          <Button asChild variant="outline" size="lg" className="self-start">
            <Link to="/account/password">Change my password</Link>
          </Button>
        ) : null}
      </Section>
    )
  }
  const serverProblem = reset.isError ? sentence(reset.error) : null
  return (
    <Section id="password-heading" title="Password">
      <p className="text-base text-muted-foreground">
        If {member.name} forgot it, set a new one. They are signed out of every phone at once, and a lock from too many wrong passwords is cleared. Tell the new password to them privately.
      </p>
      <div className="flex flex-col gap-2">
        <Label htmlFor="reset-password">New password for {member.name}</Label>
        <PasswordInput
          id="reset-password"
          fieldName={`new password for ${member.name}`}
          autoComplete="new-password"
          shown={shown}
          onShownChange={setShown}
          value={password}
          onChange={(event) => { reset.reset(); setLocal(null); setAsking(false); setPassword(event.target.value) }}
          aria-invalid={local || serverProblem ? true : undefined}
          aria-describedby={local || serverProblem ? 'reset-hint reset-error' : 'reset-hint'}
        />
        <p id="reset-hint" className="text-base text-muted-foreground">
          The app does not keep it and cannot show it again.
        </p>
        {local || serverProblem ? (
          <p id="reset-error" role="alert" className="text-base text-destructive">
            {local ?? serverProblem}
          </p>
        ) : null}
        <Button type="button" variant="outline" size="lg" className="self-start" onClick={() => { reset.reset(); setLocal(null); setAsking(false); setPassword(suggestPassword()); setShown(true) }}>
          Suggest a password
        </Button>
      </div>
      {asking ? (
        <Confirm
          label={`Confirm the new password for ${member.name}`}
          question={`Set this password for ${member.name}? They are signed out of every phone at once and must use the new one.`}
          yes="Yes, set the password"
          busy={reset.isPending}
          pending={reset.isPending}
          onYes={() => lock.start() && reset.mutate()}
          onNo={() => setAsking(false)}
        />
      ) : (
        <Button
          size="lg"
          className="self-start"
          disabled={password === ''}
          onClick={() => {
            const problem = passwordProblem(password, member.phone)
            setLocal(problem)
            if (!problem) setAsking(true)
          }}
        >
          Set the password
        </Button>
      )}
    </Section>
  )
}

function AccessSection({ member, isMe, onDone }: { member: TeamMember; isMe: boolean; onDone: (message: string) => void }) {
  const queryClient = useQueryClient()
  const lock = useOneAtATime()
  const [asking, setAsking] = useState(false)
  const after = (updated: TeamMember, message: string) => {
    setAsking(false)
    onDone(message)
    void queryClient.setQueryData<TeamMember[]>(['team'], (old) => old?.map((m) => (m.id === updated.id ? updated : m)))
    void queryClient.invalidateQueries({ queryKey: ['team'] })
    void queryClient.invalidateQueries({ queryKey: ['technicians'] }) // the choosers of "who does this job" follow at once
    void queryClient.invalidateQueries({ queryKey: ['payouts'] })
  }
  const off = useMutation({
    mutationFn: () => deactivateMember(member.id),
    onSuccess: (updated) => after(updated, `${updated.name}'s access is switched off. They are signed out of every phone. Their jobs and records stay.`),
    onError: () => setAsking(false),
    onSettled: lock.finish,
  })
  const on = useMutation({
    mutationFn: () => reactivateMember(member.id),
    onSuccess: (updated) => after(updated, `${updated.name} can sign in again.`),
    onSettled: lock.finish,
  })
  const problem = off.isError ? sentence(off.error) : on.isError ? sentence(on.error) : null
  const busy = off.isPending || on.isPending

  return (
    <Section id="access-heading" title="Access">
      <p className="text-base">{member.is_active ? `${member.name} can sign in.` : `${member.name} cannot sign in.`}</p>
      <Problem message={problem} />
      {member.role === 'owner' || isMe ? (
        <p className="text-base text-muted-foreground">{isMe ? 'You cannot switch off your own access.' : "An owner's access cannot be switched off here."}</p>
      ) : member.is_active ? (
        asking ? (
          <Confirm
            label={`Confirm switching off ${member.name}`}
            question={`Switch off ${member.name}'s access? They are signed out of every phone at once and cannot sign in until you switch it back on. Their jobs, photos and records stay.`}
            yes="Yes, switch it off"
            busy={busy}
            pending={off.isPending}
            onYes={() => lock.start() && off.mutate()}
            onNo={() => setAsking(false)}
          />
        ) : (
          <>
            <p className="text-base text-muted-foreground">Use this when someone leaves. Jobs already given to them are not moved: change the technician on those jobs.</p>
            <Button variant="outline" size="lg" className="self-start text-destructive" disabled={busy} onClick={() => { off.reset(); on.reset(); setAsking(true) }}>
              Switch access off
            </Button>
          </>
        )
      ) : (
        <>
          <p className="text-base text-muted-foreground">Switching access on lets them sign in again with their current password. It also clears a lock from too many wrong passwords.</p>
          <Button size="lg" className="self-start" disabled={busy} onClick={() => lock.start() && on.mutate()}>
            {on.isPending ? 'Saving…' : 'Switch access on'}
          </Button>
        </>
      )}
    </Section>
  )
}

/** One person on the team: their pay (technicians), a new password, and whether they can sign in. */
export function MemberPage() {
  const me = useSignedInUser()
  const id = parseId(useParams()['id'])
  const team = useQuery({ queryKey: ['team'], queryFn: ({ signal }) => listTeam(signal), staleTime: 15_000 })
  const member = id === null ? undefined : team.data?.find((m) => m.id === id)
  usePageTitle(member?.name ?? 'Team member')
  const [notice, setNotice] = useState<string | null>(null)

  const back = (
    <Button asChild variant="ghost" size="lg" className="mb-2 -ml-3 self-start">
      <Link to="/more/team">
        <ArrowLeft aria-hidden />
        Team
      </Link>
    </Button>
  )
  if (team.isPending && id !== null) {
    return (
      <>
        {back}
        <p role="status" className="text-base text-muted-foreground">
          Loading…
        </p>
      </>
    )
  }
  if (team.isError && !team.data) {
    return (
      <>
        {back}
        <div role="alert" className="flex flex-col items-start gap-3 rounded-xl border border-destructive/30 bg-destructive-soft p-4">
          <p className="text-base font-medium text-destructive">{team.error?.message}</p>
          <Button onClick={() => void team.refetch()}>Try again</Button>
        </div>
      </>
    )
  }
  if (!member) {
    return (
      <>
        {back}
        <PageHeader title="Person not found" description="They are not on your team, or the address is wrong." />
        <Button asChild size="lg">
          <Link to="/more/team">Back to the team</Link>
        </Button>
      </>
    )
  }

  const href = telHref(member.phone)
  const isMe = member.id === me.id
  return (
    <>
      {back}
      {/* A name can be any text, and it appears inside several sentences below: let any of them break anywhere, not only the heading. */}
      <div className="min-w-0 [overflow-wrap:anywhere]">
        <PageHeader title={member.name} />
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <Badge tone="info">{ROLE_LABEL[member.role]}</Badge>
          {member.is_active ? <Badge tone="success">Can sign in</Badge> : <Badge tone="warning">Access off</Badge>}
          {isMe ? <Badge tone="quiet">You</Badge> : null}
        </div>
        <div className="mb-1 flex flex-wrap items-center gap-x-2 text-base">
          <span>Sign-in phone number:</span>
          {href ? (
            <a href={href} aria-label={`Call ${member.name} on ${member.phone}`} className="inline-flex min-h-11 items-center font-medium text-primary underline underline-offset-4">
              {member.phone}
            </a>
          ) : (
            <span>{member.phone}</span>
          )}
        </div>
        <p className="mb-4 text-base text-muted-foreground">Added {formatMomentDate(member.created_at)}.</p>
        {notice ? (
          <p role="status" className="mb-4 max-w-xl rounded-lg bg-success-soft p-3 text-base font-medium text-success">
            {notice}
          </p>
        ) : null}
        <div className="flex flex-col gap-4">
          {member.role === 'technician' ? <PaySection key={member.job_cut} member={member} onDone={setNotice} /> : null}
          <PasswordSection member={member} isMe={isMe} onDone={setNotice} />
          <AccessSection member={member} isMe={isMe} onDone={setNotice} />
        </div>
      </div>
    </>
  )
}
