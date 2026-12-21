import { Button } from '@/components/ui/button'
import { ROLE_LABEL, useSignOut } from '@/features/auth/useSignOut'
import { useSignedInUser } from '@/features/auth/sessionContext'

import { AppShell } from './AppShell'
import { navFor } from './nav'

function SidebarAccount() {
  const user = useSignedInUser()
  const signOut = useSignOut()
  return (
    <div className="flex flex-col gap-2 px-1">
      <div className="px-2">
        <p className="truncate text-base font-medium">{user.name}</p>
        <p className="text-sm text-muted-foreground">{ROLE_LABEL[user.role]}</p>
      </div>
      {signOut.error ? (
        <p role="alert" className="px-2 text-sm text-destructive">
          {signOut.error}
        </p>
      ) : null}
      <Button variant="ghost" className="justify-start" disabled={signOut.pending} onClick={() => void signOut.run()}>
        {signOut.pending ? 'Signing out…' : 'Sign out'}
      </Button>
    </div>
  )
}

/** The frame for signed-in screens, with the menu that fits the signed-in person's role. */
export function RoleShell() {
  const user = useSignedInUser()
  return <AppShell items={navFor(user.role)} footer={<SidebarAccount />} />
}
