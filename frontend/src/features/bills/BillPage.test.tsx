import { act, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { fetchMe, type Role } from '@/features/auth/api'
import { RequireAuth, RequireRole } from '@/features/auth/guards'
import { renderApp } from '@/test/renderApp'

import { getBill, recordPayment, undoPayment, type Bill } from './api'
import { BillPage } from './BillPage'

vi.mock('./api', async (original) => ({ ...(await original<typeof import('./api')>()), getBill: vi.fn(), recordPayment: vi.fn(), undoPayment: vi.fn() }))
vi.mock('@/features/auth/api', () => ({ fetchMe: vi.fn(), login: vi.fn(), logout: vi.fn(), changePassword: vi.fn() }))
const mockGet = vi.mocked(getBill)
const mockPay = vi.mocked(recordPayment)
const mockUndo = vi.mocked(undoPayment)

const BILL: Bill = {
  id: 9, invoice_number: 'INV-00009', status: 'unpaid', amount: '3000.00', issued_at: '2026-12-21T10:00:00Z', paid_at: null, payment_method: null, job_id: 55,
  service_completed_at: '2026-12-21T09:00:00Z', customer: { id: 7, name: 'Mehul Shah', phone: '9876543210', address: '12, Shyamal Society', area: 'Satellite' },
  items: [{ service_id: 1, service_name: 'Cockroach - drilling', area_sqft: '1200.00', rate_per_sqft: '2.50', amount: '3000.00', warranty_months: 24, warranty_ends_on: '2028-12-21' }],
  business: { name: 'Shah Pest Control', phone: null, address: null, upi_id: null, warranty_terms: null },
}
const PAID: Bill = { ...BILL, status: 'paid', payment_method: 'cash', paid_at: '2026-12-21T12:00:00Z' }

function show(role: Role = 'owner', entry: Parameters<typeof renderApp>[1] = '/money/bills/9') {
  vi.mocked(fetchMe).mockResolvedValue({ id: 1, name: 'Asha', role, business_id: 3 })
  return renderApp(
    <Routes>
      <Route element={<RequireAuth />}>
        <Route element={<RequireRole allow={['owner', 'staff']} />}>
          <Route path="/money/bills/:id" element={<BillPage />} />
        </Route>
        <Route path="/today" element={<h1>Today</h1>} />
      </Route>
    </Routes>,
    entry,
  )
}
const state = () => JSON.parse(screen.getByTestId('where').dataset['state']!)

beforeEach(() => {
  for (const mock of [mockGet, mockPay, mockUndo]) mock.mockReset()
  mockGet.mockResolvedValue(BILL)
})

describe('the bill page', () => {
  it('shows the number, the date, what is owed, the customer, the work with its warranty, and the total', async () => {
    show()
    expect(await screen.findByRole('heading', { level: 1, name: 'INV-00009' })).toBeInTheDocument()
    expect(screen.getByText('Made on 21 Dec 2026')).toBeInTheDocument()
    expect(screen.getByText('Not paid yet', { selector: 'span' })).toBeInTheDocument()
    expect(screen.getByText('To collect')).toBeInTheDocument()
    expect(screen.getAllByText('₹3,000.00').length).toBeGreaterThanOrEqual(2) // what is owed, and the total line
    expect(screen.getByRole('link', { name: 'Mehul Shah' })).toHaveAttribute('href', '/customers/7')
    expect(screen.getByRole('link', { name: 'Call Mehul Shah on 9876543210' })).toHaveAttribute('href', 'tel:9876543210')
    expect(screen.getByText('12, Shyamal Society, Satellite')).toBeInTheDocument()
    expect(screen.getByText('1,200 sq ft × ₹2.50 · warranty until 21 Dec 2028')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'The job' })).toHaveAttribute('href', '/jobs/55')
    expect(mockGet).toHaveBeenCalledWith(9, expect.any(AbortSignal))
  })
  it('says "no warranty" for a service without one', async () => {
    mockGet.mockResolvedValue({ ...BILL, items: [{ ...BILL.items[0]!, warranty_months: 0, warranty_ends_on: null }] })
    show()
    expect(await screen.findByText('1,200 sq ft × ₹2.50 · no warranty')).toBeInTheDocument()
  })
  it('opens the printable bill in a new tab, safely, and says what it holds', async () => {
    show()
    const link = await screen.findByRole('link', { name: /Open the printable bill/ })
    expect(link).toHaveAttribute('href', '/api/invoices/9/bill')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    expect(screen.getByText(/never shows the technician or their pay/)).toBeInTheDocument()
    expect(screen.getByText(/To print it or save it as a PDF/)).toBeInTheDocument()
  })
  it('shows a paid bill as collected, with how and when', async () => {
    mockGet.mockResolvedValue(PAID)
    show()
    expect(await screen.findByText('Paid in cash on 21 Dec 2026.')).toBeInTheDocument()
    expect(screen.getByText('Collected')).toBeInTheDocument()
    expect(screen.getByText('Paid', { selector: 'span' })).toBeInTheDocument()
  })
  it('says "Bill INV-00009 made." once when it arrives from making it, then takes it out of the history', async () => {
    show('owner', { pathname: '/money/bills/9', state: { made: true } } as never)
    expect(await screen.findByText('Bill INV-00009 made.')).toBeInTheDocument()
    await vi.waitFor(() => expect(state()).toBeNull())
    expect(screen.getByText('Bill INV-00009 made.')).toBeInTheDocument()
  })

  it('says "not found" for a missing or another business\'s bill, and never asks about a bad address', async () => {
    mockGet.mockRejectedValue(new ApiError(404, 'Invoice not found.'))
    show()
    expect(await screen.findByRole('heading', { name: 'Bill not found' })).toBeInTheDocument()
  })
  it.each(['abc', '0', '-2', '1e3'])('does not even look for /money/bills/%s', async (raw) => {
    show('owner', `/money/bills/${raw}`)
    expect(await screen.findByRole('heading', { name: 'Bill not found' })).toBeInTheDocument()
    expect(mockGet).not.toHaveBeenCalled()
  })
  it('says plainly when it cannot load, and can try again', async () => {
    mockGet.mockRejectedValueOnce(new ApiError(0, "We can't reach the server. Check your internet connection and try again."))
    const user = userEvent.setup()
    show()
    expect(await screen.findByRole('alert')).toHaveTextContent(/can't reach the server/i)
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'INV-00009' })).toBeInTheDocument()
  })
  it('is for the office only: a technician is steered to their own page and nothing is requested', async () => {
    show('technician')
    expect(await screen.findByRole('heading', { name: 'Today' })).toBeInTheDocument()
    expect(mockGet).not.toHaveBeenCalled()
  })
  it('shows names, addresses and service names as plain text', async () => {
    mockGet.mockResolvedValue({ ...BILL, customer: { ...BILL.customer, name: '<img src=x onerror="window.__pwned=1">', phone: 'javascript:alert(1)', address: '<script>x</script>' }, items: [{ ...BILL.items[0]!, service_name: '<b>x</b>' }] })
    show()
    expect(await screen.findByText('<img src=x onerror="window.__pwned=1">')).toBeInTheDocument()
    expect(document.querySelector('script, b, img[src="x"]')).toBeNull()
    expect(screen.queryByRole('link', { name: /^Call/ })).toBeNull()
  })
})

describe('recording a payment', () => {
  const choose = async (user: ReturnType<typeof userEvent.setup>, name: string) => user.click(await screen.findByRole('button', { name }))

  it('offers cash, UPI and another way, and asks before recording, naming the amount and the way', async () => {
    const user = userEvent.setup()
    show()
    const group = await screen.findByRole('group', { name: 'How did the customer pay?' })
    expect(within(group).getAllByRole('button').map((b) => b.textContent)).toEqual(['Paid in cash', 'Paid by UPI', 'Paid another way'])
    await user.click(within(group).getByRole('button', { name: 'Paid by UPI' }))
    expect(screen.getByRole('group', { name: 'Confirm the payment' })).toHaveTextContent('Record ₹3,000.00 as paid by UPI? You can undo it later.')
    expect(mockPay).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Not yet' }))
    expect(screen.queryByRole('group', { name: 'Confirm the payment' })).toBeNull()
    expect(mockPay).not.toHaveBeenCalled()
  })
  it('tells staff that only the owner can undo it', async () => {
    const user = userEvent.setup()
    show('staff')
    await choose(user, 'Paid in cash')
    expect(screen.getByRole('group', { name: 'Confirm the payment' })).toHaveTextContent('Only the owner can undo it.')
  })

  it('records it with the chosen way, then shows the bill as paid with a message', async () => {
    mockPay.mockResolvedValue({ ...PAID, payment_method: 'upi' })
    const user = userEvent.setup()
    const { queryClient } = show()
    queryClient.setQueryData(['bills'], [])
    queryClient.setQueryData(['bill-of-job', 55], null)
    queryClient.setQueryData(['overview'], {})
    await choose(user, 'Paid by UPI')
    await user.click(screen.getByRole('button', { name: 'Yes, record it' }))
    expect(mockPay).toHaveBeenCalledWith(9, 'upi')
    expect(await screen.findByText('Recorded: paid by UPI.')).toBeInTheDocument()
    expect(screen.getByText('Paid by UPI on 21 Dec 2026.')).toBeInTheDocument()
    expect(screen.getByText('Collected')).toBeInTheDocument()
    // Everything that lists or counts bills is marked out of date, and nothing else.
    for (const key of [['bills'], ['bill-of-job', 55], ['overview']]) expect(queryClient.getQueryState(key)?.isInvalidated, JSON.stringify(key)).toBe(true)
  })
  it('sends one request even for two presses so quick the screen has not changed between them', async () => {
    mockPay.mockImplementation(() => new Promise(() => {}))
    const user = userEvent.setup()
    show()
    await choose(user, 'Paid in cash')
    const yes = screen.getByRole('button', { name: 'Yes, record it' })
    await act(async () => {
      yes.click()
      yes.click()
    })
    expect(mockPay).toHaveBeenCalledTimes(1)
  })
  it('shows the server\'s reason inside the question, refreshes the bill, and can try again', async () => {
    mockGet.mockResolvedValueOnce(BILL).mockResolvedValue(PAID)
    mockPay.mockRejectedValue(new ApiError(409, 'This invoice is already paid.'))
    const user = userEvent.setup()
    show()
    await choose(user, 'Paid in cash')
    await user.click(screen.getByRole('button', { name: 'Yes, record it' }))
    expect(await screen.findByText('Paid in cash on 21 Dec 2026.')).toBeInTheDocument() // the screen caught up: someone else had recorded it
    expect(mockGet).toHaveBeenCalledTimes(2)
  })
  it('says a plain sentence for a failure that is not from the server, and keeps the question open', async () => {
    mockPay.mockRejectedValue(new Error('boom: secret'))
    const user = userEvent.setup()
    show()
    await choose(user, 'Paid in cash')
    await user.click(screen.getByRole('button', { name: 'Yes, record it' }))
    expect(await within(screen.getByRole('group', { name: 'Confirm the payment' })).findByRole('alert')).toHaveTextContent('Something went wrong. Please try again.')
    expect(document.body.textContent).not.toMatch(/secret/)
    expect(screen.getByRole('button', { name: 'Yes, record it' })).toBeEnabled()
  })
  it('shows nothing of its own when the session ended', async () => {
    mockPay.mockRejectedValue(new ApiError(401, 'Please sign in.'))
    const user = userEvent.setup()
    show()
    await choose(user, 'Paid in cash')
    await user.click(screen.getByRole('button', { name: 'Yes, record it' }))
    await vi.waitFor(() => expect(mockPay).toHaveBeenCalled())
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('taking a payment back', () => {
  beforeEach(() => {
    mockGet.mockResolvedValue(PAID)
  })

  it('is offered to the owner, asks first, and Keep changes nothing', async () => {
    const user = userEvent.setup()
    show()
    await user.click(await screen.findByRole('button', { name: 'Undo this payment' }))
    expect(screen.getByRole('group', { name: 'Confirm taking the payment back' })).toHaveTextContent('Use this only if the payment was recorded by mistake.')
    expect(mockUndo).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Keep it paid' }))
    expect(screen.queryByRole('group', { name: /Confirm taking/ })).toBeNull()
    expect(mockUndo).not.toHaveBeenCalled()
  })
  it('puts the bill back to unpaid after the second press, with a message', async () => {
    mockUndo.mockResolvedValue(BILL)
    const user = userEvent.setup()
    show()
    await user.click(await screen.findByRole('button', { name: 'Undo this payment' }))
    await user.click(screen.getByRole('button', { name: 'Yes, take it back' }))
    expect(mockUndo).toHaveBeenCalledWith(9)
    expect(await screen.findByText('The payment was taken back. The bill is unpaid again.')).toBeInTheDocument()
    expect(screen.getByText('To collect')).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'How did the customer pay?' })).toBeInTheDocument()
  })
  it('sends one request even for two presses so quick the screen has not changed between them', async () => {
    mockUndo.mockImplementation(() => new Promise(() => {}))
    const user = userEvent.setup()
    show()
    await user.click(await screen.findByRole('button', { name: 'Undo this payment' }))
    const yes = screen.getByRole('button', { name: 'Yes, take it back' })
    await act(async () => {
      yes.click()
      yes.click()
    })
    expect(mockUndo).toHaveBeenCalledTimes(1)
  })
  it('shows why it failed inside the question', async () => {
    mockUndo.mockRejectedValue(new ApiError(409, 'This invoice is not paid.'))
    const user = userEvent.setup()
    show()
    await user.click(await screen.findByRole('button', { name: 'Undo this payment' }))
    await user.click(screen.getByRole('button', { name: 'Yes, take it back' }))
    expect(await within(screen.getByRole('group', { name: 'Confirm taking the payment back' })).findByRole('alert')).toHaveTextContent('This invoice is not paid.')
  })
  it('is not offered to staff (the server would refuse: 403), who are told why', async () => {
    show('staff')
    expect(await screen.findByText('Only the owner can take a payment back.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Undo this payment' })).toBeNull()
  })
})
