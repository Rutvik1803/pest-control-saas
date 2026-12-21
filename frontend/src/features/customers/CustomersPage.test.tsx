import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { renderApp } from '@/test/renderApp'

import { listCustomers, PAGE_SIZE, type Customer } from './api'
import { CustomersPage } from './CustomersPage'

vi.mock('./api', async (original) => ({ ...(await original<typeof import('./api')>()), listCustomers: vi.fn() }))
vi.mock('@/features/auth/api', () => ({
  fetchMe: vi.fn().mockResolvedValue({ id: 1, name: 'Asha', role: 'owner', business_id: 3 }),
  login: vi.fn(), logout: vi.fn(), changePassword: vi.fn(),
}))
const mockList = vi.mocked(listCustomers)

const customer = (n: number, over: Partial<Customer> = {}): Customer => ({
  id: n, name: `Customer ${n}`, phone: `98765${String(10000 + n)}`, address: null, area: null, notes: null,
  whatsapp_opt_out: false, created_at: '2026-12-01T10:00:00Z', ...over,
})
const many = (from: number, count: number) => Array.from({ length: count }, (_, i) => customer(from + i))

function show(entry = '/customers') {
  return renderApp(
    <Routes>
      <Route path="/customers" element={<CustomersPage />} />
      <Route path="/customers/new" element={<h1>New customer page</h1>} />
    </Routes>,
    entry,
  )
}
const items = () => within(screen.getByRole('list')).getAllByRole('listitem')
const where = () => screen.getByTestId('where')

beforeEach(() => {
  mockList.mockReset()
})

describe('the customer list', () => {
  it('says it is loading, accessibly', async () => {
    mockList.mockReturnValue(new Promise(() => undefined))
    show()
    expect(await screen.findByRole('status')).toHaveTextContent('Loading customers…')
    expect(screen.getByRole('heading', { level: 1, name: 'Customers' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /add customer/i })).toHaveAttribute('href', '/customers/new')
  })

  it('shows each customer with a call link, the place, and a mark when they opted out of WhatsApp', async () => {
    mockList.mockResolvedValue([
      customer(1, { name: 'Mehul Shah', phone: '9876543210', area: 'Satellite', address: '12 Shyamal Society' }),
      customer(2, { name: 'Asha Patel', phone: '+919000000001', whatsapp_opt_out: true }),
    ])
    show()
    expect(await screen.findByText('Mehul Shah')).toBeInTheDocument()
    const first = items()[0]!
    expect(within(first).getByRole('link', { name: 'Call Mehul Shah on 9876543210' })).toHaveAttribute('href', 'tel:9876543210')
    expect(first).toHaveTextContent('Satellite · 12 Shyamal Society')
    expect(first).not.toHaveTextContent('No WhatsApp')
    expect(items()[1]).toHaveTextContent('No WhatsApp')
    expect(within(items()[1]!).getByRole('link', { name: /^Call/ })).toHaveAttribute('href', 'tel:+919000000001')
  })

  it('opens the customer\'s own page from the name', async () => {
    mockList.mockResolvedValue([customer(42, { name: 'Mehul Shah' })])
    show()
    const link = await screen.findByRole('link', { name: 'Mehul Shah' })
    expect(link).toHaveAttribute('href', '/customers/42')
  })

  it('shows an erased customer without an empty phone line, and not as a call link', async () => {
    mockList.mockResolvedValue([customer(3, { name: 'Erased customer #3', phone: '' })])
    show()
    const row = (await screen.findByText('Erased customer #3')).closest('li')!
    expect(within(row).queryByRole('link', { name: /^Call/ })).toBeNull()
    expect(row.querySelectorAll('p')).toHaveLength(1) // just the name
  })

  it('never shows the private notes in the list', async () => {
    mockList.mockResolvedValue([customer(1, { notes: 'owes us money, difficult client' })])
    show()
    await screen.findByText('Customer 1')
    expect(document.body.textContent).not.toMatch(/difficult client/)
  })

  it('shows hostile names and addresses as plain text, and makes no link from a odd phone value', async () => {
    mockList.mockResolvedValue([customer(1, { name: '<img src=x onerror="window.__pwned=1">', phone: 'javascript:alert(1)', address: '<b>bold</b>' })])
    show()
    expect(await screen.findByText('<img src=x onerror="window.__pwned=1">')).toBeInTheDocument()
    expect(screen.getByText(/<b>bold<\/b>/)).toBeInTheDocument()
    expect(document.querySelector('main img, li img')).toBeNull()
    expect(within(items()[0]!).queryByRole('link', { name: /^Call/ })).toBeNull() // not a plain number: no call link
    expect(items()[0]).toHaveTextContent('javascript:alert(1)')
  })

  it('announces how many customers are shown', async () => {
    mockList.mockResolvedValue(many(1, 3))
    show()
    expect(await screen.findByText('3 customers shown')).toBeInTheDocument()
  })

  it('first time: invites adding the first customer', async () => {
    mockList.mockResolvedValue([])
    show()
    expect(await screen.findByText(/No customers yet/)).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: /add customer/i }).length).toBe(2) // the header and this message
    expect(screen.queryByRole('list')).toBeNull()
  })

  it('says plainly when it cannot load, and can try again', async () => {
    mockList.mockImplementationOnce(() => Promise.reject(new ApiError(0, "We can't reach the server. Check your internet connection and try again.")))
    mockList.mockResolvedValue(many(1, 2))
    const user = userEvent.setup()
    show()
    expect(await screen.findByRole('alert')).toHaveTextContent(/can't reach the server/i)
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Customer 1')).toBeInTheDocument()
  })

  it('shows the "added" notice once, and clears it from the history so a refresh will not repeat it', async () => {
    mockList.mockResolvedValue(many(1, 2))
    show({ pathname: '/customers', state: { added: 'Mehul Shah' } } as never)
    expect(await screen.findByText('Added Mehul Shah.')).toBeInTheDocument()
    await waitFor(() => expect(JSON.parse(where().dataset['state']!)).toBeNull())
    expect(screen.getByText('Added Mehul Shah.')).toBeInTheDocument()
  })
})

describe('searching', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('asks the server once, after typing stops, and shows what it found', async () => {
    mockList.mockImplementation(async ({ q }) => (q === 'mehul' ? [customer(7, { name: 'Mehul Shah' })] : many(1, 3)))
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    show()
    await screen.findByText('Customer 1')
    expect(mockList).toHaveBeenCalledTimes(1)
    expect(mockList.mock.calls[0]![0]).toMatchObject({ q: '', offset: 0 })

    await user.type(screen.getByRole('searchbox', { name: 'Search customers' }), 'mehul')
    await act(async () => void vi.advanceTimersByTime(400))
    expect(await screen.findByText('Mehul Shah')).toBeInTheDocument()
    expect(screen.queryByText('Customer 1')).toBeNull()
    expect(mockList).toHaveBeenCalledTimes(2) // five keystrokes, one request
    expect(mockList.mock.calls[1]![0]).toMatchObject({ q: 'mehul', offset: 0 })
    expect(where().dataset['search']).toBe('?q=mehul') // a refresh keeps the search
  })

  it('searches for what was typed, trimmed, and puts no "%" or odd characters through any special handling', async () => {
    mockList.mockResolvedValue(many(1, 1))
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    show()
    await screen.findByText('Customer 1')
    await user.type(screen.getByRole('searchbox'), '  100% _x\\ ')
    await act(async () => void vi.advanceTimersByTime(400))
    await waitFor(() => expect(mockList.mock.calls.at(-1)![0].q).toBe('100% _x\\'))
  })

  it('starts from a search in the address', async () => {
    mockList.mockResolvedValue(many(1, 1))
    show('/customers?q=satellite')
    expect(await screen.findByText('Customer 1')).toBeInTheDocument()
    expect(screen.getByRole('searchbox')).toHaveValue('satellite')
    expect(mockList.mock.calls[0]![0].q).toBe('satellite')
  })

  it('passes a cancel signal, so a slow old search cannot overwrite a newer one', async () => {
    mockList.mockResolvedValue(many(1, 1))
    show()
    await screen.findByText('Customer 1')
    expect(mockList.mock.calls[0]![0].signal).toBeInstanceOf(AbortSignal)
  })

  it('says nothing matched, and can show everyone again', async () => {
    mockList.mockImplementation(async ({ q }) => (q ? [] : many(1, 2)))
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    show()
    await screen.findByText('Customer 1')
    await user.type(screen.getByRole('searchbox'), 'zzz')
    await act(async () => void vi.advanceTimersByTime(400))
    expect(await screen.findByText(/No customers match/)).toHaveTextContent('“zzz”')
    await user.click(screen.getByRole('button', { name: 'Show all customers' }))
    expect(await screen.findByText('Customer 1')).toBeInTheDocument()
    expect(screen.getByRole('searchbox')).toHaveValue('')
  })

  it('has a clear button only while there is something to clear', async () => {
    mockList.mockResolvedValue(many(1, 1))
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    show()
    await screen.findByText('Customer 1')
    expect(screen.queryByRole('button', { name: 'Clear search' })).toBeNull()
    await user.type(screen.getByRole('searchbox'), 'a')
    expect(screen.getByRole('button', { name: 'Clear search' })).toBeInTheDocument()
  })

  it('limits the search text to the same 100 characters the server accepts', async () => {
    mockList.mockResolvedValue(many(1, 1))
    show()
    await screen.findByText('Customer 1')
    expect(screen.getByRole('searchbox')).toHaveAttribute('maxlength', '100')
  })
})

describe('more than one page', () => {
  it('shows a "Show more" button after a full page, and loads the next page', async () => {
    mockList.mockImplementation(async ({ offset }) => (offset === 0 ? many(1, PAGE_SIZE) : many(PAGE_SIZE + 1, 3)))
    const user = userEvent.setup()
    show()
    await screen.findByText('Customer 1')
    expect(items()).toHaveLength(PAGE_SIZE)
    await user.click(screen.getByRole('button', { name: 'Show more' }))
    await screen.findByText(`Customer ${PAGE_SIZE + 3}`)
    expect(items()).toHaveLength(PAGE_SIZE + 3)
    expect(mockList.mock.calls[1]![0]).toMatchObject({ offset: PAGE_SIZE })
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull() // a short page is the end
  })

  it('shows no "Show more" when everything fits on one page', async () => {
    mockList.mockResolvedValue(many(1, PAGE_SIZE - 1))
    show()
    await screen.findByText('Customer 1')
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull()
  })

  it('keeps the list and says so if loading more fails', async () => {
    mockList.mockImplementation(async ({ offset }) => {
      if (offset === 0) return many(1, PAGE_SIZE)
      throw new ApiError(0, "We can't reach the server. Check your internet connection and try again.")
    })
    const user = userEvent.setup()
    show()
    await screen.findByText('Customer 1')
    await user.click(screen.getByRole('button', { name: 'Show more' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/can't reach the server/i)
    expect(items()).toHaveLength(PAGE_SIZE)
  })
})
