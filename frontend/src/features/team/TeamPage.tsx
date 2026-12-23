import { useQuery } from '@tanstack/react-query'
import { Phone, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'

import { Badge } from '@/components/Badge'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { useSignedInUser } from '@/features/auth/sessionContext'
import { formatRupees } from '@/lib/format'
import { telHref } from '@/lib/phone'
import { usePageTitle } from '@/lib/usePageTitle'

import { listTeam, type TeamMember } from './api'
import { ROLE_LABEL } from './roles'
import { splitTeam } from './splitTeam'

function MemberCard({ member, isMe }: { member: TeamMember; isMe: boolean }) {
  const href = telHref(member.phone)
  return (
    <li className="relative flex min-w-0 flex-col gap-1 rounded-xl border p-4 transition-colors hover:bg-accent/50">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="min-w-0 text-lg font-semibold break-words">
          {/* The whole card is the tap area for this link; the call link below sits above it so it still works. */}
          <Link to={`/more/team/${member.id}`} className="after:absolute after:inset-0 after:rounded-xl">
            {member.name}
            {isMe ? <span className="font-normal text-muted-foreground"> (you)</span> : null}
          </Link>
        </p>
        <div className="flex min-w-0 flex-wrap justify-end gap-2">
          <Badge tone="info">{ROLE_LABEL[member.role]}</Badge>
          {member.is_active ? null : <Badge tone="warning">Access off</Badge>}
        </div>
      </div>
      {href ? (
        <a href={href} aria-label={`Call ${member.name} on ${member.phone}`} className="relative z-10 inline-flex min-h-11 items-center gap-2 self-start text-base font-medium text-primary underline-offset-4 hover:underline">
          <Phone aria-hidden className="size-4" />
          {member.phone}
        </a>
      ) : (
        <p className="text-base">{member.phone}</p>
      )}
      {member.role === 'technician' ? (
        <p className="text-base">
          Pay per job: <span className="font-medium tabular-nums">{formatRupees(member.job_cut)}</span>
          {Number(member.job_cut) === 0 ? <span className="font-medium text-warning"> · no pay set</span> : null}
        </p>
      ) : null}
    </li>
  )
}

/** The owner's list of who can sign in, with each technician's pay per job. */
export function TeamPage() {
  usePageTitle('Team')
  const me = useSignedInUser()
  const location = useLocation()
  const navigate = useNavigate()
  // "Added" arrives once, from the add form. Keep it on screen, then clear it from the history entry so a refresh does not repeat it.
  const [notice] = useState<string | null>(() => (location.state as { notice?: string } | null)?.notice ?? null)
  useEffect(() => {
    if (notice) navigate(`${location.pathname}${location.search}`, { replace: true, state: null })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps -- once, on arrival

  const team = useQuery({ queryKey: ['team'], queryFn: ({ signal }) => listTeam(signal), staleTime: 15_000 })
  const { active, off } = splitTeam(team.data ?? [])

  return (
    <>
      <PageHeader
        title="Team"
        description="Who can sign in to your business."
        action={
          <Button asChild size="lg">
            <Link to="/more/team/new">
              <Plus aria-hidden />
              Add a person
            </Link>
          </Button>
        }
      />
      {notice ? (
        <p role="status" className="mb-4 rounded-lg bg-success-soft p-3 text-base font-medium text-success">
          {notice}
        </p>
      ) : null}
      {team.isPending ? (
        <p role="status" className="text-base text-muted-foreground">
          Loading the team…
        </p>
      ) : team.isError ? (
        <div role="alert" className="flex flex-col items-start gap-3 rounded-xl border border-destructive/30 bg-destructive-soft p-4">
          <p className="text-base font-medium text-destructive">{team.error.message}</p>
          <Button onClick={() => void team.refetch()}>Try again</Button>
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          <section aria-labelledby="team-active">
            <h2 id="team-active" className="mb-3 text-lg font-semibold">
              Can sign in
            </h2>
            <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {active.map((member) => (
                <MemberCard key={member.id} member={member} isMe={member.id === me.id} />
              ))}
            </ul>
          </section>
          {off.length > 0 ? (
            <section aria-labelledby="team-off">
              <h2 id="team-off" className="mb-3 text-lg font-semibold">
                Access switched off
              </h2>
              <p className="mb-3 text-base text-muted-foreground">These people cannot sign in. Their jobs and records stay.</p>
              <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                {off.map((member) => (
                  <MemberCard key={member.id} member={member} isMe={false} />
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      )}
    </>
  )
}
