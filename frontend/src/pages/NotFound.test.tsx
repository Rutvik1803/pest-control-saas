import { screen } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { describe, expect, it, vi } from 'vitest'

import { fetchMe, type Role } from '@/features/auth/api'
import { RequireAuth } from '@/features/auth/guards'
import { renderApp } from '@/test/renderApp'

import { NotFound } from './NotFound'

vi.mock('@/features/auth/api', () => ({ fetchMe: vi.fn(), login: vi.fn(), logout: vi.fn(), changePassword: vi.fn() }))

function show(role: Role) {
  vi.mocked(fetchMe).mockResolvedValue({ id: 1, name: 'Asha', role, business_id: 3 })
  return renderApp(
    <Routes>
      <Route element={<RequireAuth />}>
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>,
    '/no-such-page',
  )
}

describe('the page-not-found screen', () => {
  it('says so in plain words, with its own title, and never mentions how the app was built', async () => {
    show('owner')
    expect(await screen.findByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument()
    expect(document.title).toBe('Page not found · Pest Control')
    expect(screen.getByText(/There is nothing at this address/)).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/built in|no step/i)
  })
  it('leads office staff and owners Home', async () => {
    show('staff')
    expect(await screen.findByRole('link', { name: 'Go to Home' })).toHaveAttribute('href', '/')
  })
  it('leads a technician to their own visits, not to a page they cannot open', async () => {
    show('technician')
    expect(await screen.findByRole('link', { name: 'Go to your visits' })).toHaveAttribute('href', '/today')
  })
})
