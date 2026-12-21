import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { fetchMe, type Role } from '@/features/auth/api'
import { RequireAuth } from '@/features/auth/guards'
import { fetchOverview } from '@/features/overview/api'
import { listTechnicians } from '@/features/team/api'
import { renderApp } from '@/test/renderApp'

import { JOBS_PAGE_SIZE, listJobs, type JobSummary } from './api'
import { JobsPage } from './JobsPage'

vi.mock('./api', async (original) => ({ ...(await original<typeof import('./api')>()), listJobs: vi.fn() }))
vi.mock('@/features/team/api', () => ({ listTechnicians: vi.fn() }))
vi.mock('@/features/overview/api', () => ({ fetchOverview: vi.fn() }))
vi.mock('@/features/auth/api', () => ({ fetchMe: vi.fn(), login: vi.fn(), logout: vi.fn(), changePassword: vi.fn() }))
const mockList = vi.mocked(listJobs)
const mockOverview = vi.mocked(fetchOverview)

const job = (id: number, over: Partial<JobSummary> = {}): JobSummary => ({
  id, status: 'scheduled', scheduled_date: '2026-12-22', total_amount: '3000.00', customer_confirmed: false, created_at: '2026-12-21T10:00:00Z',
  customer: { id: 7, name: `Customer ${id}`, phone: '9876543210', area: 'Satellite' }, technician: { id: 3, name: 'Imran Khan' }, ...over,
})

function show(entry = '/jobs', role: Role = 'owner') {
  vi.mocked(fetchMe).mockResolvedValue({ id: 1, name: 'Asha', role, business_id: 3 })
  return renderApp(
    <Routes>
      <Route element={<RequireAuth />}>
        <Route path="/jobs" element={<JobsPage />} />
        <Route path="/jobs/new" element={<h1>New job page</h1>} />
        <Route path="/jobs/:id" element={<h1>Job page</h1>} />
      </Route>
    </Routes>,
    entry,
  )
}
const chip = (name: string) => within(screen.getByRole('group', { name: 'Show' })).getByRole('button', { name })
const lastFilters = () => mockList.mock.calls.at(-1)![0]
const search = () => screen.getByTestId('where').dataset['search']

beforeEach(() => {
  mockList.mockReset()
  mockList.mockResolvedValue([])
  mockOverview.mockReset()
  mockOverview.mockResolvedValue({ today: '2026-12-21' } as never)
  vi.mocked(listTechnicians).mockResolvedValue([{ id: 3, name: 'Imran Khan' }, { id: 4, name: 'Asif Ali' }])
})

describe('the jobs list', () => {
  it("starts on today's scheduled visits, using the BUSINESS's today", async () => {
    mockList.mockResolvedValue([job(1)])
    show()
    expect(await screen.findByRole('link', { name: 'Customer 1' })).toHaveAttribute('href', '/jobs/1')
    expect(lastFilters()).toMatchObject({ status: 'scheduled', dateFrom: '2026-12-21', dateTo: '2026-12-21', offset: 0 })
    expect(chip('Today')).toHaveAttribute('aria-pressed', 'true')
    expect(chip('Tomorrow')).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByText('Visits booked for today that are not finished.')).toBeInTheDocument()
  })

  it('waits for the business date instead of guessing it from the phone', async () => {
    let release: (value: never) => void = () => {}
    mockOverview.mockImplementation(() => new Promise((resolve) => (release = resolve as never)))
    show()
    expect(await screen.findByText('Loading jobs…')).toBeInTheDocument()
    expect(mockList).not.toHaveBeenCalled()
    release({ today: '2026-12-21' } as never)
    expect(await screen.findByText('No visits today.')).toBeInTheDocument()
  })

  it('says so, and can try again, when the business date cannot be had', async () => {
    mockOverview.mockRejectedValueOnce(new ApiError(0, "We can't reach the server. Check your internet connection and try again."))
    const user = userEvent.setup()
    show()
    expect(await screen.findByRole('alert')).toHaveTextContent(/can't reach the server/i)
    expect(mockList).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('No visits today.')).toBeInTheDocument()
  })

  it.each([
    ['Tomorrow', 'tomorrow', { status: 'scheduled', dateFrom: '2026-12-22', dateTo: '2026-12-22' }, 'No visits tomorrow.'],
    ['Overdue', 'overdue', { status: 'scheduled', dateTo: '2026-12-20' }, 'Nothing is overdue.'],
    ['To confirm', 'confirm', { status: 'scheduled', dateFrom: '2026-12-22', dateTo: '2026-12-22', confirmed: false }, 'Every visit tomorrow is confirmed.'],
    ['Quotes', 'quotes', { status: 'quoted' }, 'No open quotes.'],
  ])('%s asks the server for exactly that, and says so in the address', async (label, view, filters, empty) => {
    const user = userEvent.setup()
    show()
    await screen.findByText('No visits today.')
    await user.click(chip(label))
    expect(await screen.findByText(empty)).toBeInTheDocument()
    expect(lastFilters()).toMatchObject(filters)
    expect(search()).toBe(`?view=${view}`)
    expect(chip(label)).toHaveAttribute('aria-pressed', 'true')
  })

  it('opens straight on the view the address names (the Home links)', async () => {
    show('/jobs?view=overdue')
    expect(await screen.findByText('Nothing is overdue.')).toBeInTheDocument()
    expect(chip('Overdue')).toHaveAttribute('aria-pressed', 'true')
  })
  it.each(['?view=bogus', '?view=', '?view=%3Cscript%3E', '?tech=abc&date=nope'])('falls back to today for the odd address %s', async (query) => {
    show(`/jobs${query}`)
    expect(await screen.findByText('No visits today.')).toBeInTheDocument()
    expect(lastFilters()).toMatchObject({ dateFrom: '2026-12-21' })
    expect(lastFilters()).not.toHaveProperty('technicianId')
  })

  it('"Pick a day" asks for a day first, then shows every job on it, whatever its state', async () => {
    const user = userEvent.setup()
    show()
    await screen.findByText('No visits today.')
    mockList.mockClear()
    mockList.mockResolvedValue([job(9, { status: 'completed' })])
    await user.click(chip('Pick a day'))
    expect(await screen.findByText('Choose a day to see its jobs.')).toBeInTheDocument()
    expect(mockList).not.toHaveBeenCalled()
    await user.type(screen.getByLabelText('Day'), '2026-12-25')
    expect(await screen.findByRole('link', { name: 'Customer 9' })).toBeInTheDocument()
    expect(lastFilters()).toMatchObject({ dateFrom: '2026-12-25', dateTo: '2026-12-25' })
    expect(lastFilters()).not.toHaveProperty('status')
    expect(search()).toBe('?view=day&date=2026-12-25')
    expect(screen.getByText('Done')).toBeInTheDocument()
  })

  it('filters by technician and keeps the choice in the address', async () => {
    const user = userEvent.setup()
    show()
    await screen.findByText('No visits today.')
    await screen.findByRole('option', { name: 'Asif Ali' })
    await user.selectOptions(screen.getByLabelText('Technician'), '4')
    await vi.waitFor(() => expect(lastFilters()).toMatchObject({ technicianId: 4 }))
    expect(search()).toBe('?tech=4')
    await user.selectOptions(screen.getByLabelText('Technician'), '')
    await vi.waitFor(() => expect(search()).toBe(''))
    expect(screen.getByLabelText('Technician')).toHaveValue('')
    expect(screen.getByText('No visits today.')).toBeInTheDocument() // the list for everyone again (kept from before, so no new request)
  })

  it('shows each job with who, where, the price and what the customer said', async () => {
    mockList.mockResolvedValue([job(1, { customer_confirmed: true }), job(2, { technician: null, status: 'quoted', scheduled_date: null, customer: { id: 8, name: 'Nita Patel', phone: '9000000001', area: null } })])
    show('/jobs?view=quotes')
    const cards = await screen.findAllByRole('listitem')
    expect(within(cards[0]!).getByText(/Imran Khan · Satellite/)).toBeInTheDocument()
    expect(within(cards[0]!).getByText(/Customer confirmed/)).toBeInTheDocument()
    expect(within(cards[0]!).getByText('Tue, 22 Dec · Imran Khan · Satellite')).toBeInTheDocument() // other views name the day
    expect(within(cards[1]!).getByText('Not scheduled yet · No technician yet')).toBeInTheDocument()
    expect(within(cards[1]!).getByText('Quote')).toBeInTheDocument()
    expect(within(cards[1]!).queryByText(/confirmed/i)).toBeNull()
    expect(within(cards[1]!).queryByRole('link', { name: /^Call/ })).toBeNull() // only scheduled visits are phoned
  })
  it("leaves the day out where the view already says it, and shows 'Not confirmed yet'", async () => {
    mockList.mockResolvedValue([job(1)])
    show()
    const card = (await screen.findAllByRole('listitem'))[0]!
    expect(within(card).getByText('Imran Khan · Satellite')).toBeInTheDocument()
    expect(within(card).getByText(/Not confirmed yet/)).toBeInTheDocument()
    expect(within(card).getByRole('link', { name: 'Call Customer 1 on 9876543210' })).toHaveAttribute('href', 'tel:9876543210')
    expect(within(card).getByText('₹3,000.00', { exact: false })).toBeInTheDocument()
  })

  it('shows names and areas as plain text, and never a bad phone link', async () => {
    mockList.mockResolvedValue([job(1, { customer: { id: 7, name: '<img src=x onerror="window.__pwned=1">', phone: 'javascript:alert(1)', area: '<b>x</b>' } })])
    show()
    expect(await screen.findByText('<img src=x onerror="window.__pwned=1">')).toBeInTheDocument()
    expect(document.querySelector('img, b')).toBeNull()
    expect(screen.queryByRole('link', { name: /^Call/ })).toBeNull()
  })

  it('shows 50 at a time and loads the next 50 on request', async () => {
    const first = Array.from({ length: JOBS_PAGE_SIZE }, (_, i) => job(i + 1))
    mockList.mockResolvedValueOnce(first).mockResolvedValueOnce([job(51), job(52)])
    const user = userEvent.setup()
    show()
    await screen.findByRole('link', { name: 'Customer 1' })
    expect(screen.getAllByRole('listitem')).toHaveLength(50)
    await user.click(screen.getByRole('button', { name: 'Show more' }))
    expect(await screen.findByRole('link', { name: 'Customer 52' })).toBeInTheDocument()
    expect(lastFilters()).toMatchObject({ offset: 50 })
    expect(screen.getAllByRole('listitem')).toHaveLength(52)
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull() // a short page is the end
  })
  it('offers no "Show more" when everything fits on one page', async () => {
    mockList.mockResolvedValue([job(1)])
    show()
    await screen.findByRole('link', { name: 'Customer 1' })
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull()
  })
  it('keeps the list and says why when the next page fails', async () => {
    mockList.mockResolvedValueOnce(Array.from({ length: JOBS_PAGE_SIZE }, (_, i) => job(i + 1))).mockRejectedValueOnce(new ApiError(0, "We can't reach the server. Check your internet connection and try again."))
    const user = userEvent.setup()
    show()
    await screen.findByRole('link', { name: 'Customer 1' })
    await user.click(screen.getByRole('button', { name: 'Show more' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/can't reach the server/i)
    expect(screen.getAllByRole('listitem')).toHaveLength(50)
  })

  it('says plainly when the list cannot load, and can try again', async () => {
    mockList.mockRejectedValueOnce(new ApiError(0, "We can't reach the server. Check your internet connection and try again."))
    const user = userEvent.setup()
    show()
    expect(await screen.findByRole('alert')).toHaveTextContent(/can't reach the server/i)
    mockList.mockResolvedValue([job(1)])
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('link', { name: 'Customer 1' })).toBeInTheDocument()
  })

  it('says "Updating…" in words while another view loads, and keeps the old list until then', async () => {
    mockList.mockResolvedValueOnce([job(1)])
    const user = userEvent.setup()
    show()
    await screen.findByRole('link', { name: 'Customer 1' })
    let release: (jobs: JobSummary[]) => void = () => {}
    mockList.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)))
    await user.click(chip('Tomorrow'))
    expect(await screen.findByText('Updating…')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Customer 1' })).toBeInTheDocument()
    release([job(2)])
    expect(await screen.findByRole('link', { name: 'Customer 2' })).toBeInTheDocument()
    expect(screen.queryByText('Updating…')).toBeNull()
  })

  it('does not call a view empty while it is still loading, when the view before it was empty', async () => {
    const user = userEvent.setup()
    show()
    await screen.findByText('No visits today.') // today is empty
    let release: (jobs: JobSummary[]) => void = () => {}
    mockList.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)))
    await user.click(chip('Tomorrow'))
    expect(await screen.findByText('Loading jobs…')).toBeInTheDocument()
    expect(screen.queryByText('No visits tomorrow.')).toBeNull()
    expect(screen.queryByText('No visits today.')).toBeNull()
    release([job(2)])
    expect(await screen.findByRole('link', { name: 'Customer 2' })).toBeInTheDocument()
  })

  it('has a New job button, for staff too', async () => {
    show('/jobs', 'staff')
    expect(await screen.findByRole('link', { name: 'New job' })).toHaveAttribute('href', '/jobs/new')
  })
})
