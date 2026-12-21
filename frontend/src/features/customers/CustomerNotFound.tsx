import { Link } from 'react-router'

import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'

/** Shown for a customer that does not exist, or belongs to another business: the two look exactly the same, on purpose. */
export function CustomerNotFound() {
  return (
    <>
      <PageHeader title="Customer not found" />
      <p className="mb-4 text-base">We could not find that customer. They may have been typed wrongly in the address.</p>
      <Button asChild variant="outline" size="lg">
        <Link to="/customers">Back to customers</Link>
      </Button>
    </>
  )
}
