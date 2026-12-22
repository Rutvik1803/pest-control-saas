import { act, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { fetchMe, type Role } from '@/features/auth/api'
import { RequireAuth, RequireRole } from '@/features/auth/guards'
import { fetchOverview } from '@/features/overview/api'
import { renderApp } from '@/test/renderApp'

import { confirmJob, type Job } from '@/features/jobs/api'

import { listReminders, markSent, optOutCustomer, REMINDERS_PAGE_SIZE, reopenReminder, skipReminder, type Reminder } from './api'
import { RemindersPage } from './RemindersPage'

vi.mock('./api', async (original) => ({ ...(await original<typeof import('./api')>()), listReminders: vi.fn(), markSent: vi.fn(), skipReminder: vi.fn(), reopenReminder: vi.fn(), optOutCustomer: vi.fn() }))
vi.mock('@/features/jobs/api', async (original) => ({ ...(await original<typeof import('@/features/jobs/api')>()), confirmJob: vi.fn() }))
vi.mock('@/features/overview/api', () => ({ fetchOverview: vi.fn() }))
vi.mock('@/features/auth/api', () => ({ fetchMe: vi.fn(), login: vi.fn(), logout: vi.fn(), changePassword: vi.fn() }))
const mockList = vi.mocked(listReminders)
const mockSent = vi.mocked(markSent)
const mockSkip = vi.mocked(skipReminder)
const mockReopen = vi.mocked(reopenReminder)
const mockOverview = vi.mocked(fetchOverview)
const mockConfirm = vi.mocked(confirmJob)
const mockStop = vi.mocked(optOutCustomer)
const jobAfterConfirm = { id: 55, status: 'scheduled', customer_confirmed: true, customer: { id: 7, name: 'Customer 1', phone: '9876543210', area: null } } as unknown as Job

const LINK = 'https://wa.me/919876543210?text=Hello%20Mehul%2C%20your%20visit%20is%20tomorrow'
const reminder = (id: number, over: Partial<Reminder> = {}): Reminder => ({
  id, kind: 'job_confirmation', status: 'pending', due_on: '2026-12-21', sent_at: null, job_id: 55, scheduled_date: '2026-12-22',
  customer: { id: 7, name: `Customer ${id}`, phone: '9876543210', whatsapp_opt_out: false },
  message: 'Hello Mehul, your visit is tomorrow', whatsapp_link: LINK, link_problem: null, ...over,
})

function show(entry = '/more/reminders', role: Role = 'owner') {
  vi.mocked(fetchMe).mockResolvedValue({ id: 1, name: 'Asha', role, business_id: 3 })
  return renderApp(
    <Routes>
      <Route element={<RequireAuth />}>
        <Route element={<RequireRole allow={['owner', 'staff']} />}>
          <Route path="/more/reminders" element={<RemindersPage />} />
        </Route>
        <Route path="/today" element={<h1>Today</h1>} />
      </Route>
    </Routes>,
    entry,
  )
}
const chip = (name: RegExp | string) => within(screen.getByRole('group', { name: 'Show' })).getByRole('button', { name })
const lastList = () => mockList.mock.calls.at(-1)![0]
const search = () => screen.getByTestId('where').dataset['search']

beforeEach(() => {
  for (const mock of [mockList, mockSent, mockSkip, mockReopen, mockOverview, mockConfirm, mockStop]) mock.mockReset()
  mockList.mockResolvedValue([])
  mockOverview.mockResolvedValue({ reminders_due: 7 } as never)
})

describe('WhatsApp reminders: what to send', () => {
  it('shows each reminder with its kind, who, when, the message, and the buttons, asking the server for what is due', async () => {
    mockList.mockResolvedValue([reminder(1)])
    show()
    expect(await screen.findByRole('link', { name: 'Customer 1' })).toHaveAttribute('href', '/customers/7')
    expect(lastList()).toMatchObject({ status: 'pending', when: 'due', offset: 0 })
    expect(screen.getByText('Visit confirmation')).toBeInTheDocument()
    expect(screen.getByText('Visit on Tue, 22 Dec · Due Mon, 21 Dec')).toBeInTheDocument()
    expect(screen.getByText('Hello Mehul, your visit is tomorrow')).toBeInTheDocument()
    expect(screen.getByText('You can change it in WhatsApp before you send.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'I sent it' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Skip' })).toBeEnabled()
    expect(chip('To send (7)')).toHaveAttribute('aria-pressed', 'true')
    expect(await screen.findByText('7 messages to send now')).toBeInTheDocument()
    expect(screen.getByText(/Tap Open in WhatsApp, press Send there/)).toBeInTheDocument()
  })
  it('says "Nothing to send right now." when nothing is due', async () => {
    mockOverview.mockResolvedValue({ reminders_due: 0 } as never)
    show()
    expect(await screen.findByText('Nothing to send right now.', { selector: 'p.rounded-xl' })).toBeInTheDocument()
    expect(await screen.findAllByText('Nothing to send right now.')).toHaveLength(2) // the header and the empty list
  })
  it('names every kind of reminder', async () => {
    mockList.mockResolvedValue([reminder(1, { kind: 'warranty_expiry' }), reminder(2, { kind: 'followup' }), reminder(3, { kind: 'payment_due' })])
    show()
    expect(await screen.findByText('Warranty ending')).toBeInTheDocument()
    expect(screen.getByText('Check-in after the visit')).toBeInTheDocument()
    expect(screen.getByText('Payment reminder')).toBeInTheDocument()
  })

  it('opens WhatsApp in a new tab, safely, with the link exactly as the server built it', async () => {
    mockList.mockResolvedValue([reminder(1)])
    show()
    const open = await screen.findByRole('link', { name: /Open in WhatsApp/ })
    expect(open).toHaveAttribute('href', LINK)
    expect(open).toHaveAttribute('target', '_blank')
    expect(open).toHaveAttribute('rel', 'noopener noreferrer')
  })
  it('makes "I sent it" the main button once WhatsApp has been opened', async () => {
    mockList.mockResolvedValue([reminder(1)])
    const user = userEvent.setup()
    show()
    const sent = await screen.findByRole('button', { name: 'I sent it' })
    expect(sent.className).not.toMatch(/\bbg-primary\b/)
    const open = screen.getByRole('link', { name: /Open in WhatsApp/ })
    open.addEventListener('click', (event) => event.preventDefault()) // do not really navigate in the test
    await user.click(open)
    expect(screen.getByRole('button', { name: 'I sent it' }).className).toMatch(/\bbg-primary\b/)
  })
  it.each([
    ['another site', 'https://evil.example/919876543210?text=hi'],
    ['a script link', 'javascript:alert(1)'],
    ['a second parameter', 'https://wa.me/919876543210?text=hi&x=1'],
  ])('never uses a link that is %s, and says so, with a way to fix the number', async (_name, link) => {
    mockList.mockResolvedValue([reminder(1, { whatsapp_link: link })])
    show()
    expect(await screen.findByText('WhatsApp cannot be opened for this reminder.')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Open in WhatsApp/ })).toBeNull()
    expect(document.querySelector('a[href*="evil"], a[href^="javascript"]')).toBeNull()
    expect(screen.getByRole('link', { name: 'Fix the number' })).toHaveAttribute('href', '/customers/7/edit')
  })
  it("shows the server's reason when a number cannot be used", async () => {
    mockList.mockResolvedValue([reminder(1, { whatsapp_link: null, link_problem: 'This phone number is too short or not valid for WhatsApp. Fix it on the customer.' })])
    show()
    expect(await screen.findByText('This phone number is too short or not valid for WhatsApp. Fix it on the customer.')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Open in WhatsApp/ })).toBeNull()
  })
  it('offers a customer who said STOP no way to be messaged, only to skip', async () => {
    mockList.mockResolvedValue([reminder(1, { customer: { id: 7, name: 'Mehul Shah', phone: '9876543210', whatsapp_opt_out: true } })])
    show()
    expect(await screen.findByText('This customer said STOP, so no WhatsApp messages are sent to them.')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Open in WhatsApp/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'I sent it' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Skip this one' })).toBeEnabled()
  })
  it('shows names and messages as plain text', async () => {
    mockList.mockResolvedValue([reminder(1, { customer: { id: 7, name: '<img src=x onerror="window.__pwned=1">', phone: '9876543210', whatsapp_opt_out: false }, message: '<script>x</script>\nSecond line' })])
    show()
    expect(await screen.findByText('<img src=x onerror="window.__pwned=1">')).toBeInTheDocument()
    expect(screen.getByText(/<script>x<\/script>/)).toBeInTheDocument()
    expect(document.querySelector('script, img[src="x"]')).toBeNull()
  })
})

describe('WhatsApp reminders: marking and undoing', () => {
  it('marks a reminder as sent, says so, and offers an Undo that puts it back', async () => {
    mockList.mockResolvedValue([reminder(1)])
    mockSent.mockResolvedValue(reminder(1, { status: 'sent' }))
    mockReopen.mockResolvedValue(reminder(1))
    const user = userEvent.setup()
    show()
    await user.click(await screen.findByRole('button', { name: 'I sent it' }))
    expect(mockSent).toHaveBeenCalledWith(1)
    expect(await screen.findByText('Marked as sent: Customer 1.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(mockReopen).toHaveBeenCalledWith(1)
    expect(await screen.findByText('Put back to send.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
  })
  it('refreshes the lists and Home after a change', async () => {
    mockList.mockResolvedValue([reminder(1)])
    mockSent.mockResolvedValue(reminder(1, { status: 'sent' }))
    const user = userEvent.setup()
    show()
    await user.click(await screen.findByRole('button', { name: 'I sent it' }))
    await vi.waitFor(() => expect(mockList.mock.calls.length).toBeGreaterThanOrEqual(2))
    expect(mockOverview.mock.calls.length).toBeGreaterThanOrEqual(2)
  })
  it('skips a reminder and says so, with an Undo', async () => {
    mockList.mockResolvedValue([reminder(1)])
    mockSkip.mockResolvedValue(reminder(1, { status: 'skipped' }))
    const user = userEvent.setup()
    show()
    await user.click(await screen.findByRole('button', { name: 'Skip' }))
    expect(mockSkip).toHaveBeenCalledWith(1)
    expect(await screen.findByText('Skipped: Customer 1.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument()
  })
  it('sends one request even for two presses so quick the screen has not changed between them', async () => {
    mockList.mockResolvedValue([reminder(1)])
    mockSent.mockImplementation(() => new Promise(() => {}))
    show()
    const button = await screen.findByRole('button', { name: 'I sent it' })
    await act(async () => {
      button.click()
      button.click()
    })
    expect(mockSent).toHaveBeenCalledTimes(1)
  })
  it('when someone else already handled it, shows the reason and looks again', async () => {
    mockList.mockResolvedValueOnce([reminder(1)]).mockResolvedValue([])
    mockSent.mockRejectedValue(new ApiError(409, 'This reminder is not pending.'))
    const user = userEvent.setup()
    show()
    await user.click(await screen.findByRole('button', { name: 'I sent it' }))
    await vi.waitFor(() => expect(mockList.mock.calls.length).toBeGreaterThanOrEqual(2)) // the list caught up
    expect(await screen.findByText('Nothing to send right now.', { selector: 'p.rounded-xl' })).toBeInTheDocument()
    expect(screen.getAllByRole('alert')).toHaveLength(1) // said once, not twice
    expect(screen.getByRole('alert')).toHaveTextContent('Customer 1: This reminder is not pending.') // and the reason stays on the page after the card is gone
  })
  it('says a plain sentence for a failure that is not from the server, and nothing for an ended session', async () => {
    mockList.mockResolvedValue([reminder(1)])
    mockSent.mockRejectedValueOnce(new Error('boom: secret')).mockRejectedValue(new ApiError(401, 'Please sign in.'))
    const user = userEvent.setup()
    show()
    await user.click(await screen.findByRole('button', { name: 'I sent it' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong. Please try again.')
    expect(document.body.textContent).not.toMatch(/secret/)
    await user.click(screen.getByRole('button', { name: 'I sent it' }))
    await vi.waitFor(() => expect(mockSent).toHaveBeenCalledTimes(2))
    expect(screen.queryByRole('alert')).toBeNull()
  })
  it('shows why an Undo failed', async () => {
    mockList.mockResolvedValue([reminder(1)])
    mockSent.mockResolvedValue(reminder(1, { status: 'sent' }))
    mockReopen.mockRejectedValue(new ApiError(409, 'This reminder is already pending.'))
    const user = userEvent.setup()
    show()
    await user.click(await screen.findByRole('button', { name: 'I sent it' }))
    await user.click(await screen.findByRole('button', { name: 'Undo' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('This reminder is already pending.')
  })
})

describe('WhatsApp reminders: when the customer replied', () => {
  it('offers "The customer confirmed" for a visit confirmation only, and "STOP" for every pending reminder', async () => {
    mockList.mockResolvedValue([reminder(1), reminder(2, { kind: 'warranty_expiry', job_id: 56 })])
    show()
    await screen.findByRole('link', { name: 'Customer 1' })
    expect(screen.getAllByRole('button', { name: 'The customer confirmed' })).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: 'The customer said STOP' })).toHaveLength(2)
    expect(screen.getAllByText('If the customer replied in WhatsApp:')).toHaveLength(2)
  })
  it('does not offer them on a reminder that is already sent or skipped', async () => {
    mockList.mockResolvedValue([reminder(1, { status: 'sent', sent_at: '2026-12-21T12:00:00Z' })])
    show('/more/reminders?view=sent')
    await screen.findByRole('link', { name: 'Customer 1' })
    expect(screen.queryByRole('button', { name: 'The customer confirmed' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'The customer said STOP' })).toBeNull()
  })
  it('records the confirmation on the job, says so with a way to open the job, and refreshes the reminders, the job lists and Home', async () => {
    mockList.mockResolvedValue([reminder(1)])
    mockConfirm.mockResolvedValue(jobAfterConfirm)
    const user = userEvent.setup()
    const { queryClient } = show()
    queryClient.setQueryData(['jobs', 'x'], [])
    await user.click(await screen.findByRole('button', { name: 'The customer confirmed' }))
    expect(mockConfirm).toHaveBeenCalledWith(55)
    expect(await screen.findByText('Recorded: Customer 1 confirmed the visit. This reminder is done.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open the job (to undo)' })).toHaveAttribute('href', '/jobs/55')
    await vi.waitFor(() => expect(mockList.mock.calls.length).toBeGreaterThanOrEqual(2))
    expect(mockOverview.mock.calls.length).toBeGreaterThanOrEqual(2)
    expect(queryClient.getQueryData(['job', 55])).toEqual(jobAfterConfirm) // the job page already shows it
    expect(queryClient.getQueryState(['jobs', 'x'])?.isInvalidated).toBe(true)
  })
  it('sends one request even for two presses so quick the screen has not changed between them', async () => {
    mockList.mockResolvedValue([reminder(1)])
    mockConfirm.mockImplementation(() => new Promise(() => {}))
    show()
    const button = await screen.findByRole('button', { name: 'The customer confirmed' })
    await act(async () => {
      button.click()
      button.click()
    })
    expect(mockConfirm).toHaveBeenCalledTimes(1)
  })
  it('tells the reason at the top of the page when the job cannot be confirmed any more', async () => {
    mockList.mockResolvedValueOnce([reminder(1)]).mockResolvedValue([])
    mockConfirm.mockRejectedValue(new ApiError(409, 'Only a scheduled job can be confirmed or unconfirmed.'))
    const user = userEvent.setup()
    show()
    await user.click(await screen.findByRole('button', { name: 'The customer confirmed' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Customer 1: Only a scheduled job can be confirmed or unconfirmed.')
    expect(screen.getAllByRole('alert')).toHaveLength(1)
  })
  it('says a plain sentence for a failure that is not from the server', async () => {
    mockList.mockResolvedValue([reminder(1)])
    mockConfirm.mockRejectedValue(new Error('boom: secret'))
    const user = userEvent.setup()
    show()
    await user.click(await screen.findByRole('button', { name: 'The customer confirmed' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong. Please try again.')
    expect(document.body.textContent).not.toMatch(/secret/)
  })

  it('asks before stopping the messages, naming the customer and saying it sends nothing, and "Not yet" changes nothing', async () => {
    mockList.mockResolvedValue([reminder(1)])
    const user = userEvent.setup()
    show()
    await user.click(await screen.findByRole('button', { name: 'The customer said STOP' }))
    expect(screen.getByRole('group', { name: 'Confirm the customer said STOP' })).toHaveTextContent('Stop all WhatsApp messages to Customer 1? Their waiting reminders are skipped and none are made for them again. This sends nothing to them.')
    expect(mockStop).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Not yet' }))
    expect(screen.queryByRole('group', { name: 'Confirm the customer said STOP' })).toBeNull()
    expect(mockStop).not.toHaveBeenCalled()
  })
  it('stops the messages after the second press, says so with a way to the customer, and refreshes everything', async () => {
    mockList.mockResolvedValue([reminder(1)])
    mockStop.mockResolvedValue(reminder(1, { status: 'skipped' }))
    const user = userEvent.setup()
    const { queryClient } = show()
    queryClient.setQueryData(['customer', 7], {})
    queryClient.setQueryData(['customers', 'x'], [])
    await user.click(await screen.findByRole('button', { name: 'The customer said STOP' }))
    await user.click(screen.getByRole('button', { name: 'Yes, stop the messages' }))
    expect(mockStop).toHaveBeenCalledWith(1)
    expect(await screen.findByText('WhatsApp messages are off for Customer 1. Their waiting reminders were skipped.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open the customer (to turn it back on)' })).toHaveAttribute('href', '/customers/7')
    expect(queryClient.getQueryState(['customer', 7])?.isInvalidated).toBe(true)
    expect(queryClient.getQueryState(['customers', 'x'])?.isInvalidated).toBe(true)
    await vi.waitFor(() => expect(mockList.mock.calls.length).toBeGreaterThanOrEqual(2))
  })
  it('sends one request even for two presses so quick the screen has not changed between them', async () => {
    mockList.mockResolvedValue([reminder(1)])
    mockStop.mockImplementation(() => new Promise(() => {}))
    const user = userEvent.setup()
    show()
    await user.click(await screen.findByRole('button', { name: 'The customer said STOP' }))
    const yes = screen.getByRole('button', { name: 'Yes, stop the messages' })
    await act(async () => {
      yes.click()
      yes.click()
    })
    expect(mockStop).toHaveBeenCalledTimes(1)
  })
  it('shows why stopping failed inside the card, and nothing for an ended session', async () => {
    mockList.mockResolvedValue([reminder(1)])
    mockStop.mockRejectedValueOnce(new Error('boom: secret')).mockRejectedValue(new ApiError(401, 'Please sign in.'))
    const user = userEvent.setup()
    show()
    await user.click(await screen.findByRole('button', { name: 'The customer said STOP' }))
    await user.click(screen.getByRole('button', { name: 'Yes, stop the messages' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong. Please try again.')
    expect(document.body.textContent).not.toMatch(/secret/)
    await user.click(screen.getByRole('button', { name: 'Yes, stop the messages' }))
    await vi.waitFor(() => expect(mockStop).toHaveBeenCalledTimes(2))
    expect(screen.queryByRole('alert')).toBeNull()
  })
  it('disables the other buttons while one is being saved', async () => {
    mockList.mockResolvedValue([reminder(1)])
    mockConfirm.mockImplementation(() => new Promise(() => {}))
    const user = userEvent.setup()
    show()
    await user.click(await screen.findByRole('button', { name: 'The customer confirmed' }))
    expect(screen.getByRole('button', { name: 'I sent it' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Skip' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'The customer said STOP' })).toBeDisabled()
  })
  it('does not offer them for a customer who already said STOP', async () => {
    mockList.mockResolvedValue([reminder(1, { customer: { id: 7, name: 'Mehul Shah', phone: '9876543210', whatsapp_opt_out: true } })])
    show()
    await screen.findByText('This customer said STOP, so no WhatsApp messages are sent to them.')
    expect(screen.queryByRole('button', { name: 'The customer confirmed' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'The customer said STOP' })).toBeNull()
  })
})

describe('WhatsApp reminders: the other views', () => {
  it('"Coming up" asks for what is pending and not yet due', async () => {
    const user = userEvent.setup()
    show()
    await screen.findByText('Nothing to send right now.', { selector: 'p.rounded-xl' })
    mockList.mockResolvedValue([reminder(2, { due_on: '2026-12-23' })])
    await user.click(chip('Coming up'))
    expect(await screen.findByRole('link', { name: 'Customer 2' })).toBeInTheDocument()
    expect(lastList()).toMatchObject({ status: 'pending', when: 'upcoming' })
    expect(search()).toBe('?view=upcoming')
    expect(screen.getByText('Visit on Tue, 22 Dec · Due Wed, 23 Dec')).toBeInTheDocument()
  })
  it('"Sent" shows when each was sent, with a way to say it was not', async () => {
    mockList.mockResolvedValue([reminder(3, { status: 'sent', sent_at: '2026-12-21T12:00:00Z' })])
    mockReopen.mockResolvedValue(reminder(3))
    const user = userEvent.setup()
    show('/more/reminders?view=sent')
    expect(await screen.findByText('Sent on 21 Dec 2026.')).toBeInTheDocument()
    expect(lastList()).toMatchObject({ status: 'sent', when: 'all' })
    expect(screen.queryByRole('link', { name: /Open in WhatsApp/ })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Not sent after all' }))
    expect(mockReopen).toHaveBeenCalledWith(3)
    expect(await screen.findByText('Put back to send: Customer 3.')).toBeInTheDocument()
  })
  it('"Skipped" offers to put one back', async () => {
    mockList.mockResolvedValue([reminder(4, { status: 'skipped' })])
    show('/more/reminders?view=skipped')
    expect(await screen.findByRole('button', { name: 'Put it back to send' })).toBeInTheDocument()
    expect(lastList()).toMatchObject({ status: 'skipped', when: 'all' })
  })
  it.each(['?view=bogus', '?view=', '?view=%3Cscript%3E'])('falls back to what is to send for the odd address %s', async (query) => {
    show(`/more/reminders${query}`)
    await screen.findByText('Nothing to send right now.', { selector: 'p.rounded-xl' })
    expect(lastList()).toMatchObject({ status: 'pending', when: 'due' })
  })
  it('does not call a view empty while it is still loading, when the view before it was empty', async () => {
    const user = userEvent.setup()
    show()
    await screen.findByText('Nothing to send right now.', { selector: 'p.rounded-xl' })
    let release: (rows: Reminder[]) => void = () => {}
    mockList.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)))
    await user.click(chip('Sent'))
    expect(await screen.findByText('Loading…')).toBeInTheDocument()
    expect(screen.queryByText('Nothing sent yet.')).toBeNull()
    release([reminder(3, { status: 'sent', sent_at: '2026-12-21T12:00:00Z' })])
    expect(await screen.findByRole('link', { name: 'Customer 3' })).toBeInTheDocument()
  })
  it('says the right sentence when each list is empty', async () => {
    const user = userEvent.setup()
    show()
    await screen.findByText('Nothing to send right now.', { selector: 'p.rounded-xl' })
    for (const [label, text] of [['Coming up', 'Nothing coming up.'], ['Sent', 'Nothing sent yet.'], ['Skipped', 'Nothing skipped.']] as const) {
      await user.click(chip(label))
      expect(await screen.findByText(text, { selector: 'p.rounded-xl' })).toBeInTheDocument()
    }
  })
})

describe('WhatsApp reminders: paging, failing and who may open it', () => {
  it('shows 50 at a time and loads the next 50 on request', async () => {
    mockList.mockResolvedValueOnce(Array.from({ length: REMINDERS_PAGE_SIZE }, (_, i) => reminder(i + 1))).mockResolvedValueOnce([reminder(51)])
    const user = userEvent.setup()
    show()
    await screen.findByRole('link', { name: 'Customer 1' })
    await user.click(screen.getByRole('button', { name: 'Show more' }))
    expect(await screen.findByRole('link', { name: 'Customer 51' })).toBeInTheDocument()
    expect(lastList()).toMatchObject({ offset: 50 })
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull()
  })
  it('keeps the list and says why when the next page fails', async () => {
    mockList.mockResolvedValueOnce(Array.from({ length: REMINDERS_PAGE_SIZE }, (_, i) => reminder(i + 1))).mockRejectedValueOnce(new ApiError(0, "We can't reach the server. Check your internet connection and try again."))
    const user = userEvent.setup()
    show()
    await screen.findByRole('link', { name: 'Customer 1' })
    await user.click(screen.getByRole('button', { name: 'Show more' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/can't reach the server/i)
    expect(screen.getAllByRole('listitem')).toHaveLength(50)
  })
  it('says plainly when it cannot load, and can try again', async () => {
    mockList.mockRejectedValueOnce(new ApiError(0, "We can't reach the server. Check your internet connection and try again.")).mockResolvedValue([reminder(1)])
    const user = userEvent.setup()
    show()
    expect(await screen.findByRole('alert')).toHaveTextContent(/can't reach the server/i)
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('link', { name: 'Customer 1' })).toBeInTheDocument()
  })
  it('is open to staff', async () => {
    mockList.mockResolvedValue([reminder(1)])
    show('/more/reminders', 'staff')
    expect(await screen.findByRole('link', { name: 'Customer 1' })).toBeInTheDocument()
  })
  it('leads to the wording and timing page', async () => {
    show()
    expect(await screen.findByRole('link', { name: 'Wording and timing' })).toHaveAttribute('href', '/more/reminders/settings')
  })
  it('is for the office only: a technician is steered to their own page and nothing is asked for', async () => {
    show('/more/reminders', 'technician')
    expect(await screen.findByRole('heading', { name: 'Today' })).toBeInTheDocument()
    expect(mockList).not.toHaveBeenCalled()
  })
})
