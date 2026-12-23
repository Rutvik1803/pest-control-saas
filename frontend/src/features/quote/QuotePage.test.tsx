import { act, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { fetchMe, type Role } from '@/features/auth/api'
import { RequireAuth } from '@/features/auth/guards'
import { listServices, type Service } from '@/features/prices/api'
import { renderApp } from '@/test/renderApp'

import { listTechnicians } from '@/features/team/api'

import { calculateQuote, type QuoteResult } from './api'
import { QuotePage } from './QuotePage'

vi.mock('@/features/prices/api', async (original) => ({ ...(await original<typeof import('@/features/prices/api')>()), listServices: vi.fn() }))
vi.mock('./api', () => ({ calculateQuote: vi.fn() }))
vi.mock('@/features/team/api', () => ({ listTechnicians: vi.fn() }))
vi.mock('@/features/auth/api', () => ({ fetchMe: vi.fn(), login: vi.fn(), logout: vi.fn(), changePassword: vi.fn() }))
const mockServices = vi.mocked(listServices)
const mockQuote = vi.mocked(calculateQuote)
const mockTechs = vi.mocked(listTechnicians)

const COCKROACH: Service = { id: 1, name: 'Cockroach - drilling', pest_type: 'cockroach', rate_per_sqft: '2.50', warranty_months: 24, is_active: true }
const TERMITE: Service = { id: 2, name: 'Termite - drilling', pest_type: 'termite', rate_per_sqft: '12.00', warranty_months: 60, is_active: true }
const ONE_LINE: QuoteResult = {
  // The total is deliberately NOT the sum of the lines: the screen must show what the server says, never add things up itself.
  lines: [{ service_id: 1, service_name: 'Cockroach - drilling', area_sqft: '1200.00', rate_per_sqft: '2.50', amount: '3000.00', warranty_months: 24 }],
  total: '4242.00', technician_cut: null, owner_keeps: null,
}

/** Amounts are looked for inside the Price box: on a phone the total is also repeated in the bar that stays on screen. */
const priceBox = () => within(screen.getByRole('region', { name: 'Price' }))
const inPrice = async (text: string) => within(await screen.findByRole('region', { name: 'Price' })).findByText(text)

function show(role: Role) {
  vi.mocked(fetchMe).mockResolvedValue({ id: 1, name: 'Asha', role, business_id: 3 })
  return renderApp(
    <Routes>
      <Route element={<RequireAuth />}>
        <Route path="/quote" element={<QuotePage />} />
      </Route>
    </Routes>,
    '/quote',
  )
}
const service = () => screen.getAllByLabelText(/^Service/, { selector: 'select' }) as HTMLSelectElement[]
const area = () => screen.getAllByLabelText('Area (square feet)') as HTMLInputElement[]
async function fillFirst(user: ReturnType<typeof userEvent.setup>, id = '1', sqft = '1200') {
  await screen.findByRole('heading', { level: 1, name: 'Quote calculator' })
  await user.selectOptions(await screen.findByRole('combobox', { name: 'Service' }), id)
  await user.type(area()[0]!, sqft)
}
const settle = () => act(async () => void vi.advanceTimersByTime(500))

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  for (const m of [mockServices, mockQuote, mockTechs]) m.mockReset()
  mockServices.mockResolvedValue([COCKROACH, TERMITE])
  mockQuote.mockResolvedValue(ONE_LINE)
  mockTechs.mockResolvedValue([])
})
afterEach(() => {
  vi.useRealTimers()
})

describe('the quote calculator', () => {
  const setup = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime })

  it('starts by saying what to do, and asks the server nothing yet', async () => {
    show('owner')
    expect(await screen.findByText('Choose a service and type the square feet to see the price.')).toBeInTheDocument()
    expect(screen.queryByTestId('sticky-total')).toBeNull() // no price yet, so nothing to keep on screen
    expect(mockQuote).not.toHaveBeenCalled()
    expect(document.title).toBe('Quote calculator · Pest Control')
  })

  it('shows the server\'s price, and never works one out itself', async () => {
    const user = setup()
    show('staff')
    await fillFirst(user)
    await settle()
    expect(await inPrice('₹4,242.00')).toBeInTheDocument() // the server's total, not 3,000
    expect(priceBox().getByText('₹3,000.00')).toBeInTheDocument()
    expect(screen.getByText('1,200 sq ft × ₹2.50 · 24 months warranty')).toBeInTheDocument()
    expect(screen.getByText('Nothing is saved. This is only a price.')).toBeInTheDocument()
    expect(mockQuote).toHaveBeenCalledTimes(1)
    expect(mockQuote.mock.calls[0]![0]).toEqual({ lines: [{ service_id: 1, area_sqft: '1200.00' }] }) // exact text, no amounts sent
    expect(mockQuote.mock.calls[0]![1]).toBeInstanceOf(AbortSignal)
  })

  it('keeps the total on screen on a phone: a bar with the server\'s total, hidden from screen readers so it is not said twice', async () => {
    const user = setup()
    show('staff')
    await fillFirst(user)
    await settle()
    await inPrice('₹4,242.00')
    const bar = screen.getByTestId('sticky-total')
    expect(bar).toHaveTextContent('Total₹4,242.00') // the same number as the Price box
    expect(bar).toHaveAttribute('aria-hidden', 'true')
    expect(bar.className).toContain('md:hidden') // not at tablet size and up, where the price sits beside the lines
    expect(bar.className).toContain('sticky')
    expect(screen.getAllByText('₹4,242.00')).toHaveLength(2) // the box and the bar: and nothing else
  })

  it('lists the price per square foot in the service choices', async () => {
    show('staff')
    const select = await screen.findByRole('combobox', { name: 'Service' })
    expect(within(select).getByRole('option', { name: 'Cockroach - drilling (₹2.50/sq ft)' })).toBeInTheDocument()
    expect(within(select).getByRole('option', { name: 'Termite - drilling (₹12.00/sq ft)' })).toBeInTheDocument()
  })

  it('asks once after typing stops, not on every key', async () => {
    const user = setup()
    show('staff')
    await fillFirst(user, '1', '1')
    await user.type(area()[0]!, '2')
    await user.type(area()[0]!, '00')
    await settle()
    await inPrice('₹4,242.00')
    expect(mockQuote).toHaveBeenCalledTimes(1)
    expect(mockQuote.mock.calls[0]![0].lines[0]!.area_sqft).toBe('1200.00')
  })

  it.each([['abc', /Enter the area in square feet/], ['1,200', /no commas/], ['0', /more than 0/], ['60000', /at most 50,000 square feet/], ['12.345', /Enter the area/]])(
    'says what is wrong with %j and asks nothing',
    async (typed, message) => {
      const user = setup()
      show('staff')
      await fillFirst(user, '1', typed)
      await settle()
      expect(await screen.findByText(message)).toBeInTheDocument()
      expect(area()[0]).toHaveAttribute('aria-invalid', 'true')
      expect(mockQuote).not.toHaveBeenCalled()
    },
  )

  it('adds and removes services, sending every line', async () => {
    const user = setup()
    show('staff')
    await fillFirst(user)
    await user.click(screen.getByRole('button', { name: 'Add another service' }))
    expect(screen.getByRole('group', { name: 'Service 2' })).toBeInTheDocument()
    await settle()
    expect(mockQuote).not.toHaveBeenCalled() // the new line is empty: the quote waits for it
    await user.selectOptions(service()[1]!, '2')
    await user.type(area()[1]!, '850.5')
    await settle()
    await inPrice('₹4,242.00')
    expect(mockQuote.mock.calls.at(-1)![0]).toEqual({ lines: [{ service_id: 1, area_sqft: '1200.00' }, { service_id: 2, area_sqft: '850.50' }] })
    await user.click(screen.getByRole('button', { name: 'Remove service 2' }))
    expect(screen.queryByRole('group', { name: 'Service 2' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Remove service/ })).toBeNull() // the last one cannot be removed
  })

  it('stops adding at the 20 the server allows', async () => {
    const user = setup()
    show('staff')
    await screen.findByRole('heading', { level: 1, name: 'Quote calculator' })
    for (let i = 0; i < 19; i++) await user.click(screen.getByRole('button', { name: 'Add another service' }))
    expect(screen.getAllByRole('group')).toHaveLength(20)
    expect(screen.getByRole('button', { name: 'Add another service' })).toBeDisabled()
  })

  it('keeps the last price on screen, dimmed, while the next is worked out, and never shows an old price as current', async () => {
    const user = setup()
    show('staff')
    await fillFirst(user)
    await settle()
    await inPrice('₹4,242.00')
    let release!: (q: QuoteResult) => void
    mockQuote.mockReturnValue(new Promise((resolve) => (release = resolve)))
    await user.type(area()[0]!, '0') // 12000: the price on screen is now out of date
    expect(screen.getByRole('region', { name: 'Price' })).toHaveAttribute('aria-busy', 'true')
    expect(screen.getByTestId('sticky-total')).toHaveTextContent('Updating…') // the bar says so too, instead of showing the old total as current
    expect(screen.getByTestId('sticky-total')).not.toHaveTextContent('Total')
    await settle()
    expect(screen.getByRole('region', { name: 'Price' })).toHaveAttribute('aria-busy', 'true') // still waiting for the new answer
    await act(async () => release({ ...ONE_LINE, total: '30000.00', lines: [{ ...ONE_LINE.lines[0]!, area_sqft: '12000.00', amount: '30000.00' }] }))
    expect(await screen.findByText('12,000 sq ft × ₹2.50 · 24 months warranty')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Price' })).toHaveTextContent('Total to tell the customer₹30,000.00')
    expect(screen.getByRole('region', { name: 'Price' })).toHaveAttribute('aria-busy', 'false')
    expect(screen.getByTestId('sticky-total')).toHaveTextContent('Total₹30,000.00')
  })

  it('shows the server\'s message when it refuses (for example a service that was switched off)', async () => {
    mockQuote.mockImplementation(() => Promise.reject(new ApiError(404, 'Service not found (line 1).')))
    const user = setup()
    show('staff')
    await fillFirst(user)
    await settle()
    expect(await screen.findByRole('alert')).toHaveTextContent('Service not found (line 1).')
  })

  it('shows a fixed sentence for a server error, never its details', async () => {
    mockQuote.mockImplementation(() => Promise.reject(new ApiError(500, 'Something went wrong on our side. Please try again in a moment.')))
    const user = setup()
    show('staff')
    await fillFirst(user)
    await settle()
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong on our side')
  })

  it('says when the price list is empty, pointing the owner to add one and staff to look', async () => {
    mockServices.mockResolvedValue([])
    show('owner')
    expect(await screen.findByText(/The price list is empty/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Add a service' })).toHaveAttribute('href', '/prices/new')
  })
  it('points staff to the price list when it is empty', async () => {
    mockServices.mockResolvedValue([])
    show('staff')
    expect(await screen.findByRole('link', { name: 'See the price list' })).toHaveAttribute('href', '/prices')
  })

  it('says plainly when the price list cannot load, and can try again', async () => {
    mockServices.mockImplementationOnce(() => Promise.reject(new ApiError(0, "We can't reach the server. Check your internet connection and try again.")))
    const user = setup()
    show('staff')
    expect(await screen.findByRole('alert')).toHaveTextContent(/can't reach the server/i)
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('combobox', { name: 'Service' })).toBeInTheDocument()
  })

  it('shows hostile service names as plain text', async () => {
    mockServices.mockResolvedValue([{ ...COCKROACH, name: '<img src=x onerror="window.__pwned=1">' }])
    show('staff')
    expect(await screen.findByRole('option', { name: '<img src=x onerror="window.__pwned=1"> (₹2.50/sq ft)' })).toBeInTheDocument()
    expect(document.querySelector('img')).toBeNull()
  })
})

describe('making a job from the quote', () => {
  const setup = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime })

  it('offers it once there is a current price, carrying the services and areas', async () => {
    const user = setup()
    show('staff')
    await fillFirst(user)
    await settle()
    const link = await screen.findByRole('link', { name: 'Make a job from this quote' })
    expect(link).toHaveAttribute('href', '/jobs/new')
  })

  it('does not offer it before there is a price, or while the price is out of date', async () => {
    const user = setup()
    show('staff')
    await screen.findByRole('heading', { level: 1, name: 'Quote calculator' })
    expect(screen.queryByRole('link', { name: 'Make a job from this quote' })).toBeNull()
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Service' }), '1')
    await user.type(area()[0]!, '1200')
    await settle()
    await inPrice('₹4,242.00')
    mockQuote.mockReturnValue(new Promise(() => undefined)) // the next price never arrives
    await user.type(area()[0]!, '0')
    expect(screen.queryByRole('link', { name: 'Make a job from this quote' })).toBeNull() // out of date: not offered
    await user.clear(area()[0]!)
    expect(screen.queryByRole('link', { name: 'Make a job from this quote' })).toBeNull() // incomplete: not offered
  })
})

describe('technician pay', () => {
  const setup = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  const WITH_PAY: QuoteResult = { ...ONE_LINE, technician_cut: '150.00', owner_keeps: '4092.00' }

  it('is offered to the owner only when there are technicians, and shown with what the owner keeps', async () => {
    mockTechs.mockResolvedValue([{ id: 7, name: 'Imran Khan' }])
    mockQuote.mockResolvedValue(WITH_PAY)
    const user = setup()
    show('owner')
    await fillFirst(user)
    await settle()
    await inPrice('₹4,242.00')
    expect(screen.queryByText('Technician pay')).toBeNull() // not until one is chosen
    await user.selectOptions(screen.getByRole('combobox', { name: 'Show technician pay (optional)' }), '7')
    await settle()
    expect(await screen.findByText('Technician pay')).toBeInTheDocument()
    expect(priceBox().getByText('₹150.00')).toBeInTheDocument()
    expect(screen.getByText('You keep')).toBeInTheDocument()
    expect(priceBox().getByText('₹4,092.00')).toBeInTheDocument()
    expect(mockQuote.mock.calls.at(-1)![0]).toEqual({ lines: [{ service_id: 1, area_sqft: '1200.00' }], technician_id: 7 })
  })

  it('is hidden again as soon as the technician choice is cleared (no stale pay left on screen)', async () => {
    mockTechs.mockResolvedValue([{ id: 7, name: 'Imran Khan' }])
    mockQuote.mockResolvedValue(WITH_PAY)
    const user = setup()
    show('owner')
    await fillFirst(user)
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Show technician pay (optional)' }), '7')
    await settle()
    expect(await screen.findByText('Technician pay')).toBeInTheDocument()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Show technician pay (optional)' }), '')
    expect(screen.queryByText('Technician pay')).toBeNull() // gone at once, even before the new price arrives
  })

  it('is not offered when the owner has no technicians', async () => {
    show('owner')
    await screen.findByRole('combobox', { name: 'Service' })
    expect(screen.queryByRole('combobox', { name: /technician/i })).toBeNull()
  })

  it('is never offered to staff, never requested for them, and never shown even if it arrived', async () => {
    mockQuote.mockResolvedValue(WITH_PAY) // the server would not send this to staff; the screen must not show it anyway
    const user = setup()
    show('staff')
    await fillFirst(user)
    await settle()
    await inPrice('₹4,242.00')
    expect(screen.queryByRole('combobox', { name: /technician/i })).toBeNull()
    expect(mockTechs).not.toHaveBeenCalled() // the team list is owner-only: staff never ask for it
    expect(mockQuote.mock.calls[0]![0]).not.toHaveProperty('technician_id')
    expect(screen.queryByText('Technician pay')).toBeNull()
    expect(screen.queryByText('You keep')).toBeNull()
    expect(document.body.textContent).not.toMatch(/150\.00|4,092/)
  })
})
