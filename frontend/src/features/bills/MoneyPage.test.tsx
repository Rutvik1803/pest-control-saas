import { act, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { fetchMe, type Role } from '@/features/auth/api'
import { RequireAuth, RequireRole } from '@/features/auth/guards'
import { JOBS_PAGE_SIZE, listJobs, type JobSummary } from '@/features/jobs/api'
import { fetchOverview } from '@/features/overview/api'
import { renderApp } from '@/test/renderApp'

import { BILLS_PAGE_SIZE, createBill, listBills, type Bill, type BillSummary } from './api'
import { MoneyPage } from './MoneyPage'

vi.mock('./api', async (original) => ({ ...(await original<typeof import('./api')>()), listBills: vi.fn(), createBill: vi.fn() }))
vi.mock('@/features/jobs/api', async (original) => ({ ...(await original<typeof import('@/features/jobs/api')>()), listJobs: vi.fn() }))
vi.mock('@/features/overview/api', () => ({ fetchOverview: vi.fn() }))
vi.mock('@/features/auth/api', () => ({ fetchMe: vi.fn(), login: vi.fn(), logout: vi.fn(), changePassword: vi.fn() }))
const mockBills = vi.mocked(listBills)
const mockJobs = vi.mocked(listJobs)
const mockMake = vi.mocked(createBill)
const mockOverview = vi.mocked(fetchOverview)

const bill = (id: number, over: Partial<BillSummary> = {}): BillSummary => ({
  id, invoice_number: `INV-${String(id).padStart(5, '0')}`, status: 'unpaid', amount: '3000.00', issued_at: '2026-12-21T10:00:00Z', paid_at: null, payment_method: null, job_id: 100 + id, customer_name: `Customer ${id}`, ...over,
})
const job = (id: number, over: Partial<JobSummary> = {}): JobSummary => ({
  id, status: 'completed', scheduled_date: '2026-12-21', total_amount: '1500.50', customer_confirmed: false, created_at: '2026-12-01T10:00:00Z',
  customer: { id: 7, name: `Customer ${id}`, phone: '9876543210', area: 'Satellite' }, technician: { id: 3, name: 'Imran Khan' }, ...over,
})

function show(entry = '/money', role: Role = 'owner') {
  vi.mocked(fetchMe).mockResolvedValue({ id: 1, name: 'Asha', role, business_id: 3 })
  return renderApp(
    <Routes>
      <Route element={<RequireAuth />}>
        <Route element={<RequireRole allow={['owner', 'staff']} />}>
          <Route path="/money" element={<MoneyPage />} />
          <Route path="/money/bills/:id" element={<h1>Bill page</h1>} />
        </Route>
        <Route path="/today" element={<h1>Today</h1>} />
      </Route>
    </Routes>,
    entry,
  )
}
const chip = (name: RegExp | string) => within(screen.getByRole('group', { name: 'Show' })).getByRole('button', { name })
const search = () => screen.getByTestId('where').dataset['search']
const lastBills = () => mockBills.mock.calls.at(-1)![0]

beforeEach(() => {
  for (const mock of [mockBills, mockJobs, mockMake, mockOverview]) mock.mockReset()
  mockBills.mockResolvedValue([])
  mockJobs.mockResolvedValue([])
  mockOverview.mockResolvedValue({ unpaid_invoices: 5, unpaid_total: '123456.50', completed_not_invoiced: 2 } as never)
})

describe('Money: what to collect', () => {
  it('opens on the unpaid bills, with what is owed in total and how many of each kind there are', async () => {
    mockBills.mockResolvedValue([bill(1), bill(2, { amount: '1500.50' })])
    show()
    expect(await screen.findByRole('link', { name: 'INV-00001' })).toHaveAttribute('href', '/money/bills/1')
    expect(lastBills()).toMatchObject({ status: 'unpaid', q: '', offset: 0 })
    expect(await screen.findByText('₹1,23,456.50 still to collect')).toBeInTheDocument()
    expect(chip(/To collect/)).toHaveAttribute('aria-pressed', 'true')
    expect(chip('To collect (5)')).toBeInTheDocument()
    expect(chip('To bill (2)')).toBeInTheDocument()
    expect(chip('Paid')).toBeInTheDocument()
    expect(screen.getByText('Bills the customer has not paid yet.')).toBeInTheDocument()
    const first = screen.getAllByRole('listitem')[0]!
    expect(within(first).getByText('Customer 1')).toBeInTheDocument()
    expect(within(first).getByText('₹3,000.00')).toBeInTheDocument()
    expect(first).toHaveTextContent('Made 21 Dec 2026')
    expect(within(first).getByText('Not paid yet')).toBeInTheDocument()
  })
  it('says "Nothing to collect right now." when nothing is owed', async () => {
    mockOverview.mockResolvedValue({ unpaid_invoices: 0, unpaid_total: '0.00', completed_not_invoiced: 0 } as never)
    show()
    expect(await screen.findByText('Nothing to collect right now.')).toBeInTheDocument()
    expect(await screen.findByText('No unpaid bills. Everything is collected.')).toBeInTheDocument()
  })
  it('still shows the list when the totals cannot be had', async () => {
    mockOverview.mockRejectedValue(new ApiError(500, 'x'))
    mockBills.mockResolvedValue([bill(1)])
    show()
    expect(await screen.findByRole('link', { name: 'INV-00001' })).toBeInTheDocument()
    expect(screen.queryByText(/still to collect/)).toBeNull()
    expect(chip(/^To collect$/)).toBeInTheDocument() // no number rather than a wrong one
  })
})

describe('Money: paid bills', () => {
  it('shows how and when each was paid', async () => {
    mockBills.mockResolvedValue([bill(4, { status: 'paid', payment_method: 'upi', paid_at: '2026-12-21T12:00:00Z' })])
    const user = userEvent.setup()
    show()
    await screen.findByText('No unpaid bills. Everything is collected.', {}, { timeout: 100 }).catch(() => undefined)
    await user.click(chip('Paid'))
    expect(await screen.findByText('Paid', { selector: 'span' })).toBeInTheDocument()
    expect(screen.getByText(/Paid by UPI on 21 Dec 2026/)).toBeInTheDocument()
    expect(lastBills()).toMatchObject({ status: 'paid' })
    expect(search()).toBe('?view=paid')
  })
  it('opens straight on the view the address names', async () => {
    show('/money?view=paid')
    expect(await screen.findByText('No paid bills yet.')).toBeInTheDocument()
    expect(chip('Paid')).toHaveAttribute('aria-pressed', 'true')
  })
  it.each(['?view=bogus', '?view=', '?view=%3Cscript%3E'])('falls back to what is owed for the odd address %s', async (query) => {
    show(`/money${query}`)
    expect(await screen.findByText('No unpaid bills. Everything is collected.')).toBeInTheDocument()
  })
})

describe('Money: finished jobs to bill', () => {
  it('lists the finished jobs with no bill, asking the server for exactly those, with a way to open each', async () => {
    mockJobs.mockResolvedValue([job(11), job(12, { customer: { id: 8, name: 'Nita Patel', phone: '9000000001', area: null }, total_amount: '800.00' })])
    show('/money?view=bill')
    expect(await screen.findByRole('link', { name: 'Customer 11' })).toHaveAttribute('href', '/jobs/11')
    expect(mockJobs).toHaveBeenCalledWith(expect.objectContaining({ status: 'completed', invoiced: false, offset: 0 }))
    expect(screen.getByText('Finished jobs that have no bill yet. Make the bill so the customer can pay.')).toBeInTheDocument()
    const second = screen.getAllByRole('listitem')[1]!
    expect(within(second).getByText('₹800.00')).toBeInTheDocument()
    expect(second).toHaveTextContent('Visit on Mon, 21 Dec')
    expect(screen.queryByLabelText('Search by bill number or customer')).toBeNull() // nothing to search for here
    expect(mockBills).not.toHaveBeenCalled()
  })
  it('makes the bill from the list, and opens it', async () => {
    mockJobs.mockResolvedValue([job(11)])
    mockMake.mockResolvedValue({ id: 9, invoice_number: 'INV-00001', status: 'unpaid', amount: '1500.50', issued_at: '2026-12-21T10:00:00Z', paid_at: null, payment_method: null, job_id: 11, customer_name: 'Customer 11', customer: { id: 7, name: 'Customer 11', phone: '1', address: null, area: null }, items: [], business: { name: 'x', phone: null, address: null, upi_id: null, warranty_terms: null }, service_completed_at: null } as Bill)
    const user = userEvent.setup()
    const { queryClient } = show('/money?view=bill')
    queryClient.setQueryData(['bills', {}], [])
    await user.click(await screen.findByRole('button', { name: 'Make the bill for Customer 11' }))
    expect(mockMake).toHaveBeenCalledWith(11)
    expect(await screen.findByRole('heading', { name: 'Bill page' })).toBeInTheDocument()
    expect(JSON.parse(screen.getByTestId('where').dataset['state']!)).toEqual({ made: true })
    // Everything that lists or counts bills or jobs was marked out of date: a list nobody is looking at is flagged, and the ones on screen asked again.
    expect(queryClient.getQueryState(['bills', {}])?.isInvalidated).toBe(true)
    expect(mockOverview.mock.calls.length).toBeGreaterThanOrEqual(2)
    expect(mockJobs.mock.calls.length).toBeGreaterThanOrEqual(2)
  })
  it('sends one request even for two presses so quick the screen has not changed between them', async () => {
    mockJobs.mockResolvedValue([job(11)])
    mockMake.mockImplementation(() => new Promise(() => {}))
    show('/money?view=bill')
    const button = await screen.findByRole('button', { name: 'Make the bill for Customer 11' })
    await act(async () => {
      button.click()
      button.click()
    })
    expect(mockMake).toHaveBeenCalledTimes(1)
  })
  it('shows why a bill could not be made, on that job, and keeps the others usable', async () => {
    mockJobs.mockResolvedValue([job(11), job(12)])
    mockMake.mockRejectedValue(new ApiError(409, 'Only a completed job can be invoiced.'))
    const user = userEvent.setup()
    show('/money?view=bill')
    await user.click(await screen.findByRole('button', { name: 'Make the bill for Customer 11' }))
    const row = screen.getAllByRole('listitem')[0]!
    expect(await within(row).findByRole('alert')).toHaveTextContent('Only a completed job can be invoiced.')
    expect(screen.getByRole('button', { name: 'Make the bill for Customer 12' })).toBeEnabled()
  })
  it('says "Every finished job has a bill." when there is nothing to bill', async () => {
    show('/money?view=bill')
    expect(await screen.findByText('Every finished job has a bill.')).toBeInTheDocument()
  })
})

describe('Money: searching, paging and failing', () => {
  it('searches bills by number or customer after a short pause, and says so when nothing matches', async () => {
    mockBills.mockImplementation(async (p) => (p.q ? [] : [bill(1)]))
    const user = userEvent.setup()
    show()
    await screen.findByRole('link', { name: 'INV-00001' })
    await user.type(screen.getByLabelText('Search by bill number or customer'), 'zzz')
    await vi.waitFor(() => expect(lastBills()).toMatchObject({ q: 'zzz', offset: 0 }))
    expect(await screen.findByText('No bills match that search.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear the search' }))
    expect(await screen.findByRole('link', { name: 'INV-00001' })).toBeInTheDocument()
  })
  it('trims what was typed, and asks the server once rather than for every letter', async () => {
    const user = userEvent.setup()
    show()
    await screen.findByText('No unpaid bills. Everything is collected.')
    mockBills.mockClear()
    await user.type(screen.getByLabelText('Search by bill number or customer'), '  mehul  ')
    await vi.waitFor(() => expect(lastBills()).toMatchObject({ q: 'mehul' }))
    expect(mockBills.mock.calls.length).toBeLessThanOrEqual(2)
  })

  it('shows 50 bills at a time and loads the next 50 on request', async () => {
    mockBills.mockResolvedValueOnce(Array.from({ length: BILLS_PAGE_SIZE }, (_, i) => bill(i + 1))).mockResolvedValueOnce([bill(51)])
    const user = userEvent.setup()
    show()
    await screen.findByRole('link', { name: 'INV-00001' })
    expect(screen.getAllByRole('listitem')).toHaveLength(50)
    await user.click(screen.getByRole('button', { name: 'Show more' }))
    expect(await screen.findByRole('link', { name: 'INV-00051' })).toBeInTheDocument()
    expect(lastBills()).toMatchObject({ offset: 50 })
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull()
  })
  it('pages the jobs to bill too', async () => {
    mockJobs.mockResolvedValueOnce(Array.from({ length: JOBS_PAGE_SIZE }, (_, i) => job(i + 1))).mockResolvedValueOnce([job(51)])
    const user = userEvent.setup()
    show('/money?view=bill')
    await screen.findByRole('link', { name: 'Customer 1' })
    await user.click(screen.getByRole('button', { name: 'Show more' }))
    expect(await screen.findByRole('link', { name: 'Customer 51' })).toBeInTheDocument()
    expect(mockJobs).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 50 }))
  })
  it('keeps the list and says why when the next page fails', async () => {
    mockBills.mockResolvedValueOnce(Array.from({ length: BILLS_PAGE_SIZE }, (_, i) => bill(i + 1))).mockRejectedValueOnce(new ApiError(0, "We can't reach the server. Check your internet connection and try again."))
    const user = userEvent.setup()
    show()
    await screen.findByRole('link', { name: 'INV-00001' })
    await user.click(screen.getByRole('button', { name: 'Show more' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/can't reach the server/i)
    expect(screen.getAllByRole('listitem')).toHaveLength(50)
  })
  it('says plainly when it cannot load, and can try again', async () => {
    mockBills.mockRejectedValueOnce(new ApiError(0, "We can't reach the server. Check your internet connection and try again.")).mockResolvedValue([bill(1)])
    const user = userEvent.setup()
    show()
    expect(await screen.findByRole('alert')).toHaveTextContent(/can't reach the server/i)
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('link', { name: 'INV-00001' })).toBeInTheDocument()
  })
  it('does not call a view empty while it is still loading, when the view before it was empty', async () => {
    mockJobs.mockImplementation(() => new Promise(() => {}))
    const user = userEvent.setup()
    show()
    await screen.findByText('No unpaid bills. Everything is collected.')
    await user.click(chip(/To bill/))
    expect(await screen.findByText('Loading…')).toBeInTheDocument()
    expect(screen.queryByText('Every finished job has a bill.')).toBeNull()
    expect(screen.queryByText('No unpaid bills. Everything is collected.')).toBeNull()
  })
  it('does not say "No paid bills yet." while the Paid list is still loading, when the list before it was empty', async () => {
    const user = userEvent.setup()
    show()
    await screen.findByText('No unpaid bills. Everything is collected.') // the list on screen is an empty one
    let release: (rows: BillSummary[]) => void = () => {}
    mockBills.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)))
    await user.click(chip('Paid'))
    expect(await screen.findByText('Loading…')).toBeInTheDocument()
    expect(screen.queryByText('No paid bills yet.')).toBeNull()
    expect(screen.queryByText('No unpaid bills. Everything is collected.')).toBeNull()
    release([bill(4, { status: 'paid', payment_method: 'cash', paid_at: '2026-12-21T12:00:00Z' })])
    expect(await screen.findByRole('link', { name: 'INV-00004' })).toBeInTheDocument()
  })
  it('does not say "No bills match that search." while the search is still loading, when the list before it was empty', async () => {
    const user = userEvent.setup()
    show()
    await screen.findByText('No unpaid bills. Everything is collected.')
    let release: (rows: BillSummary[]) => void = () => {}
    mockBills.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)))
    await user.type(screen.getByLabelText('Search by bill number or customer'), 'mehul')
    expect(await screen.findByText('Loading…')).toBeInTheDocument()
    expect(screen.queryByText('No bills match that search.')).toBeNull()
    release([bill(1)])
    expect(await screen.findByRole('link', { name: 'INV-00001' })).toBeInTheDocument()
  })
  it('shows names as plain text', async () => {
    mockBills.mockResolvedValue([bill(1, { customer_name: '<img src=x onerror="window.__pwned=1">' })])
    show()
    expect(await screen.findByText('<img src=x onerror="window.__pwned=1">')).toBeInTheDocument()
    expect(document.querySelector('img[src="x"]')).toBeNull()
  })
})

describe('who can open Money', () => {
  it('offers the owner a way to technician pay, and offers staff nothing of the kind', async () => {
    const owner = show('/money', 'owner')
    expect(await screen.findByRole('link', { name: 'Technician pay' })).toHaveAttribute('href', '/money/payouts')
    owner.unmount()
    show('/money', 'staff')
    await screen.findByRole('heading', { level: 1, name: 'Money' })
    expect(screen.queryByRole('link', { name: 'Technician pay' })).toBeNull()
  })
  it('is open to staff', async () => {
    mockBills.mockResolvedValue([bill(1)])
    show('/money', 'staff')
    expect(await screen.findByRole('link', { name: 'INV-00001' })).toBeInTheDocument()
  })
  it('is for the office only: a technician is steered to their own page and nothing is asked for', async () => {
    show('/money', 'technician')
    expect(await screen.findByRole('heading', { name: 'Today' })).toBeInTheDocument()
    expect(mockBills).not.toHaveBeenCalled()
    expect(mockJobs).not.toHaveBeenCalled()
  })
})
