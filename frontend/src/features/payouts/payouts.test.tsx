import { act, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { fetchMe, type Role } from '@/features/auth/api'
import { RequireAuth, RequireRole } from '@/features/auth/guards'
import { renderApp } from '@/test/renderApp'

import { correctPay, getReceipt, HISTORY_PAGE_SIZE, listOwed, listReceipts, listUnpaidJobs, payTechnician, voidReceipt, type PayoutDetail, type PayoutJob, type PayoutRow, type TechnicianSummary } from './api'
import { PayoutsPage } from './PayoutsPage'
import { ReceiptPage } from './ReceiptPage'
import { TechnicianPayPage } from './TechnicianPayPage'

vi.mock('./api', async (original) => ({ ...(await original<typeof import('./api')>()), listOwed: vi.fn(), listUnpaidJobs: vi.fn(), payTechnician: vi.fn(), listReceipts: vi.fn(), getReceipt: vi.fn(), voidReceipt: vi.fn(), correctPay: vi.fn() }))
vi.mock('@/features/auth/api', () => ({ fetchMe: vi.fn(), login: vi.fn(), logout: vi.fn(), changePassword: vi.fn() }))
const mockOwed = vi.mocked(listOwed)
const mockJobs = vi.mocked(listUnpaidJobs)
const mockPay = vi.mocked(payTechnician)
const mockReceipts = vi.mocked(listReceipts)
const mockReceipt = vi.mocked(getReceipt)
const mockVoid = vi.mocked(voidReceipt)
const mockCorrect = vi.mocked(correctPay)

const tech = (id: number, over: Partial<TechnicianSummary> = {}): TechnicianSummary => ({ technician_id: id, name: `Tech ${id}`, is_active: true, unpaid_jobs: 2, unpaid_total: '300.00', paid_jobs: 5, paid_total: '750.00', unpaid_jobs_with_no_pay_set: 0, ...over })
const job = (id: number, over: Partial<PayoutJob> = {}): PayoutJob => ({ job_id: id, completed_at: '2026-12-20T10:00:00Z', customer_name: `Customer ${id}`, technician_cut: '150.00', technician_paid_at: null, ...over })
const row = (id: number, over: Partial<PayoutRow> = {}): PayoutRow => ({ payout_id: id, receipt_number: `PAY-${String(id).padStart(5, '0')}`, technician_id: 3, technician_name: 'Tech 3', jobs: 2, total: '300.00', paid_at: '2026-12-21T12:00:00Z', voided_at: null, ...over })
const detail = (id: number, over: Partial<PayoutDetail> = {}): PayoutDetail => ({
  ...row(id), paid_by_name: 'Asha Patel', voided_by_name: null, business: { name: 'Shah Pest Control', phone: null, address: null, upi_id: null, warranty_terms: null },
  items: [{ job_id: 11, customer_name: 'Customer 11', completed_at: '2026-12-20T10:00:00Z', amount: '150.00' }, { job_id: 12, customer_name: 'Customer 12', completed_at: '2026-12-20T11:00:00Z', amount: '150.00' }], ...over,
})

function show(entry: Parameters<typeof renderApp>[1], role: Role = 'owner') {
  vi.mocked(fetchMe).mockResolvedValue({ id: 1, name: 'Asha', role, business_id: 3 })
  return renderApp(
    <Routes>
      <Route element={<RequireAuth />}>
        <Route element={<RequireRole allow={['owner']} />}>
          <Route path="/money/payouts" element={<PayoutsPage />} />
          <Route path="/money/payouts/technicians/:id" element={<TechnicianPayPage />} />
          <Route path="/money/payouts/:id" element={<ReceiptPage />} />
        </Route>
        <Route path="/" element={<h1>Office home</h1>} />
        <Route path="/today" element={<h1>Office home</h1>} />
        <Route path="/money" element={<h1>Money page</h1>} />
      </Route>
    </Routes>,
    entry,
  )
}
const state = () => JSON.parse(screen.getByTestId('where').dataset['state']!)

beforeEach(() => {
  for (const mock of [mockOwed, mockJobs, mockPay, mockReceipts, mockReceipt, mockVoid, mockCorrect]) mock.mockReset()
  mockOwed.mockResolvedValue([tech(3)])
  mockJobs.mockResolvedValue([job(11), job(12)])
  mockReceipts.mockResolvedValue([])
})

describe('technician pay: who is owed', () => {
  it('lists each technician with what is owed, what was paid so far, and opens the ones that are owed', async () => {
    mockOwed.mockResolvedValue([tech(3), tech(4, { unpaid_jobs: 0, unpaid_total: '0.00', paid_total: '0.00', paid_jobs: 0 })])
    show('/money/payouts')
    expect(await screen.findByRole('link', { name: 'Tech 3' })).toHaveAttribute('href', '/money/payouts/technicians/3')
    expect(screen.getByText(/owed for 2 finished jobs/)).toHaveTextContent('₹300.00 owed for 2 finished jobs')
    expect(screen.getByText('Paid so far ₹750.00 for 5 jobs')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Tech 4' })).toBeNull() // nothing to pay: no link
    expect(screen.getByText('Nothing owed')).toBeInTheDocument()
    expect(screen.getByText('₹300.00 owed in all')).toBeInTheDocument()
  })
  it('says "Nothing owed right now." when no one is owed, and marks a switched-off technician', async () => {
    mockOwed.mockResolvedValue([tech(3, { unpaid_jobs: 0, unpaid_total: '0.00', is_active: false })])
    show('/money/payouts')
    expect(await screen.findByText('Nothing owed right now.')).toBeInTheDocument()
    expect(screen.getByText('Switched off')).toBeInTheDocument()
  })
  it('warns about jobs with no pay set', async () => {
    mockOwed.mockResolvedValue([tech(3, { unpaid_jobs_with_no_pay_set: 1 })])
    show('/money/payouts')
    expect(await screen.findByText('1 job has no pay set (₹0.00)')).toBeInTheDocument()
  })
  it('says when there are no technicians at all', async () => {
    mockOwed.mockResolvedValue([])
    show('/money/payouts')
    expect(await screen.findByText(/No technicians yet/)).toBeInTheDocument()
  })
  it('adds up what is owed exactly', async () => {
    mockOwed.mockResolvedValue([tech(3, { unpaid_total: '0.10' }), tech(4, { unpaid_total: '0.20' })])
    show('/money/payouts')
    expect(await screen.findByText('₹0.30 owed in all')).toBeInTheDocument()
  })
  it('shows names as plain text', async () => {
    mockOwed.mockResolvedValue([tech(3, { name: '<img src=x onerror="window.__pwned=1">' })])
    show('/money/payouts')
    expect(await screen.findByText('<img src=x onerror="window.__pwned=1">')).toBeInTheDocument()
    expect(document.querySelector('img[src="x"]')).toBeNull()
  })

  it('lists the receipts, newest first as the server sends them, with paid or voided', async () => {
    mockReceipts.mockResolvedValue([row(2, { voided_at: '2026-12-21T13:00:00Z' }), row(1)])
    show('/money/payouts')
    expect(await screen.findByRole('link', { name: 'PAY-00002' })).toHaveAttribute('href', '/money/payouts/2')
    const items = screen.getAllByRole('listitem')
    const receipt2 = items.find((i) => within(i).queryByText('PAY-00002'))!
    expect(within(receipt2).getByText('Voided')).toBeInTheDocument()
    expect(receipt2).toHaveTextContent('₹300.00 for 2 jobs · 21 Dec 2026')
  })
  it('says there are no receipts yet', async () => {
    show('/money/payouts')
    expect(await screen.findByText('No receipts yet. Paying a technician makes one.')).toBeInTheDocument()
  })
  it('shows 50 receipts at a time and loads the next 50', async () => {
    mockReceipts.mockResolvedValueOnce(Array.from({ length: HISTORY_PAGE_SIZE }, (_, i) => row(i + 1))).mockResolvedValueOnce([row(51)])
    const user = userEvent.setup()
    show('/money/payouts')
    await screen.findByRole('link', { name: 'PAY-00001' })
    await user.click(screen.getByRole('button', { name: 'Show more' }))
    expect(await screen.findByRole('link', { name: 'PAY-00051' })).toBeInTheDocument()
    expect(mockReceipts).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 50 }))
  })
  it('says plainly when each list cannot load, and can try again', async () => {
    mockOwed.mockRejectedValueOnce(new ApiError(0, "We can't reach the server. Check your internet connection and try again.")).mockResolvedValue([tech(3)])
    const user = userEvent.setup()
    show('/money/payouts')
    expect(await screen.findByRole('alert')).toHaveTextContent(/can't reach the server/i)
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('link', { name: 'Tech 3' })).toBeInTheDocument()
  })
  it.each(['staff', 'technician'] as const)('is for the owner only: %s is steered away and nothing is asked for', async (role) => {
    show('/money/payouts', role)
    expect(await screen.findByRole('heading', { name: 'Office home' })).toBeInTheDocument()
    expect(mockOwed).not.toHaveBeenCalled()
    expect(mockReceipts).not.toHaveBeenCalled()
  })
})

describe('paying a technician', () => {
  const pageUrl = '/money/payouts/technicians/3'

  it("shows the technician's unpaid jobs, all ticked, with the exact total", async () => {
    show(pageUrl)
    expect(await screen.findByRole('heading', { level: 1, name: 'Tech 3' })).toBeInTheDocument()
    expect(screen.getByText('2 finished jobs not paid yet')).toBeInTheDocument()
    expect(screen.getAllByRole('checkbox')).toHaveLength(2)
    for (const box of screen.getAllByRole('checkbox')) expect(box).toBeChecked()
    expect(screen.getByRole('status')).toHaveTextContent('₹300.00 for 2 jobs')
    expect(screen.getByRole('button', { name: 'Pay ₹300.00' })).toBeEnabled()
    expect(mockJobs).toHaveBeenCalledWith(3, expect.any(AbortSignal))
  })
  it('recalculates the total as jobs are unticked, and can tick all or none', async () => {
    const user = userEvent.setup()
    show(pageUrl)
    await user.click(await screen.findByRole('checkbox', { name: /Customer 11/ }))
    expect(screen.getByRole('status')).toHaveTextContent('₹150.00 for 1 job')
    expect(screen.getByRole('button', { name: 'Pay ₹150.00' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Tick none' }))
    expect(screen.getByRole('status')).toHaveTextContent('No jobs ticked.')
    expect(screen.getByRole('button', { name: 'Pay' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Tick all' }))
    expect(screen.getByRole('status')).toHaveTextContent('₹300.00 for 2 jobs')
  })
  it('adds amounts exactly, to the paisa', async () => {
    mockJobs.mockResolvedValue([job(11, { technician_cut: '0.10' }), job(12, { technician_cut: '0.20' })])
    show(pageUrl)
    expect(await screen.findByText('for 2 jobs', { exact: false })).toHaveTextContent('₹0.30 for 2 jobs')
  })

  it('asks first, naming the technician, the amount and the number of jobs, and Not yet changes nothing', async () => {
    const user = userEvent.setup()
    show(pageUrl)
    await user.click(await screen.findByRole('button', { name: 'Pay ₹300.00' }))
    expect(screen.getByRole('group', { name: 'Confirm the payment' })).toHaveTextContent('Pay Tech 3 ₹300.00 for 2 jobs? This makes a numbered receipt. If it was a mistake, you can void the receipt.')
    expect(mockPay).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Not yet' }))
    expect(screen.queryByRole('group', { name: 'Confirm the payment' })).toBeNull()
    expect(mockPay).not.toHaveBeenCalled()
  })
  it('pays exactly the ticked jobs, sends the total it showed as a safety check, and opens the receipt', async () => {
    mockPay.mockResolvedValue({ payout_id: 7, receipt_number: 'PAY-00007', technician_id: 3, jobs: 1, total: '150.00' })
    const user = userEvent.setup()
    const { queryClient } = show(pageUrl)
    queryClient.setQueryData(['payouts', 'history'], [])
    await user.click(await screen.findByRole('checkbox', { name: /Customer 11/ })) // leave this one out
    await user.click(screen.getByRole('button', { name: 'Pay ₹150.00' }))
    await user.click(screen.getByRole('button', { name: 'Yes, pay' }))
    expect(mockPay).toHaveBeenCalledWith(3, [12], '150.00')
    await vi.waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/money/payouts/7'))
    expect(state()).toEqual({ paid: true })
    expect(queryClient.getQueryState(['payouts', 'history'])?.isInvalidated).toBe(true)
  })
  it('sends one request even for two presses so quick the screen has not changed between them', async () => {
    mockPay.mockImplementation(() => new Promise(() => {}))
    const user = userEvent.setup()
    show(pageUrl)
    await user.click(await screen.findByRole('button', { name: 'Pay ₹300.00' }))
    const yes = screen.getByRole('button', { name: 'Yes, pay' })
    await act(async () => {
      yes.click()
      yes.click()
    })
    expect(mockPay).toHaveBeenCalledTimes(1)
  })
  it('when the server says the jobs changed meanwhile, shows its reason, closes the question and looks again', async () => {
    mockJobs.mockResolvedValueOnce([job(11), job(12)]).mockResolvedValue([job(12)])
    mockPay.mockRejectedValue(new ApiError(409, 'Some of those jobs are not completed, are not this technician\'s, or are already paid. Nothing was changed.'))
    const user = userEvent.setup()
    show(pageUrl)
    await user.click(await screen.findByRole('button', { name: 'Pay ₹300.00' }))
    await user.click(screen.getByRole('button', { name: 'Yes, pay' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Nothing was changed.')
    expect(screen.queryByRole('group', { name: 'Confirm the payment' })).toBeNull()
    await vi.waitFor(() => expect(screen.getAllByRole('checkbox')).toHaveLength(1)) // the list caught up
  })
  it('says a plain sentence for a failure that is not from the server', async () => {
    mockPay.mockRejectedValue(new Error('boom: secret'))
    const user = userEvent.setup()
    show(pageUrl)
    await user.click(await screen.findByRole('button', { name: 'Pay ₹300.00' }))
    await user.click(screen.getByRole('button', { name: 'Yes, pay' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong. Please try again.')
    expect(document.body.textContent).not.toMatch(/secret/)
  })
  it('shows nothing of its own when the session ended', async () => {
    mockPay.mockRejectedValue(new ApiError(401, 'Please sign in.'))
    const user = userEvent.setup()
    show(pageUrl)
    await user.click(await screen.findByRole('button', { name: 'Pay ₹300.00' }))
    await user.click(screen.getByRole('button', { name: 'Yes, pay' }))
    await vi.waitFor(() => expect(mockPay).toHaveBeenCalled())
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('flags a job with no pay set, warns before paying it, and counts it as ₹0.00', async () => {
    mockJobs.mockResolvedValue([job(11, { technician_cut: '0.00' }), job(12)])
    show(pageUrl)
    expect(await screen.findByText('No pay set for this job.')).toBeInTheDocument()
    expect(screen.getByText(/1 ticked job has no pay set \(₹0\.00\)\. Change the pay first, or untick it\./)).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('₹150.00 for 2 jobs')
  })
  it('corrects the pay on a job: validates the amount, sends it canonically, and refreshes', async () => {
    mockJobs.mockResolvedValueOnce([job(11, { technician_cut: '0.00' })]).mockResolvedValue([job(11, { technician_cut: '200.00' })])
    mockCorrect.mockResolvedValue(job(11, { technician_cut: '200.00' }))
    const user = userEvent.setup()
    show(pageUrl)
    await user.click(await screen.findByRole('button', { name: 'Change pay: Customer 11' }))
    await user.type(screen.getByLabelText('New pay for Customer 11'), '12.345')
    expect(screen.getByText('Use a number up to ₹10,00,000, with at most 2 decimals.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    await user.clear(screen.getByLabelText('New pay for Customer 11'))
    await user.type(screen.getByLabelText('New pay for Customer 11'), '200')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(mockCorrect).toHaveBeenCalledWith(11, '200.00')
    await vi.waitFor(() => expect(screen.queryByText('No pay set for this job.')).toBeNull())
    expect(screen.getAllByText('₹200.00').length).toBeGreaterThanOrEqual(1)
    expect(screen.queryByText('No pay set for this job.')).toBeNull()
  })
  it('shows why a pay correction was refused, and lets the owner cancel', async () => {
    mockCorrect.mockRejectedValue(new ApiError(409, 'This job is already paid out. Void the payout first.'))
    const user = userEvent.setup()
    show(pageUrl)
    await user.click(await screen.findByRole('button', { name: 'Change pay: Customer 11' }))
    await user.type(screen.getByLabelText('New pay for Customer 11'), '100')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('already paid out')
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByLabelText('New pay for Customer 11')).toBeNull()
  })

  it('says nothing is owed, with no pay button, when nothing is waiting', async () => {
    mockJobs.mockResolvedValue([])
    show(pageUrl)
    expect(await screen.findByText('Nothing to pay. Finished jobs appear here until they are paid.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Pay/ })).toBeNull()
  })
  it('says when only the oldest 200 are shown', async () => {
    mockJobs.mockResolvedValue(Array.from({ length: 200 }, (_, i) => job(i + 1, { technician_cut: '1.00' })))
    show(pageUrl)
    expect(await screen.findByText(/Showing the oldest 200 jobs/)).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('₹200.00 for 200 jobs')
  })
  it('is "not found" for a technician who is not in this business, and never asks for a bad address', async () => {
    show('/money/payouts/technicians/99')
    expect(await screen.findByRole('heading', { name: 'Technician not found' })).toBeInTheDocument()
  })
  it.each(['abc', '0', '-1'])('does not even look for /money/payouts/technicians/%s', async (raw) => {
    show(`/money/payouts/technicians/${raw}`)
    expect(await screen.findByRole('heading', { name: 'Technician not found' })).toBeInTheDocument()
    expect(mockJobs).not.toHaveBeenCalled()
  })
  it('says plainly when the jobs cannot load, and can try again', async () => {
    mockJobs.mockRejectedValueOnce(new ApiError(0, "We can't reach the server. Check your internet connection and try again.")).mockResolvedValue([job(11)])
    const user = userEvent.setup()
    show(pageUrl)
    expect(await screen.findByRole('alert')).toHaveTextContent(/can't reach the server/i)
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('checkbox', { name: /Customer 11/ })).toBeInTheDocument()
  })
  it.each(['staff', 'technician'] as const)('is for the owner only: %s is steered away', async (role) => {
    show(pageUrl, role)
    expect(await screen.findByRole('heading', { name: 'Office home' })).toBeInTheDocument()
    expect(mockJobs).not.toHaveBeenCalled()
  })
})

describe('a payout receipt', () => {
  beforeEach(() => {
    mockReceipt.mockResolvedValue(detail(7))
  })

  it('shows the number, the technician, the total, who paid and when, and each job', async () => {
    show('/money/payouts/7')
    expect(await screen.findByRole('heading', { level: 1, name: 'PAY-00007' })).toBeInTheDocument()
    expect(screen.getByText('Tech 3')).toBeInTheDocument()
    expect(screen.getByText('Paid', { selector: 'span.rounded-full' })).toBeInTheDocument() // the badge
    expect(screen.getByText('₹300.00', { selector: 'span.text-3xl' })).toBeInTheDocument()
    expect(screen.getByText('For 2 jobs. Paid by Asha Patel on 21 Dec 2026.')).toBeInTheDocument()
    expect(screen.getByText('Customer 11')).toBeInTheDocument()
    expect(screen.getAllByText('₹150.00')).toHaveLength(2)
    expect(mockReceipt).toHaveBeenCalledWith(7, expect.any(AbortSignal))
  })
  it('opens the printable receipt in a new tab, safely', async () => {
    show('/money/payouts/7')
    const link = await screen.findByRole('link', { name: /Open the printable receipt/ })
    expect(link).toHaveAttribute('href', '/api/payouts/7/receipt')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  })
  it('says "Paid. Receipt PAY-00007 made." once when it arrives from paying, then clears it from the history', async () => {
    show({ pathname: '/money/payouts/7', state: { paid: true } } as never)
    expect(await screen.findByText('Paid. Receipt PAY-00007 made.')).toBeInTheDocument()
    await vi.waitFor(() => expect(state()).toBeNull())
    expect(screen.getByText('Paid. Receipt PAY-00007 made.')).toBeInTheDocument()
  })

  it('voids only after a clear question, and says its jobs are owed again', async () => {
    mockVoid.mockResolvedValue(detail(7, { voided_at: '2026-12-21T14:00:00Z', voided_by_name: 'Asha Patel' }))
    const user = userEvent.setup()
    const { queryClient } = show('/money/payouts/7')
    queryClient.setQueryData(['payouts', 'summary'], [])
    await user.click(await screen.findByRole('button', { name: 'Void this receipt' }))
    expect(screen.getByRole('group', { name: 'Confirm voiding this receipt' })).toHaveTextContent('Void receipt PAY-00007? It stays in the list marked VOID, and its 2 jobs become owed again.')
    expect(mockVoid).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Keep it' }))
    expect(mockVoid).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Void this receipt' }))
    await user.click(screen.getByRole('button', { name: 'Yes, void it' }))
    expect(mockVoid).toHaveBeenCalledWith(7)
    expect(await screen.findByText('Receipt PAY-00007 was voided. Its 2 jobs are owed again.')).toBeInTheDocument()
    expect(screen.getByText('Voided', { selector: 'span.rounded-full' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Void this receipt' })).toBeNull() // a receipt is voided once
    expect(screen.getByText(/Voided by Asha Patel on 21 Dec 2026; its jobs are owed again\./)).toBeInTheDocument()
    expect(queryClient.getQueryState(['payouts', 'summary'])?.isInvalidated).toBe(true)
  })
  it('sends one request even for two presses so quick the screen has not changed between them', async () => {
    mockVoid.mockImplementation(() => new Promise(() => {}))
    const user = userEvent.setup()
    show('/money/payouts/7')
    await user.click(await screen.findByRole('button', { name: 'Void this receipt' }))
    const yes = screen.getByRole('button', { name: 'Yes, void it' })
    await act(async () => {
      yes.click()
      yes.click()
    })
    expect(mockVoid).toHaveBeenCalledTimes(1)
  })
  it('shows why voiding failed inside the question, and catches up when it was already voided', async () => {
    mockReceipt.mockResolvedValueOnce(detail(7)).mockResolvedValue(detail(7, { voided_at: '2026-12-21T14:00:00Z', voided_by_name: 'Someone' }))
    mockVoid.mockRejectedValue(new ApiError(409, 'This payout is already voided.'))
    const user = userEvent.setup()
    show('/money/payouts/7')
    await user.click(await screen.findByRole('button', { name: 'Void this receipt' }))
    await user.click(screen.getByRole('button', { name: 'Yes, void it' }))
    expect(await screen.findByText('Voided', { selector: 'span.rounded-full' })).toBeInTheDocument() // the screen caught up
  })
  it('shows a voided receipt as voided from the start, with no way to void it again', async () => {
    mockReceipt.mockResolvedValue(detail(7, { voided_at: '2026-12-21T14:00:00Z', voided_by_name: 'Asha Patel' }))
    show('/money/payouts/7')
    expect(await screen.findByText('Voided', { selector: 'span.rounded-full' })).toBeInTheDocument()
    expect(screen.getByText('Was paid')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Void this receipt' })).toBeNull()
    expect(screen.getByText(/It is marked VOID/)).toBeInTheDocument()
  })
  it('says "not found" for a receipt that is missing or another business\'s, and never asks about a bad address', async () => {
    mockReceipt.mockRejectedValue(new ApiError(404, 'Payout not found.'))
    show('/money/payouts/7')
    expect(await screen.findByRole('heading', { name: 'Receipt not found' })).toBeInTheDocument()
  })
  it.each(['abc', '0', '-3'])('does not even look for /money/payouts/%s', async (raw) => {
    mockReceipt.mockReset()
    show(`/money/payouts/${raw}`)
    expect(await screen.findByRole('heading', { name: 'Receipt not found' })).toBeInTheDocument()
    expect(mockReceipt).not.toHaveBeenCalled()
  })
  it('is for the owner only', async () => {
    show('/money/payouts/7', 'staff')
    expect(await screen.findByRole('heading', { name: 'Office home' })).toBeInTheDocument()
    expect(mockReceipt).not.toHaveBeenCalled()
  })
})
