import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { renderApp } from '@/test/renderApp'

import { listTeam, type TeamMember } from '@/features/team/api'

import { AUDIT_PAGE_SIZE, listAudit, type AuditEntry } from './api'
import { ActivityPage } from './ActivityPage'

vi.mock('./api', async (original) => ({ ...(await original<typeof import('./api')>()), listAudit: vi.fn() }))
vi.mock('@/features/team/api', async (original) => ({ ...(await original<typeof import('@/features/team/api')>()), listTeam: vi.fn() }))
vi.mock('@/features/auth/api', () => ({
  fetchMe: vi.fn().mockResolvedValue({ id: 1, name: 'Asha', role: 'owner', business_id: 3 }),
  login: vi.fn(), logout: vi.fn(), changePassword: vi.fn(),
}))
const mockAudit = vi.mocked(listAudit)
const mockTeam = vi.mocked(listTeam)

const entry = (id: number, over: Partial<AuditEntry> = {}): AuditEntry => ({
  id, created_at: '2026-12-22T10:00:00Z', action: 'login_success', entity: null, entity_id: null, detail: {}, ip: '203.0.113.7', user: { id: 1, name: 'Asha Patel' }, ...over,
})
const many = (from: number, n: number) => Array.from({ length: n }, (_, i) => entry(from + i))
const person = (id: number, name: string): TeamMember => ({ id, name, phone: '9', role: 'staff', is_active: true, job_cut: '0.00', created_at: '2026-01-01T00:00:00Z' })

function show(entry = '/more/activity') {
  return renderApp(
    <Routes>
      <Route path="/more/activity" element={<ActivityPage />} />
    </Routes>,
    entry,
  )
}
const items = () => within(screen.getByRole('list')).getAllByRole('listitem')
const where = () => screen.getByTestId('where')
const lastCall = () => mockAudit.mock.calls.at(-1)![0]

beforeEach(() => {
  mockAudit.mockReset()
  mockTeam.mockReset()
  mockTeam.mockResolvedValue([person(1, 'Asha Patel'), person(3, 'Imran Khan')])
})

describe('the activity log', () => {
  it('has a title, says it is loading, and asks for everything newest first with no filter', async () => {
    mockAudit.mockReturnValue(new Promise(() => undefined))
    show()
    expect(await screen.findByRole('status')).toHaveTextContent('Loading…')
    expect(screen.getByRole('heading', { level: 1, name: 'Activity log' })).toBeInTheDocument()
    expect(mockAudit.mock.calls[0]![0]).toMatchObject({ action: '', userId: null, dateFrom: '', dateTo: '', offset: 0 })
  })

  it('shows each entry as a sentence with its time and where it came from, and a link to what it was about', async () => {
    mockAudit.mockResolvedValue([
      entry(2, { action: 'invoice_paid', entity: 'invoice', entity_id: 9, detail: { method: 'upi' }, user: { id: 3, name: 'Imran Khan' } }),
      entry(1, { action: 'login_failed', ip: null, user: { id: 3, name: 'Imran Khan' } }),
    ])
    show()
    const first = (await screen.findByText('Imran Khan recorded a payment (upi).')).closest('li')!
    expect(first).toHaveTextContent(/22 Dec 2026, \d{1,2}:\d{2}\s?(am|pm) · from 203\.0\.113\.7/i)
    expect(within(first).getByRole('link', { name: 'Bill 9' })).toHaveAttribute('href', '/money/bills/9')
    const second = items()[1]!
    expect(second).toHaveTextContent("A wrong password was tried for Imran Khan's account.")
    expect(second).not.toHaveTextContent('from ') // no address recorded
    expect(within(second).queryByRole('link')).toBeNull()
  })

  it('announces how many entries are shown', async () => {
    mockAudit.mockResolvedValue(many(1, 3))
    show()
    expect(await screen.findByText('3 entries shown')).toBeInTheDocument()
  })

  it('shows hostile text as plain text', async () => {
    mockAudit.mockResolvedValue([entry(1, { user: { id: 2, name: '<img src=x onerror="window.__pwned=1">' }, ip: '<b>1</b>' })])
    show()
    expect(await screen.findByText(/<img src=x onerror/)).toBeInTheDocument()
    expect(document.querySelector('main img, li img, li b')).toBeNull()
  })

  it('says plainly when nothing was ever recorded', async () => {
    mockAudit.mockResolvedValue([])
    show()
    expect(await screen.findByText('Nothing has been recorded yet.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Clear the filters' })).toBeNull()
  })

  it('says plainly when it cannot load, in one sentence, and can try again', async () => {
    mockAudit.mockImplementationOnce(() => Promise.reject(new ApiError(0, "We can't reach the server. Check your internet connection and try again.")))
    mockAudit.mockResolvedValue(many(1, 2))
    const user = userEvent.setup()
    show()
    expect(await screen.findByRole('alert')).toHaveTextContent(/can't reach the server/i)
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('2 entries shown')).toBeInTheDocument()
  })

  it('Refresh reads the log again', async () => {
    mockAudit.mockResolvedValue(many(1, 2))
    const user = userEvent.setup()
    show()
    await screen.findByText('2 entries shown')
    mockAudit.mockResolvedValue(many(1, 5))
    await user.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(await screen.findByText('5 entries shown')).toBeInTheDocument()
  })
})

describe('the filters', () => {
  it('offers every kind of entry in groups, and every team member', async () => {
    mockAudit.mockResolvedValue(many(1, 1))
    show()
    await screen.findByText('1 entry shown')
    const action = screen.getByLabelText('What was done')
    expect(within(action).getByRole('option', { name: 'Everything' })).toBeInTheDocument()
    for (const label of ['Wrong password tried', 'Payment recorded', 'Technician paid', 'Customer erased', 'Price changed']) expect(within(action).getByRole('option', { name: label })).toBeInTheDocument()
    expect(within(action).getAllByRole('group').map((g) => g.getAttribute('label'))).toContain('Sign-ins and security')
    const who = screen.getByLabelText('Who did it')
    await waitFor(() => expect(within(who).getByRole('option', { name: 'Imran Khan' })).toBeInTheDocument())
    expect(within(who).getByRole('option', { name: 'Anyone' })).toBeInTheDocument()
  })

  it('each filter asks the server, keeps the others, and the address follows', async () => {
    mockAudit.mockResolvedValue(many(1, 1))
    const user = userEvent.setup()
    show()
    await screen.findByText('1 entry shown')
    await user.selectOptions(screen.getByLabelText('What was done'), 'invoice_paid')
    await waitFor(() => expect(lastCall().action).toBe('invoice_paid'))
    await waitFor(() => expect(screen.getByRole('option', { name: 'Imran Khan' })).toBeInTheDocument())
    await user.selectOptions(screen.getByLabelText('Who did it'), '3')
    await waitFor(() => expect(lastCall()).toMatchObject({ action: 'invoice_paid', userId: 3 }))
    await user.type(screen.getByLabelText('From day'), '2026-12-01')
    await user.type(screen.getByLabelText('To day'), '2026-12-22')
    await waitFor(() => expect(lastCall()).toMatchObject({ action: 'invoice_paid', userId: 3, dateFrom: '2026-12-01', dateTo: '2026-12-22' }))
    expect(where().dataset['search']).toBe('?action=invoice_paid&user=3&from=2026-12-01&to=2026-12-22')
  })

  it('starts from the filters in the address, and cleans out anything odd', async () => {
    mockAudit.mockResolvedValue(many(1, 1))
    show('/more/activity?action=login_failed&user=3&from=2026-12-01&to=nonsense')
    await screen.findByText('1 entry shown')
    expect(mockAudit.mock.calls[0]![0]).toMatchObject({ action: 'login_failed', userId: 3, dateFrom: '2026-12-01', dateTo: '' })
    expect(screen.getByLabelText('What was done')).toHaveValue('login_failed')
    expect(screen.getByLabelText('From day')).toHaveValue('2026-12-01')
    await waitFor(() => expect(where().dataset['search']).toBe('?action=login_failed&user=3&from=2026-12-01')) // the odd "to" is gone from the address
  })

  it('an unknown action in the address is never sent to the server', async () => {
    mockAudit.mockResolvedValue(many(1, 1))
    show("/more/activity?action=x'%20OR%201=1")
    await screen.findByText('1 entry shown')
    expect(mockAudit.mock.calls[0]![0].action).toBe('')
  })

  it('a person who is not in the team list is still shown as chosen', async () => {
    mockTeam.mockResolvedValue([person(1, 'Asha Patel')])
    mockAudit.mockResolvedValue(many(1, 1))
    show('/more/activity?user=99')
    await screen.findByText('1 entry shown')
    expect(screen.getByLabelText('Who did it')).toHaveValue('99')
    expect(screen.getByRole('option', { name: 'Person 99' })).toBeInTheDocument()
  })

  it('still works when the team list cannot be loaded', async () => {
    mockTeam.mockRejectedValue(new ApiError(0, 'down'))
    mockAudit.mockResolvedValue(many(1, 2))
    show()
    expect(await screen.findByText('2 entries shown')).toBeInTheDocument()
  })

  it('"from" after "to" is explained in words and nothing is asked of the server', async () => {
    mockAudit.mockResolvedValue(many(1, 1))
    show('/more/activity?from=2026-12-22&to=2026-12-01')
    expect(await screen.findByRole('alert')).toHaveTextContent('The "from" day is after the "to" day.')
    expect(mockAudit).not.toHaveBeenCalled()
    expect(screen.getByLabelText('From day')).toHaveAttribute('aria-invalid', 'true')
  })

  it('says nothing matched, and can clear the filters', async () => {
    mockAudit.mockImplementation(async ({ action }) => (action ? [] : many(1, 2)))
    const user = userEvent.setup()
    show('/more/activity?action=customer_erased')
    expect(await screen.findByText('Nothing matches these filters.')).toBeInTheDocument()
    await user.click(screen.getAllByRole('button', { name: 'Clear the filters' })[0]!)
    expect(await screen.findByText('2 entries shown')).toBeInTheDocument()
    expect(where().dataset['search']).toBe('')
  })

  it('an empty old answer is never read as "nothing matches" while new filters load', async () => {
    mockAudit.mockImplementation(({ action }) => (action === 'job_completed' ? new Promise(() => undefined) : Promise.resolve([])))
    const user = userEvent.setup()
    show()
    await screen.findByText('Nothing has been recorded yet.')
    await user.selectOptions(screen.getByLabelText('What was done'), 'job_completed')
    expect(await screen.findByRole('status')).toHaveTextContent('Loading…')
    expect(screen.queryByText(/Nothing has been recorded yet|Nothing matches/)).toBeNull()
  })
})

describe('more than one page', () => {
  it('a full page offers "Show more", which asks for the next 50; a short page ends it', async () => {
    mockAudit.mockImplementation(async ({ offset }) => (offset === 0 ? many(1, AUDIT_PAGE_SIZE) : many(1000, 3)))
    const user = userEvent.setup()
    show()
    await screen.findByText('50 entries shown')
    await user.click(screen.getByRole('button', { name: 'Show more' }))
    await waitFor(() => expect(items()).toHaveLength(AUDIT_PAGE_SIZE + 3))
    expect(lastCall().offset).toBe(AUDIT_PAGE_SIZE)
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull()
  })

  it('a failed next page is told, and the list stays', async () => {
    mockAudit.mockImplementation(({ offset }) => (offset === 0 ? Promise.resolve(many(1, AUDIT_PAGE_SIZE)) : Promise.reject(new ApiError(0, 'Could not load more.'))))
    const user = userEvent.setup()
    show()
    await screen.findByText('50 entries shown')
    await user.click(screen.getByRole('button', { name: 'Show more' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load more.')
    expect(items()).toHaveLength(AUDIT_PAGE_SIZE)
  })
})
