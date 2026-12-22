import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { renderApp } from '@/test/renderApp'

import { searchWarranties, WARRANTIES_PAGE_SIZE, type WarrantyHit } from './api'
import { WarrantyLookupPage } from './WarrantyLookupPage'

vi.mock('./api', async (original) => ({ ...(await original<typeof import('./api')>()), searchWarranties: vi.fn() }))
vi.mock('@/features/auth/api', () => ({
  fetchMe: vi.fn().mockResolvedValue({ id: 1, name: 'Asha', role: 'owner', business_id: 3 }),
  login: vi.fn(), logout: vi.fn(), changePassword: vi.fn(),
}))
const mockSearch = vi.mocked(searchWarranties)

const warranty = (n: number, over: Partial<WarrantyHit> = {}): WarrantyHit => ({
  customer: { id: n, name: `Customer ${n}`, phone: `98765${String(10000 + n)}`, address: null, area: null },
  job_id: 100 + n, completed_at: '2026-01-10', service_name: 'Cockroach - drilling', area_sqft: '1200.00',
  warranty_months: 24, warranty_ends_on: '2028-01-10', days_left: 385, status: 'active', ...over,
})
const many = (from: number, count: number) => Array.from({ length: count }, (_, i) => warranty(from + i))

function show(entry = '/more/warranties') {
  return renderApp(
    <Routes>
      <Route path="/more/warranties" element={<WarrantyLookupPage />} />
      <Route path="/customers" element={<h1>Customers page</h1>} />
    </Routes>,
    entry,
  )
}
const items = () => within(screen.getByRole('list')).getAllByRole('listitem')
const where = () => screen.getByTestId('where')
const lastCall = () => mockSearch.mock.calls.at(-1)![0]

beforeEach(() => {
  mockSearch.mockReset()
})

describe('the warranty lookup', () => {
  it('has a title, says it is loading, and asks for everything first', async () => {
    mockSearch.mockReturnValue(new Promise(() => undefined))
    show()
    expect(await screen.findByRole('status')).toHaveTextContent('Loading…')
    expect(screen.getByRole('heading', { level: 1, name: 'Warranty lookup' })).toBeInTheDocument()
    expect(mockSearch.mock.calls[0]![0]).toMatchObject({ q: '', status: 'all', offset: 0 })
  })

  it('shows for each warranty: who, how to call them, what was treated, the end date, the days left and the job', async () => {
    mockSearch.mockResolvedValue([
      warranty(1, { customer: { id: 1, name: 'Mehul Shah', phone: '9876543210', area: 'Satellite', address: '12 Shyamal Society' }, job_id: 77, service_name: 'Termite - drilling', warranty_months: 60, warranty_ends_on: '2031-01-10', days_left: 1500, area_sqft: '1250.50' }),
    ])
    show()
    const card = (await screen.findByText('Mehul Shah')).closest('li')!
    expect(within(card).getByRole('link', { name: 'Mehul Shah' })).toHaveAttribute('href', '/customers/1')
    expect(within(card).getByRole('link', { name: 'Call Mehul Shah on 9876543210' })).toHaveAttribute('href', 'tel:9876543210')
    expect(card).toHaveTextContent('Satellite · 12 Shyamal Society')
    expect(card).toHaveTextContent('Termite - drilling')
    expect(card).toHaveTextContent('Ends 10 Jan 2031 · 1500 days left')
    expect(card).toHaveTextContent('60 months warranty · treated on 10 Jan 2026 · 1,250.50 sq ft')
    expect(card).toHaveTextContent('Running')
    const job = within(card).getByRole('link', { name: 'Open the job: Termite - drilling for Mehul Shah' })
    expect(job).toHaveAttribute('href', '/jobs/77')
    expect(job).toHaveTextContent('Open the job') // the spoken name starts with the visible words
  })

  it('marks each state in words, not only in colour, and says when one ended', async () => {
    mockSearch.mockResolvedValue([
      warranty(1, { status: 'active' }),
      warranty(2, { status: 'expiring', days_left: 12, warranty_ends_on: '2027-01-03' }),
      warranty(3, { status: 'expired', days_left: -5, warranty_ends_on: '2026-12-17' }),
    ])
    show()
    await screen.findByText('Customer 1')
    expect(items()[0]).toHaveTextContent('Running')
    expect(items()[1]).toHaveTextContent('Ending soon')
    expect(items()[1]).toHaveTextContent('12 days left')
    expect(items()[2]).toHaveTextContent('Ended')
    expect(items()[2]).toHaveTextContent('ended 5 days ago')
  })

  it('leaves out the treated-on date when there is none, and shows an erased customer without a call link', async () => {
    mockSearch.mockResolvedValue([warranty(3, { completed_at: null, customer: { id: 3, name: 'Erased customer #3', phone: '', address: null, area: null } })])
    show()
    const card = (await screen.findByText('Erased customer #3')).closest('li')!
    expect(card).not.toHaveTextContent('treated on')
    expect(within(card).queryByRole('link', { name: /^Call/ })).toBeNull()
  })

  it('shows hostile names and services as plain text, and makes no call link from an odd phone value', async () => {
    mockSearch.mockResolvedValue([warranty(1, { service_name: '<img src=x onerror="window.__pwned=1">', customer: { id: 1, name: '<b>Bold</b>', phone: 'javascript:alert(1)', area: '<i>x</i>', address: null } })])
    show()
    expect(await screen.findByText('<b>Bold</b>')).toBeInTheDocument()
    expect(screen.getByText('<img src=x onerror="window.__pwned=1">')).toBeInTheDocument()
    expect(document.querySelector('main img, li img, li b, li i')).toBeNull()
    expect(within(items()[0]!).queryByRole('link', { name: /^Call/ })).toBeNull()
  })

  it('announces how many are shown', async () => {
    mockSearch.mockResolvedValue(many(1, 3))
    show()
    expect(await screen.findByText('3 warranties shown')).toBeInTheDocument()
  })

  it('says plainly when there are none at all, for each view', async () => {
    mockSearch.mockResolvedValue([])
    show()
    expect(await screen.findByText('No warranties yet. A warranty starts when a job is finished.')).toBeInTheDocument()
    expect(screen.queryByRole('list')).toBeNull()
  })

  it('says plainly when it cannot load, hides the server\'s own words for a failure, and can try again', async () => {
    mockSearch.mockImplementationOnce(() => Promise.reject(new ApiError(0, "We can't reach the server. Check your internet connection and try again.")))
    mockSearch.mockResolvedValue(many(1, 2))
    const user = userEvent.setup()
    show()
    expect(await screen.findByRole('alert')).toHaveTextContent(/can't reach the server/i)
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Customer 1')).toBeInTheDocument()
  })

  it('has no link or button that is only a picture', async () => {
    mockSearch.mockResolvedValue(many(1, 1))
    show()
    await screen.findByText('Customer 1')
    for (const control of [...screen.getAllByRole('link'), ...screen.getAllByRole('button')]) {
      expect(control).toHaveAccessibleName()
    }
  })
})

describe('the views', () => {
  it('Running, Ending soon and Ended each ask the server for their own filter, and the address follows', async () => {
    mockSearch.mockResolvedValue(many(1, 1))
    const user = userEvent.setup()
    show()
    await screen.findByText('Customer 1')
    for (const [label, status, search] of [['Running', 'covered', '?view=running'], ['Ending soon', 'expiring', '?view=ending'], ['Ended', 'expired', '?view=ended'], ['All', 'all', '']] as const) {
      await user.click(screen.getByRole('button', { name: label }))
      await waitFor(() => expect(mockSearch.mock.calls.some(([call]) => call.status === status)).toBe(true)) // All is already remembered, so it is not asked again
      await waitFor(() => expect(where().dataset['search']).toBe(search))
      expect(screen.getByRole('button', { name: label })).toHaveAttribute('aria-pressed', 'true')
    }
  })

  it('opens on the view named in the address (Home\'s "warranties ending soon" leads here)', async () => {
    mockSearch.mockResolvedValue(many(1, 1))
    show('/more/warranties?view=ending')
    await screen.findByText('Customer 1')
    expect(mockSearch.mock.calls[0]![0].status).toBe('expiring')
    expect(screen.getByRole('button', { name: 'Ending soon' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('an unknown view in the address is the full list', async () => {
    mockSearch.mockResolvedValue(many(1, 1))
    show('/more/warranties?view=<script>')
    await screen.findByText('Customer 1')
    expect(mockSearch.mock.calls[0]![0].status).toBe('all')
    expect(where().dataset['search']).toBe('') // and the odd value is cleaned out of the address
  })

  it('says each view is empty in its own words', async () => {
    mockSearch.mockResolvedValue([])
    const user = userEvent.setup()
    show('/more/warranties?view=ending')
    expect(await screen.findByText('No warranty ends in the next 30 days.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Ended' }))
    expect(await screen.findByText('No warranty has ended yet.')).toBeInTheDocument()
  })

  it('an empty list from the old view is never read as "nothing here" while the next view loads', async () => {
    mockSearch.mockImplementation(({ status }) => (status === 'expiring' ? new Promise(() => undefined) : Promise.resolve([])))
    const user = userEvent.setup()
    show()
    await screen.findByText(/No warranties yet/)
    await user.click(screen.getByRole('button', { name: 'Ending soon' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Loading…')
    expect(screen.queryByText(/No warranty ends/)).toBeNull()
    expect(screen.queryByText(/No warranties yet/)).toBeNull()
  })
})

describe('searching', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('asks the server once, after typing stops, with the view kept, and the address follows', async () => {
    mockSearch.mockImplementation(async ({ q }) => (q === 'mehul' ? [warranty(7, { customer: { id: 7, name: 'Mehul Shah', phone: '9876500007', area: null, address: null } })] : many(1, 3)))
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    show('/more/warranties?view=running')
    await screen.findByText('Customer 1')
    expect(mockSearch).toHaveBeenCalledTimes(1)
    await user.type(screen.getByRole('searchbox', { name: 'Search warranties' }), 'mehul')
    await act(async () => void vi.advanceTimersByTime(400))
    expect(await screen.findByText('Mehul Shah')).toBeInTheDocument()
    expect(screen.queryByText('Customer 1')).toBeNull()
    expect(mockSearch).toHaveBeenCalledTimes(2) // five keystrokes, one request
    expect(lastCall()).toMatchObject({ q: 'mehul', status: 'covered', offset: 0 })
    expect(where().dataset['search']).toBe('?view=running&q=mehul')
  })

  it('trims what was typed and sends special characters as plain text', async () => {
    mockSearch.mockResolvedValue(many(1, 1))
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    show()
    await screen.findByText('Customer 1')
    await user.type(screen.getByRole('searchbox'), '  100% _x\\ ')
    await act(async () => void vi.advanceTimersByTime(400))
    await waitFor(() => expect(lastCall().q).toBe('100% _x\\'))
  })

  it('starts from a search in the address, and passes a cancel signal', async () => {
    mockSearch.mockResolvedValue(many(1, 1))
    show('/more/warranties?q=satellite')
    await screen.findByText('Customer 1')
    expect(screen.getByRole('searchbox')).toHaveValue('satellite')
    expect(mockSearch.mock.calls[0]![0].q).toBe('satellite')
    expect(mockSearch.mock.calls[0]![0].signal).toBeInstanceOf(AbortSignal)
  })

  it('says nothing matched, in the words of the view, and offers to clear it or look in the customers', async () => {
    mockSearch.mockImplementation(async ({ q }) => (q ? [] : many(1, 2)))
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    show('/more/warranties?view=ended')
    await screen.findByText('Customer 1')
    await user.type(screen.getByRole('searchbox'), 'zzz & 1')
    await act(async () => void vi.advanceTimersByTime(400))
    expect(await screen.findByText(/warranties found for/)).toHaveTextContent('No ended warranties found for “zzz & 1”.')
    expect(screen.getByText(/A warranty only exists once a job is finished/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Look in the customers' })).toHaveAttribute('href', '/customers?q=zzz%20%26%201')
    await user.click(screen.getByRole('button', { name: 'Clear the search' }))
    expect(await screen.findByText('Customer 1')).toBeInTheDocument()
    expect(screen.getByRole('searchbox')).toHaveValue('')
  })

  it('has a clear button only while there is something to clear', async () => {
    mockSearch.mockResolvedValue(many(1, 1))
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    show()
    await screen.findByText('Customer 1')
    expect(screen.queryByRole('button', { name: 'Clear search' })).toBeNull()
    await user.type(screen.getByRole('searchbox'), 'a')
    await user.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(screen.getByRole('searchbox')).toHaveValue('')
    expect(screen.queryByRole('button', { name: 'Clear search' })).toBeNull()
  })

  it('an empty old search is never read as "no match" while a new search loads', async () => {
    mockSearch.mockImplementation(({ q }) => (q === 'later' ? new Promise(() => undefined) : Promise.resolve([])))
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    show('/more/warranties?q=first')
    await screen.findByText(/warranties found for/)
    await user.clear(screen.getByRole('searchbox'))
    await user.type(screen.getByRole('searchbox'), 'later')
    await act(async () => void vi.advanceTimersByTime(400))
    expect(await screen.findByRole('status')).toHaveTextContent('Loading…')
    expect(screen.queryByText(/found for/)).toBeNull()
  })
})

describe('more than one page', () => {
  it('a full page offers "Show more", which asks for the next 50; a short page ends the list', async () => {
    mockSearch.mockImplementation(async ({ offset }) => (offset === 0 ? many(1, WARRANTIES_PAGE_SIZE) : many(1000, 3)))
    const user = userEvent.setup()
    show()
    await screen.findByText('Customer 1')
    expect(items()).toHaveLength(WARRANTIES_PAGE_SIZE)
    await user.click(screen.getByRole('button', { name: 'Show more' }))
    await waitFor(() => expect(items()).toHaveLength(WARRANTIES_PAGE_SIZE + 3))
    expect(lastCall().offset).toBe(WARRANTIES_PAGE_SIZE)
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull()
  })

  it('a short first page has no "Show more"', async () => {
    mockSearch.mockResolvedValue(many(1, 3))
    show()
    await screen.findByText('Customer 1')
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull()
  })

  it('a failed next page is told, and the list stays', async () => {
    mockSearch.mockImplementation(({ offset }) => (offset === 0 ? Promise.resolve(many(1, WARRANTIES_PAGE_SIZE)) : Promise.reject(new ApiError(0, 'Could not load more.'))))
    const user = userEvent.setup()
    show()
    await screen.findByText('Customer 1')
    await user.click(screen.getByRole('button', { name: 'Show more' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load more.')
    expect(items()).toHaveLength(WARRANTIES_PAGE_SIZE)
  })
})
