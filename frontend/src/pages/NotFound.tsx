import { Link } from 'react-router'

import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { roleHome } from '@/features/auth/redirect'
import { useSignedInUser } from '@/features/auth/sessionContext'
import { usePageTitle } from '@/lib/usePageTitle'

/** An address that does not exist (a mistyped link, or one from an older version). The menu is still there; this offers the way home. */
export function NotFound() {
  usePageTitle('Page not found')
  const user = useSignedInUser()
  const home = roleHome(user.role)
  return (
    <>
      <PageHeader title="Page not found" description="There is nothing at this address. It may have been typed wrongly, or the link may be old." />
      <Button asChild size="lg">
        <Link to={home}>{home === '/' ? 'Go to Home' : 'Go to your visits'}</Link>
      </Button>
    </>
  )
}
