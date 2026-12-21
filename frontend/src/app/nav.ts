import { CalendarDays, ClipboardList, Ellipsis, House, UserRound, Users, Wallet, type LucideIcon } from 'lucide-react'

import type { Role } from '@/features/auth/api'

export type NavItem = { to: string; label: string; icon: LucideIcon; end?: boolean }

/** Owner and staff: five places, so the phone's bottom bar never gets crowded. Everything else lives under "More". */
export const officeNav: NavItem[] = [
  { to: '/', label: 'Home', icon: House, end: true },
  { to: '/customers', label: 'Customers', icon: Users },
  { to: '/jobs', label: 'Jobs', icon: CalendarDays },
  { to: '/money', label: 'Money', icon: Wallet },
  { to: '/more', label: 'More', icon: Ellipsis },
]

/** Technicians: only what they need in the field. Wired up when sign-in exists (step 6). */
export const technicianNav: NavItem[] = [
  { to: '/today', label: 'Today', icon: ClipboardList },
  { to: '/account', label: 'Account', icon: UserRound },
]

/** The menu for each kind of user. Convenience only: the server decides what each role may actually do. */
export function navFor(role: Role): NavItem[] {
  return role === 'technician' ? technicianNav : officeNav
}
