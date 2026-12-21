import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { describe, expect, it } from 'vitest'

import { AppShell } from './AppShell'
import { officeNav, technicianNav, type NavItem } from './nav'

function show(items: NavItem[], at = '/') {
  return render(
    <MemoryRouter initialEntries={[at]}>
      <Routes>
        <Route element={<AppShell items={items} />}>
          <Route index element={<h1>Home page</h1>} />
          <Route path="customers" element={<h1>Customers page</h1>} />
          <Route path="customers/:id" element={<h1>One customer</h1>} />
          <Route path="today" element={<h1>Today page</h1>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
}

// The shell draws one menu for phones and one for tablets, and CSS shows only one of them.
const menus = () => screen.getAllByRole('navigation', { name: 'Main' })

describe('the app shell', () => {
  it('has a skip link, the page content, and both menus', () => {
    show(officeNav)
    expect(screen.getByRole('link', { name: 'Skip to content' })).toHaveAttribute('href', '#main')
    expect(screen.getByRole('main')).toContainElement(screen.getByRole('heading', { name: 'Home page' }))
    expect(menus()).toHaveLength(2)
  })

  it('shows the same five places in both menus for the office', () => {
    show(officeNav)
    for (const menu of menus()) {
      expect(within(menu).getAllByRole('link').map((l) => l.textContent)).toEqual(['Home', 'Customers', 'Jobs', 'Money', 'More'])
    }
  })

  it('shows technicians only what they need', () => {
    show(technicianNav, '/today')
    for (const menu of menus()) {
      expect(within(menu).getAllByRole('link').map((l) => l.textContent)).toEqual(['Today', 'Account'])
      expect(within(menu).queryByRole('link', { name: /money|customers|jobs/i })).toBeNull()
    }
  })

  it('marks exactly the current page for screen readers', () => {
    show(officeNav, '/customers')
    for (const menu of menus()) {
      const current = within(menu).getAllByRole('link').filter((l) => l.getAttribute('aria-current') === 'page')
      expect(current.map((l) => l.textContent)).toEqual(['Customers'])
    }
  })

  it('does not mark Home as current on other pages (Home matches only "/")', () => {
    show(officeNav, '/customers')
    expect(within(menus()[0]!).getByRole('link', { name: 'Home' })).not.toHaveAttribute('aria-current')
  })

  it('keeps a menu item current on a page below it', () => {
    show(officeNav, '/customers/7')
    expect(within(menus()[0]!).getByRole('link', { name: 'Customers' })).toHaveAttribute('aria-current', 'page')
  })

  it('navigates when a menu item is pressed', async () => {
    show(officeNav)
    await userEvent.click(within(menus()[0]!).getByRole('link', { name: 'Customers' }))
    expect(screen.getByRole('heading', { name: 'Customers page' })).toBeInTheDocument()
  })

  it('hides decorative icons from screen readers', () => {
    show(officeNav)
    for (const icon of document.querySelectorAll('nav svg')) expect(icon).toHaveAttribute('aria-hidden', 'true')
  })
})
