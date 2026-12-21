import { act, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { renderApp } from '@/test/renderApp'

import { getCustomer, listCustomerJobs, listWarranties, updateCustomer, type Customer, type JobSummary, type Warranty } from './api'
import { CustomerPage } from './CustomerPage'

vi.mock('./api', async (original) => ({
  ...(await original<typeof import('./api')>()),
  getCustomer: vi.fn(), listWarranties: vi.fn(), listCustomerJobs: vi.fn(), updateCustomer: vi.fn(),
}))
vi.mock('@/features/auth/api', () => ({
  fetchMe: vi.fn().mockResolvedValue({ id: 1, name: 'Asha', role: 'owner', business_id: 3 }),
  login: vi.fn(), logout: vi.fn(), changePassword: vi.fn(),
}))
const mockGet = vi.mocked(getCustomer)
const mockWarranties = vi.mocked(listWarranties)
const mockJobs = vi.mocked(listCustomerJobs)
const mockUpdate = vi.mocked(updateCustomer)

const MEHUL: Customer = {
  id: 7, name: 'Mehul Shah', phone: '9876543210', area: 'Satellite', address: '12 Shyamal Society\nNear the park', notes: 'Prefers mornings',
  whatsapp_opt_out: false, created_at: '2026-12-01T10:00:00Z',
}
const warranty = (over: Partial<Warranty> = {}): Warranty => ({
  customer: { id: 7, name: 'Mehul Shah', phone: '9876543210', area: 'Satellite', address: null }, job_id: 1, completed_at: '2026-01-10',
  service_name: 'Cockroach - drilling', area_sqft: '1200.00', warranty_months: 24, warranty_ends_on: '2028-01-10', days_left: 385, status: 'active', ...over,
})
const job = (id: number, over: Partial<JobSummary> = {}): JobSummary => ({
  id, status: 'completed', scheduled_date: '2026-01-10', customer: { id: 7, name: 'Mehul Shah', phone: '9876543210', area: null }, technician: { id: 3, name: 'Imran Khan' },
  total_amount: '3000.00', customer_confirmed: false, created_at: '2026-01-01T10:00:00Z', ...over,
})

function show(entry: Parameters<typeof renderApp>[1] = '/customers/7') {
  return renderApp(
    <Routes>
      <Route path="/customers" element={<h1>Customer list</h1>} />
      <Route path="/customers/:id" element={<CustomerPage />} />
      <Route path="/customers/:id/edit" element={<h1>Edit page</h1>} />
    </Routes>,
    entry,
  )
}

beforeEach(() => {
  for (const m of [mockGet, mockWarranties, mockJobs, mockUpdate]) m.mockReset()
  mockGet.mockResolvedValue(MEHUL)
  mockWarranties.mockResolvedValue([])
  mockJobs.mockResolvedValue([])
})

describe('the customer page', () => {
  it('shows the details, with a call link, and a way to edit and go back', async () => {
    show()
    expect(await screen.findByRole('heading', { level: 1, name: 'Mehul Shah' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Call Mehul Shah on 9876543210' })).toHaveAttribute('href', 'tel:9876543210')
    expect(screen.getByText('Satellite')).toBeInTheDocument()
    expect(screen.getByText(/12 Shyamal Society/)).toBeInTheDocument()
    expect(screen.getByText('Prefers mornings')).toBeInTheDocument()
    expect(screen.getByText(/Private notes \(only the office sees these\)/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Edit' })).toHaveAttribute('href', '/customers/7/edit')
    expect(screen.getByRole('link', { name: 'New job' })).toHaveAttribute('href', '/jobs/new?customer=7')
    expect(screen.getByRole('link', { name: 'Customers' })).toHaveAttribute('href', '/customers')
    expect(document.title).toBe('Mehul Shah · Pest Control')
  })

  it('shows a dash for what has not been filled in', async () => {
    mockGet.mockResolvedValue({ ...MEHUL, area: null, address: null, notes: null })
    show()
    await screen.findByRole('heading', { level: 1, name: 'Mehul Shah' })
    expect(screen.getAllByText('—')).toHaveLength(3)
  })

  it('shows hostile text as plain text', async () => {
    mockGet.mockResolvedValue({ ...MEHUL, name: '<img src=x onerror="window.__pwned=1">', notes: '<script>window.__pwned=2</script>', phone: 'javascript:alert(1)' })
    show()
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('<img src=x onerror="window.__pwned=1">')
    expect(screen.getByText('<script>window.__pwned=2</script>')).toBeInTheDocument()
    expect(document.querySelector('img, script')).toBeNull()
    expect(screen.queryByRole('link', { name: /^Call/ })).toBeNull() // not a plain number: no call link
  })

  it.each(['abc', '0', '-1', '1e5', '1.5', '007', '99999999999999999999', '%20', ''])('never asks the server about the address /customers/%j', async (raw) => {
    show(`/customers/${raw || ' '}`)
    expect(await screen.findByRole('heading', { name: 'Customer not found' })).toBeInTheDocument()
    expect(mockGet).not.toHaveBeenCalled()
  })

  it('says "not found" the same way for a customer that is missing or belongs to someone else (the server says 404 for both)', async () => {
    mockGet.mockImplementation(() => Promise.reject(new ApiError(404, 'Customer not found.')))
    show()
    expect(await screen.findByRole('heading', { name: 'Customer not found' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to customers' })).toHaveAttribute('href', '/customers')
  })

  it('says plainly when it cannot load, and can try again', async () => {
    mockGet.mockImplementationOnce(() => Promise.reject(new ApiError(0, "We can't reach the server. Check your internet connection and try again.")))
    const user = userEvent.setup()
    show()
    expect(await screen.findByRole('alert')).toHaveTextContent(/can't reach the server/i)
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Mehul Shah' })).toBeInTheDocument()
  })

  it('shows "Saved." once after an edit, then clears it from the history', async () => {
    show({ pathname: '/customers/7', state: { saved: true } } as never)
    expect(await screen.findByText('Saved.')).toBeInTheDocument()
    await vi.waitFor(() => expect(JSON.parse(screen.getByTestId('where').dataset['state']!)).toBeNull())
    expect(screen.getByText('Saved.')).toBeInTheDocument()
  })
})

describe('a customer whose details were erased', () => {
  const ERASED: Customer = { ...MEHUL, name: 'Erased customer #7', phone: '', area: null, address: null, notes: null, whatsapp_opt_out: true }

  it('says so, and offers no Edit and no WhatsApp button (they could not work)', async () => {
    mockGet.mockResolvedValue(ERASED)
    show()
    expect(await screen.findByRole('heading', { level: 1, name: 'Erased customer #7' })).toBeInTheDocument()
    expect(screen.getByRole('note')).toHaveTextContent(/erased at their request. Their jobs and bills are kept/)
    expect(screen.queryByRole('link', { name: 'Edit' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'New job' })).toBeNull() // a job cannot be given to someone whose details were erased
    expect(screen.queryByText('WhatsApp messages')).toBeNull()
    expect(screen.queryByRole('link', { name: /^Call/ })).toBeNull()
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(4) // phone, area, address, notes
  })

  it('still shows what was kept: their jobs', async () => {
    mockGet.mockResolvedValue(ERASED)
    mockJobs.mockResolvedValue([job(1)])
    show()
    const section = within(await screen.findByRole('region', { name: 'Visits' }))
    expect(await section.findByText('10 Jan 2026')).toBeInTheDocument()
  })
})

describe('WhatsApp messages', () => {
  it('records that the customer said STOP, says what that did, and offers the way back', async () => {
    mockUpdate.mockResolvedValue({ ...MEHUL, whatsapp_opt_out: true })
    const user = userEvent.setup()
    const { queryClient } = show()
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
    expect(await screen.findByText('This customer can be sent WhatsApp reminders.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Stop WhatsApp messages' }))
    expect(mockUpdate).toHaveBeenCalledWith(7, { whatsapp_opt_out: true })
    expect(await screen.findByText(/now off for this customer. Anything waiting for them was skipped/)).toBeInTheDocument()
    expect(screen.getByText('This customer said STOP, so no WhatsApp messages are sent to them.')).toBeInTheDocument()
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['customers'] })

    mockUpdate.mockResolvedValue({ ...MEHUL, whatsapp_opt_out: false })
    await user.click(screen.getByRole('button', { name: 'Allow WhatsApp messages again' }))
    expect(mockUpdate).toHaveBeenLastCalledWith(7, { whatsapp_opt_out: false })
    expect(await screen.findByText('WhatsApp messages are on again for this customer.')).toBeInTheDocument()
  })

  it('starts in the right state for a customer who already said STOP', async () => {
    mockGet.mockResolvedValue({ ...MEHUL, whatsapp_opt_out: true })
    show()
    expect(await screen.findByRole('button', { name: 'Allow WhatsApp messages again' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Stop WhatsApp messages' })).toBeNull()
  })

  it('keeps the old state and says so if it could not be saved', async () => {
    mockUpdate.mockImplementation(() => Promise.reject(new ApiError(0, "We can't reach the server. Check your internet connection and try again.")))
    const user = userEvent.setup()
    show()
    await user.click(await screen.findByRole('button', { name: 'Stop WhatsApp messages' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/can't reach the server/i)
    expect(screen.getByText('This customer can be sent WhatsApp reminders.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Stop WhatsApp messages' })).toBeEnabled()
  })

  it('cannot be pressed twice while it is saving', async () => {
    let finish!: () => void
    mockUpdate.mockReturnValue(new Promise((resolve) => (finish = () => resolve({ ...MEHUL, whatsapp_opt_out: true }))))
    const user = userEvent.setup()
    show()
    await user.click(await screen.findByRole('button', { name: 'Stop WhatsApp messages' }))
    const working = await screen.findByRole('button', { name: 'Saving…' })
    expect(working).toBeDisabled()
    await user.click(working)
    expect(mockUpdate).toHaveBeenCalledTimes(1)
    await act(async () => finish())
  })

  it('shows nothing of its own when the session has ended', async () => {
    mockUpdate.mockImplementation(() => Promise.reject(new ApiError(401, 'Not authenticated.')))
    const user = userEvent.setup()
    show()
    await user.click(await screen.findByRole('button', { name: 'Stop WhatsApp messages' }))
    await act(async () => undefined)
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('warranties', () => {
  it('lists each warranty with its state, end date and time left', async () => {
    mockWarranties.mockResolvedValue([
      warranty(),
      warranty({ job_id: 2, service_name: 'Termite - drilling', status: 'expiring', days_left: 12, warranty_ends_on: '2027-01-05', warranty_months: 36 }),
      warranty({ job_id: 3, service_name: 'Rodent', status: 'expired', days_left: -30, warranty_ends_on: '2026-11-21', warranty_months: 6 }),
    ])
    show()
    const section = within(await screen.findByRole('region', { name: 'Warranties' }))
    expect(await section.findByText('Cockroach - drilling')).toBeInTheDocument()
    const rows = section.getAllByRole('listitem')
    expect(rows[0]).toHaveTextContent('Active')
    expect(rows[0]).toHaveTextContent('Ends 10 Jan 2028 · 385 days left')
    expect(rows[0]).toHaveTextContent('24 months warranty')
    expect(rows[1]).toHaveTextContent('Ending soon')
    expect(rows[1]).toHaveTextContent('Ends 5 Jan 2027 · 12 days left')
    expect(rows[2]).toHaveTextContent('Ended')
    expect(rows[2]).toHaveTextContent('ended 30 days ago')
    expect(mockWarranties).toHaveBeenCalledWith(7, expect.any(AbortSignal))
  })

  it('says when there are none', async () => {
    show()
    expect(await screen.findByText(/No warranties yet/)).toBeInTheDocument()
  })

  it('if the history cannot load, the details stay, and it can try again on its own', async () => {
    mockWarranties.mockImplementationOnce(() => Promise.reject(new ApiError(0, "We can't reach the server. Check your internet connection and try again.")))
    const user = userEvent.setup()
    show()
    const section = within(await screen.findByRole('region', { name: 'Warranties' }))
    expect(await section.findByRole('alert')).toHaveTextContent(/can't reach the server/i)
    expect(screen.getByRole('heading', { level: 1, name: 'Mehul Shah' })).toBeInTheDocument() // the details are still there
    mockWarranties.mockResolvedValue([warranty()])
    await user.click(section.getByRole('button', { name: 'Try again' }))
    expect(await section.findByText('Cockroach - drilling')).toBeInTheDocument()
  })
})

describe('visits', () => {
  it('lists visits newest first, with a quote (no date yet) at the top', async () => {
    mockJobs.mockResolvedValue([
      job(1, { scheduled_date: '2026-01-10' }),
      job(2, { scheduled_date: null, status: 'quoted', technician: null, total_amount: '1500.50' }),
      job(3, { scheduled_date: '2027-02-01', status: 'scheduled', customer_confirmed: true, total_amount: '123456.00' }),
    ])
    show()
    const section = within(await screen.findByRole('region', { name: 'Visits' }))
    const rows = await section.findAllByRole('listitem')
    expect(rows[0]).toHaveTextContent('Not scheduled yet')
    expect(rows[0]).toHaveTextContent('Quote')
    expect(rows[0]).toHaveTextContent('₹1,500.50 · No technician yet')
    expect(rows[1]).toHaveTextContent('1 Feb 2027')
    expect(rows[1]).toHaveTextContent('Scheduled')
    expect(rows[1]).toHaveTextContent('₹1,23,456.00 · Imran Khan')
    expect(rows[1]).toHaveTextContent('Customer confirmed')
    expect(rows[2]).toHaveTextContent('10 Jan 2026')
    expect(rows[2]).toHaveTextContent('Done')
    expect(rows[2]).not.toHaveTextContent('Customer confirmed')
    expect(mockJobs).toHaveBeenCalledWith(7, expect.any(AbortSignal))
  })

  it('says when there are none', async () => {
    show()
    expect(await screen.findByText(/No visits yet/)).toBeInTheDocument()
  })
})
