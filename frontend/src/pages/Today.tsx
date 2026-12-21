import { PageHeader } from '@/components/PageHeader'
import { usePageTitle } from '@/lib/usePageTitle'

export function Today() {
  usePageTitle('Today')
  return (
    <>
      <PageHeader title="Today" description="Your jobs for today arrive in step 14." />
    </>
  )
}
