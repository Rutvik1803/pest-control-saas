import { Link } from 'react-router'

import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { NotificationsCard } from '@/features/notifications/NotificationsCard'
import { usePageTitle } from '@/lib/usePageTitle'

import { useSignedInUser } from './sessionContext'
import { ROLE_LABEL, useSignOut } from './useSignOut'

export function AccountPage() {
  usePageTitle('Account')
  const user = useSignedInUser()
  const signOut = useSignOut()
  return (
    <>
      <PageHeader title="Account" />
      <section aria-label="Who is signed in" className="mb-6 rounded-xl border p-4">
        <p className="text-lg font-semibold">{user.name}</p>
        <p className="text-base text-muted-foreground">{ROLE_LABEL[user.role]}</p>
      </section>
      <NotificationsCard role={user.role} />
      <div className="flex max-w-sm flex-col gap-3">
        <Button asChild variant="outline" size="lg">
          <Link to="/account/password">Change password</Link>
        </Button>
        {signOut.error ? (
          <p role="alert" className="rounded-lg bg-destructive-soft p-3 text-base font-medium text-destructive">
            {signOut.error}
          </p>
        ) : null}
        <Button size="lg" variant="secondary" disabled={signOut.pending} onClick={() => void signOut.run()}>
          {signOut.pending ? 'Signing out…' : 'Sign out'}
        </Button>
      </div>
    </>
  )
}
