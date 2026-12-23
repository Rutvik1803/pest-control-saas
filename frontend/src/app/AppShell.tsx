import { ShieldCheck } from 'lucide-react'
import type { ReactNode } from 'react'
import { NavLink, Outlet } from 'react-router'

import { cn } from '@/lib/utils'

import type { NavItem } from './nav'
import { RouteBoundary } from './RouteBoundary'
import { useFocusOnNavigation } from './useFocusOnNavigation'

const BRAND = 'Pest Control'

/**
 * The frame around every signed-in screen.
 * Phone: a slim top bar and a bottom bar with big tap targets (kept clear of the home indicator).
 * Tablet and up: a side menu on the left, no bottom bar.
 */
export function AppShell({ items, footer }: { items: NavItem[]; footer?: ReactNode }) {
  useFocusOnNavigation()
  return (
    <div className="min-h-dvh md:grid md:grid-cols-[14rem_1fr]">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-3 focus:text-primary-foreground"
      >
        Skip to content
      </a>

      <aside className="sticky top-0 hidden h-dvh flex-col gap-1 border-r bg-sidebar p-3 md:flex">
        <div className="flex h-12 items-center gap-2 px-3 text-lg font-semibold text-primary">
          <ShieldCheck aria-hidden className="size-6" />
          {BRAND}
        </div>
        <nav aria-label="Main" className="flex flex-col gap-1">
          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end ?? false}
              className={({ isActive }) =>
                cn(
                  'flex min-h-11 items-center gap-3 rounded-lg px-3 text-base font-medium text-sidebar-foreground transition-colors hover:bg-sidebar-accent',
                  isActive && 'bg-sidebar-accent font-semibold text-sidebar-accent-foreground',
                )
              }
            >
              <item.icon aria-hidden className="size-5" />
              {item.label}
            </NavLink>
          ))}
        </nav>
        {footer ? <div className="mt-auto border-t pt-3">{footer}</div> : null}
      </aside>

      <div className="flex min-h-dvh min-w-0 flex-col">
        <header className="sticky top-0 z-10 flex h-14 items-center gap-2 border-b bg-background px-4 text-lg font-semibold text-primary md:hidden">
          <ShieldCheck aria-hidden className="size-6" />
          {BRAND}
        </header>

        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-5xl flex-1 p-4 pb-28 outline-none md:p-8 md:pb-8">
          <RouteBoundary>
            <Outlet />
          </RouteBoundary>
        </main>
      </div>

      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-10 border-t bg-background pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        <ul className="grid" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
          {items.map((item) => (
            <li key={item.to}>
              <NavLink
                to={item.to}
                end={item.end ?? false}
                className={({ isActive }) =>
                  cn(
                    'flex min-h-16 flex-col items-center justify-center gap-1 text-xs font-medium text-muted-foreground transition-colors',
                    isActive && 'font-semibold text-primary',
                  )
                }
              >
                <item.icon aria-hidden className="size-6" />
                {item.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  )
}
