import { act, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { renderApp } from '@/test/renderApp'

import { fetchOverview, type Overview } from './api'
import { OverviewPage } from './OverviewPage'

vi.mock('./api', () => ({ fetchOverview: vi.fn() }))
vi.mock('@/features/auth/api', () => ({
  fetchMe: vi.fn().mockResolvedValue({ id: 1, name: 'Asha', role: 'owner', business_id: 3 }),
  login: vi.fn(), logout: vi.fn(), changePassword: vi.fn(),
}))
const mockFetch = vi.mocked(fetchOverview)

const BUSY: Overview = {
  today: '2026-12-21', jobs_today: 4, jobs_tomorrow: 6, overdue_jobs: 2, unconfirmed_tomorrow: 3, completed_not_invoiced: 1,
  unpaid_invoices: 5, unpaid_total: '123456.50', reminders_due: 7, warranties_expiring: 2,
  technicians_owed_jobs: 9, technicians_owed_total: '4500.00',
}
const QUIET: Overview = {
  today: '2026-12-21', jobs_today: 0, jobs_tomorrow: 0, overdue_jobs: 0, unconfirmed_tomorrow: 0, completed_not_invoiced: 0,
  unpaid_invoices: 0, unpaid_total: '0.00', reminders_due: 0, warranties_expiring: 0, technicians_owed_jobs: 0, technicians_owed_total: '0.00',
}

function show() {
  return renderApp(
    <Routes>
      <Route path="/" element={<OverviewPage />} />
      <Route path="/jobs" element={<h1>Jobs page</h1>} />
      <Route path="/money" element={<h1>Money page</h1>} />
      <Route path="/more" element={<h1>More page</h1>} />
    </Routes>,
  )
}
// A line's spoken name is its number and words, then its hint. Match how it starts.
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const link = (name: string | RegExp) => screen.getByRole('link', { name: typeof name === 'string' ? new RegExp(`^${escape(name)}( |$)`) : name })

// Braces matter: a function RETURNED from beforeEach is run by Vitest as cleanup, and mockReset() returns the mock itself.
beforeEach(() => {
  mockFetch.mockReset()
})

describe('the home overview', () => {
  it('says it is loading, accessibly, until the numbers arrive', async () => {
    let finish!: (o: Overview) => void
    mockFetch.mockReturnValue(new Promise((resolve) => (finish = resolve)))
    show()
    expect(await screen.findByRole('status')).toHaveTextContent("Loading today's overview")
    expect(screen.getByRole('heading', { level: 1, name: 'Home' })).toBeInTheDocument()
    await act(async () => finish(BUSY))
    expect(await screen.findByText('Needs attention')).toBeInTheDocument()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('shows today\'s date and every number as one tappable line with its words', async () => {
    mockFetch.mockResolvedValue(BUSY)
    show()
    expect(await screen.findByText('Monday, 21 December 2026')).toBeInTheDocument()
    expect(link('4 visits today')).toHaveAttribute('href', '/jobs')
    expect(link('6 visits tomorrow')).toHaveAttribute('href', '/jobs?view=tomorrow')
    expect(link('2 overdue jobs')).toHaveAttribute('href', '/jobs?view=overdue')
    expect(link('3 visits tomorrow not confirmed')).toHaveAttribute('href', '/jobs?view=confirm')
    expect(link('1 finished job without a bill')).toHaveAttribute('href', '/money?view=bill')
    expect(link(/^5 unpaid bills/)).toHaveAttribute('href', '/money')
    expect(link('7 WhatsApp reminders to send')).toHaveAttribute('href', '/more/reminders')
    expect(link('2 warranties ending soon')).toHaveAttribute('href', '/more/warranties?view=ending')
  })

  it('shows money in Indian grouping, exactly as the server sent it', async () => {
    mockFetch.mockResolvedValue(BUSY)
    show()
    expect(await screen.findByText('₹1,23,456.50 still to collect')).toBeInTheDocument()
    expect(link(/owed to technicians/)).toHaveTextContent('₹4,500.00')
    expect(link(/owed to technicians/)).toHaveTextContent('For 9 finished jobs')
    expect(link(/owed to technicians/)).toHaveAttribute('href', '/money/payouts') // opens the page where they are paid
  })

  it('puts the most urgent things first', async () => {
    mockFetch.mockResolvedValue(BUSY)
    show()
    await screen.findByText('Needs attention')
    const list = within(screen.getByRole('list'))
    expect(list.getAllByRole('link').map((l) => l.textContent?.match(/overdue|not confirmed|without a bill|unpaid|reminders|warranties/)?.[0])).toEqual([
      'overdue', 'not confirmed', 'without a bill', 'unpaid', 'reminders', 'warranties',
    ])
  })

  it('uses the singular for exactly one', async () => {
    mockFetch.mockResolvedValue({ ...BUSY, overdue_jobs: 1, unpaid_invoices: 1, jobs_today: 1, reminders_due: 1, warranties_expiring: 1, unconfirmed_tomorrow: 1, technicians_owed_jobs: 1 })
    show()
    await screen.findByText('Needs attention')
    for (const name of ['1 overdue job', '1 visit today', '1 visit tomorrow not confirmed', '1 WhatsApp reminder to send', '1 warranty ending soon']) {
      expect(link(name)).toBeInTheDocument()
    }
    expect(link(/^1 unpaid bill/)).toBeInTheDocument()
    expect(link(/owed to technicians/)).toHaveTextContent('For 1 finished job')
  })

  it('says all is well, and lists nothing to chase, when there is nothing to do', async () => {
    mockFetch.mockResolvedValue(QUIET)
    show()
    expect(await screen.findByText('Nothing needs chasing right now.')).toBeInTheDocument()
    expect(screen.queryByRole('list')).toBeNull()
    expect(link('0 visits today')).toBeInTheDocument()
    expect(link(/owed to technicians/)).toHaveTextContent('Nothing waiting to be paid')
  })

  it('shows technician pay to the owner and nothing at all to staff (the server sends null)', async () => {
    mockFetch.mockResolvedValue({ ...BUSY, technicians_owed_jobs: null, technicians_owed_total: null })
    show()
    await screen.findByText('Needs attention')
    expect(screen.queryByText('Technician pay')).toBeNull()
    expect(screen.queryByText(/owed to technicians/)).toBeNull()
    expect(document.body.textContent).not.toContain('4,500')
  })

  it('says plainly when it cannot load, and can try again', async () => {
    mockFetch.mockImplementationOnce(() => Promise.reject(new ApiError(0, "We can't reach the server. Check your internet connection and try again.")))
    mockFetch.mockResolvedValue(BUSY)
    const user = userEvent.setup()
    show()
    expect(await screen.findByRole('alert')).toHaveTextContent(/can't reach the server/i)
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Needs attention')).toBeInTheDocument()
  })

  it('shows a server error as a fixed sentence, never the details', async () => {
    mockFetch.mockImplementation(() => Promise.reject(new ApiError(500, 'Something went wrong on our side. Please try again in a moment.')))
    show()
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong on our side')
  })

  it('refreshes on request, and keeps the old numbers if the refresh fails', async () => {
    mockFetch.mockResolvedValueOnce(BUSY)
    mockFetch.mockImplementation(() => Promise.reject(new ApiError(0, 'offline')))
    const user = userEvent.setup()
    show()
    await screen.findByText('Needs attention')
    await user.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not refresh. These are the last numbers we have.')
    expect(link('4 visits today')).toBeInTheDocument() // still showing what it knew
    expect(mockFetch).toHaveBeenCalledTimes(2)
  })

  it('goes where a line says when it is tapped', async () => {
    mockFetch.mockResolvedValue(BUSY)
    const user = userEvent.setup()
    show()
    await user.click(await screen.findByRole('link', { name: /^2 overdue jobs/ }))
    expect(await screen.findByRole('heading', { name: 'Jobs page' })).toBeInTheDocument()
  })
})
