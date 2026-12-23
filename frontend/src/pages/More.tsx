import { ChevronRight } from 'lucide-react'
import { Link } from 'react-router'

import { PageHeader } from '@/components/PageHeader'
import { InstallCard } from '@/pwa/InstallCard'
import { useSignedInUser } from '@/features/auth/sessionContext'
import { usePageTitle } from '@/lib/usePageTitle'

const LINKS: { to: string; label: string; hint: string; ownerOnly?: boolean }[] = [
  { to: '/more/reminders', label: 'WhatsApp reminders', hint: 'Messages to send today, each opens WhatsApp ready to send' },
  { to: '/more/warranties', label: 'Warranty lookup', hint: 'Is this house under warranty? Search by name or phone' },
  { to: '/quote', label: 'Quote calculator', hint: 'Type the square feet, see the price' },
  { to: '/prices', label: 'Price list', hint: 'What you charge per square foot' },
  { to: '/more/business', label: 'Business details', hint: 'Name, phone, address, UPI id and warranty terms printed on bills' },
  { to: '/more/team', label: 'Team', hint: 'Add people, pay per job, reset a password, switch access off', ownerOnly: true },
  { to: '/more/activity', label: 'Activity log', hint: 'Who did what, and when: sign-ins, payments, changes', ownerOnly: true },
  { to: '/account', label: 'Account', hint: 'Your details, change password, sign out' },
]

export function More() {
  usePageTitle('More')
  const { role } = useSignedInUser()
  const links = LINKS.filter((link) => !link.ownerOnly || role === 'owner')
  return (
    <>
      <PageHeader title="More" />
      <InstallCard />
      <ul className="flex max-w-xl flex-col gap-2">
        {links.map((link) => (
          <li key={link.to}>
            <Link to={link.to} className="flex min-h-14 items-center justify-between gap-3 rounded-xl border p-4 hover:bg-accent">
              <span>
                <span className="block text-base font-medium">{link.label}</span>
                <span className="block text-base text-muted-foreground">{link.hint}</span>
              </span>
              <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
            </Link>
          </li>
        ))}
      </ul>
    </>
  )
}
