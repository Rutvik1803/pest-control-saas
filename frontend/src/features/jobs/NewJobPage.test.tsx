import { act, fireEvent, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { fetchMe, type Role } from '@/features/auth/api'
import { RequireAuth } from '@/features/auth/guards'
import { getCustomer, listCustomers, type Customer } from '@/features/customers/api'
import { listServices, type Service } from '@/features/prices/api'
import { calculateQuote, type QuoteResult } from '@/features/quote/api'
import { listTechnicians } from '@/features/team/api'
import { renderApp } from '@/test/renderApp'

import { createJob, type Job } from './api'
import { NewJobPage } from './NewJobPage'

vi.mock('@/features/customers/api', async (original) => ({ ...(await original<typeof import('@/features/customers/api')>()), listCustomers: vi.fn(), getCustomer: vi.fn() }))
vi.mock('@/features/prices/api', async (original) => ({ ...(await original<typeof import('@/features/prices/api')>()), listServices: vi.fn() }))
vi.mock('@/features/quote/api', () => ({ calculateQuote: vi.fn() }))
vi.mock('@/features/team/api', () => ({ listTechnicians: vi.fn() }))
vi.mock('@/features/overview/api', () => ({ fetchOverview: vi.fn().mockResolvedValue({ today: '2026-12-21' }) }))
vi.mock('./api', async (original) => ({ ...(await original<typeof import('./api')>()), createJob: vi.fn() }))
vi.mock('@/features/auth/api', () => ({ fetchMe: vi.fn(), login: vi.fn(), logout: vi.fn(), changePassword: vi.fn() }))

const mockList = vi.mocked(listCustomers)
const mockGetCustomer = vi.mocked(getCustomer)
const mockServices = vi.mocked(listServices)
const mockTechs = vi.mocked(listTechnicians)
const mockQuote = vi.mocked(calculateQuote)
const mockCreate = vi.mocked(createJob)

const customer = (id: number, over: Partial<Customer> = {}): Customer => ({ id, name: `Customer ${id}`, phone: `98765${10000 + id}`, address: null, area: 'Satellite', notes: null, whatsapp_opt_out: false, created_at: '2026-12-01T10:00:00Z', ...over })
const MEHUL = customer(7, { name: 'Mehul Shah', phone: '9876543210' })
const COCKROACH: Service = { id: 1, name: 'Cockroach - drilling', pest_type: 'cockroach', rate_per_sqft: '2.50', warranty_months: 24, is_active: true }
const TERMITE: Service = { id: 2, name: 'Termite - drilling', pest_type: 'termite', rate_per_sqft: '12.00', warranty_months: 60, is_active: true }
const PRICE: QuoteResult = {
  lines: [{ service_id: 1, service_name: 'Cockroach - drilling', area_sqft: '1200.00', rate_per_sqft: '2.50', amount: '3000.00', warranty_months: 24 }],
  total: '3000.00', technician_cut: '150.00', owner_keeps: '2850.00', // a stray pay figure: the form must never show it
}
const MADE = { id: 55, customer: { id: 7 } } as unknown as Job

function show(role: Role = 'owner', entry: Parameters<typeof renderApp>[1] = '/jobs/new') {
  vi.mocked(fetchMe).mockResolvedValue({ id: 1, name: 'Asha', role, business_id: 3 })
  return renderApp(
    <Routes>
      <Route element={<RequireAuth />}>
        <Route path="/jobs/new" element={<NewJobPage />} />
        <Route path="/jobs/:id" element={<h1>Job page</h1>} />
        <Route path="/jobs" element={<h1>Jobs page</h1>} />
        <Route path="/customers/:id" element={<h1>Customer page</h1>} />
      </Route>
    </Routes>,
    entry,
  )
}
const setup = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
const settle = () => act(async () => void vi.advanceTimersByTime(500))
const dateBox = () => screen.getByLabelText('Date of the visit') as HTMLInputElement
const saveButton = () => screen.getByRole('button', { name: /save as quote|schedule job|saving/i })
const outcomeText = () => screen.getByText(/saved as a quote|will be scheduled|Choose both/)

async function pickMehul(user: ReturnType<typeof setup>) {
  await user.type(await screen.findByLabelText('Find the customer'), 'meh')
  await settle()
  await user.click(await screen.findByRole('button', { name: /Mehul Shah/ }))
}
async function fillWork(user: ReturnType<typeof setup>, id = '1', sqft = '1200') {
  await user.selectOptions(await screen.findByRole('combobox', { name: 'Service' }), id)
  await user.type(screen.getByLabelText('Area (square feet)'), sqft)
  await settle()
}

beforeEach(() => {
  // The phone's clock is set to a different day from the business's "today" (21 December 2026, from the server), so
  // anything that wrongly uses the phone's date is caught on any day this test is run.
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2030-06-15T12:00:00Z') })
  for (const m of [mockList, mockGetCustomer, mockServices, mockTechs, mockQuote, mockCreate]) m.mockReset()
  mockList.mockResolvedValue([MEHUL])
  mockServices.mockResolvedValue([COCKROACH, TERMITE])
  mockTechs.mockResolvedValue([{ id: 3, name: 'Imran Khan' }, { id: 5, name: 'Zubin Mistry' }])
  mockQuote.mockResolvedValue(PRICE)
  mockCreate.mockResolvedValue(MADE)
})
afterEach(() => {
  vi.useRealTimers()
})

describe('the new-job form: choosing the customer', () => {
  it('starts empty, saying what to do, and asks the server nothing', async () => {
    show()
    expect(await screen.findByRole('heading', { level: 1, name: 'New job' })).toBeInTheDocument()
    expect(screen.getByText(/Type at least 2 letters/)).toBeInTheDocument()
    expect(mockList).not.toHaveBeenCalled()
    expect(outcomeText()).toHaveTextContent('With no technician or date, it is saved as a quote.')
    expect(saveButton()).toHaveTextContent('Save as quote')
    expect(document.title).toBe('New job · Pest Control')
  })

  it('finds customers after typing stops, and chooses one by tapping', async () => {
    const user = setup()
    show()
    await pickMehul(user)
    expect(mockList).toHaveBeenCalledTimes(1)
    expect(mockList.mock.calls[0]![0]).toMatchObject({ q: 'meh', limit: 8 })
    expect(screen.getByRole('heading', { name: 'Customer' })).toBeInTheDocument()
    expect(screen.getByText('Mehul Shah')).toBeInTheDocument()
    expect(screen.getByText('9876543210 · Satellite')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Change customer' }))
    expect(await screen.findByLabelText('Find the customer')).toBeInTheDocument()
  })

  it('does not search for fewer than 2 letters', async () => {
    const user = setup()
    show()
    await user.type(await screen.findByLabelText('Find the customer'), 'm')
    await settle()
    expect(mockList).not.toHaveBeenCalled()
  })

  it('never offers an erased customer', async () => {
    mockList.mockResolvedValue([customer(3, { name: 'Erased customer #3', phone: '' }), MEHUL])
    const user = setup()
    show()
    await user.type(await screen.findByLabelText('Find the customer'), 'er')
    await settle()
    expect(await screen.findByRole('button', { name: /Mehul Shah/ })).toBeInTheDocument()
    expect(screen.queryByText('Erased customer #3')).toBeNull()
  })

  it('says when nobody matches and offers to add a customer', async () => {
    mockList.mockResolvedValue([])
    const user = setup()
    show()
    await user.type(await screen.findByLabelText('Find the customer'), 'zzz')
    await settle()
    expect(await screen.findByText(/No customer matches/)).toHaveTextContent('“zzz”')
    expect(screen.getByRole('link', { name: 'Add a new customer' })).toHaveAttribute('href', '/customers/new')
  })

  it('says plainly when the search fails, and can try again', async () => {
    mockList.mockImplementationOnce(() => Promise.reject(new ApiError(0, "We can't reach the server. Check your internet connection and try again.")))
    const user = setup()
    show()
    await user.type(await screen.findByLabelText('Find the customer'), 'meh')
    await settle()
    expect(await screen.findByRole('alert')).toHaveTextContent(/can't reach the server/i)
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('button', { name: /Mehul Shah/ })).toBeInTheDocument()
  })

  it('arrives with the customer already chosen when opened from their page', async () => {
    mockGetCustomer.mockResolvedValue(MEHUL)
    show('owner', '/jobs/new?customer=7')
    expect(await screen.findByText('Mehul Shah')).toBeInTheDocument()
    expect(mockGetCustomer).toHaveBeenCalledWith(7, expect.any(AbortSignal))
    expect(screen.getByRole('link', { name: 'Cancel' })).toHaveAttribute('href', '/customers/7')
  })

  it('does not pre-choose an erased customer, and never asks about a bad address', async () => {
    mockGetCustomer.mockResolvedValue({ ...MEHUL, name: 'Erased customer #7', phone: '' })
    show('owner', '/jobs/new?customer=7')
    expect(await screen.findByLabelText('Find the customer')).toBeInTheDocument()
  })
  it.each(['abc', '0', '1e5', '-1'])('ignores ?customer=%s without asking the server', async (raw) => {
    show('owner', `/jobs/new?customer=${raw}`)
    expect(await screen.findByLabelText('Find the customer')).toBeInTheDocument()
    expect(mockGetCustomer).not.toHaveBeenCalled()
  })
})

describe('the new-job form: the work and the price', () => {
  it('shows the server\'s price for the work, and never the technician pay (even if it arrived)', async () => {
    const user = setup()
    show('owner')
    await fillWork(user)
    expect(await screen.findByText('Total to tell the customer')).toBeInTheDocument()
    expect(screen.getByText('₹3,000.00', { selector: 'span.text-3xl' })).toBeInTheDocument()
    expect(screen.queryByText('Technician pay')).toBeNull()
    expect(document.body.textContent).not.toMatch(/150\.00|2,850/)
    expect(mockQuote.mock.calls[0]![0]).toEqual({ lines: [{ service_id: 1, area_sqft: '1200.00' }] })
  })

  it('starts with the services handed over from the calculator, ignoring anything odd', async () => {
    show('owner', { pathname: '/jobs/new', state: { lines: [{ service_id: 2, area_sqft: '850.50' }] } } as never)
    expect(await screen.findByRole('combobox', { name: 'Service' })).toHaveValue('2')
    expect(screen.getByLabelText('Area (square feet)')).toHaveValue('850.50')
  })
  it('starts empty when the hand-over is not what it should be', async () => {
    show('owner', { pathname: '/jobs/new', state: { lines: [{ service_id: '<script>', area_sqft: 1 }] } } as never)
    expect(await screen.findByRole('combobox', { name: 'Service' })).toHaveValue('')
  })

  it('says so when the price list is empty, and when it cannot load', async () => {
    mockServices.mockResolvedValue([])
    show('owner')
    expect(await screen.findByText(/The price list is empty/)).toBeInTheDocument()
  })
  it('can try again when the price list cannot load', async () => {
    mockServices.mockImplementationOnce(() => Promise.reject(new ApiError(0, "We can't reach the server. Check your internet connection and try again.")))
    const user = setup()
    show('owner')
    expect(await screen.findByRole('alert')).toHaveTextContent(/can't reach the server/i)
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('combobox', { name: 'Service' })).toBeInTheDocument()
  })
})

describe('the new-job form: who and when', () => {
  it('offers technicians by name, and a date that cannot be in the past or more than a year ahead', async () => {
    show('owner')
    const select = await screen.findByRole('combobox', { name: 'Technician' })
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['No technician yet', 'Imran Khan', 'Zubin Mistry'])
    await screen.findByRole('button', { name: 'Today' })
    await vi.waitFor(() => expect(dateBox()).toHaveAttribute('min', '2026-12-21'))
    expect(dateBox()).toHaveAttribute('max', '2027-12-22')
  })

  it('has Today and Tomorrow buttons (in the business\'s own time zone), and a way to clear the date', async () => {
    const user = setup()
    show('owner')
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Today' })).toBeEnabled())
    await user.click(screen.getByRole('button', { name: 'Tomorrow' }))
    expect(dateBox().value).toBe('2026-12-22')
    await user.click(screen.getByRole('button', { name: 'Today' }))
    expect(dateBox().value).toBe('2026-12-21')
    await user.click(screen.getByRole('button', { name: 'Clear date' }))
    expect(dateBox().value).toBe('')
  })

  it('says what will happen: scheduled with both, a quote with one or none', async () => {
    const user = setup()
    show('owner')
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Today' })).toBeEnabled())
    await user.selectOptions(screen.getByRole('combobox', { name: 'Technician' }), '3')
    expect(outcomeText()).toHaveTextContent('Choose both a technician and a date to schedule it. With only one, it is saved as a quote.')
    expect(saveButton()).toHaveTextContent('Save as quote')
    await user.click(screen.getByRole('button', { name: 'Tomorrow' }))
    expect(outcomeText()).toHaveTextContent('This will be scheduled for Tuesday, 22 December 2026 with Imran Khan. A WhatsApp confirmation reminder is prepared for the day before.')
    expect(saveButton()).toHaveTextContent('Schedule job')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Technician' }), '')
    expect(saveButton()).toHaveTextContent('Save as quote')
  })

  it('refuses a past date and a date more than a year away, as soon as it is chosen', async () => {
    show('owner')
    await vi.waitFor(() => expect(dateBox()).toHaveAttribute('min', '2026-12-21'))
    fireEvent.change(dateBox(), { target: { value: '2026-12-20' } })
    expect(await screen.findByText('The date cannot be in the past.')).toBeInTheDocument()
    fireEvent.change(dateBox(), { target: { value: '2028-01-01' } })
    expect(await screen.findByText('The date cannot be more than a year away.')).toBeInTheDocument()
    fireEvent.change(dateBox(), { target: { value: '2026-12-25' } })
    expect(screen.queryByText(/The date cannot be/)).toBeNull()
  })
})

describe('saving', () => {
  it('asks for the customer and the work first, and sends nothing', async () => {
    const user = setup()
    show('owner')
    await user.click(await screen.findByRole('button', { name: 'Save as quote' }))
    expect(await screen.findByText('Choose the customer.')).toBeInTheDocument()
    expect(screen.getByText('Choose a service and type the square feet for every service.')).toBeInTheDocument()
    expect(mockCreate).not.toHaveBeenCalled()
  })

  it('saves a quote with exactly what was chosen and nothing more, then opens the job with a notice', async () => {
    const user = setup()
    const { queryClient } = show('owner')
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
    await pickMehul(user)
    await fillWork(user)
    await user.click(saveButton())
    expect(await screen.findByRole('heading', { name: 'Job page' })).toBeInTheDocument()
    expect(mockCreate).toHaveBeenCalledWith({ customer_id: 7, lines: [{ service_id: 1, area_sqft: '1200.00' }] }) // no technician, date or notes
    expect(JSON.parse(screen.getByTestId('where').dataset['state']!)).toEqual({ created: true })
    expect(screen.getByTestId('where')).toHaveTextContent('/jobs/55')
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['jobs'] })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['customer', 7, 'jobs'] })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['overview'] })
  })

  it('schedules a job with a technician, a date and notes', async () => {
    const user = setup()
    show('owner')
    await pickMehul(user)
    await fillWork(user)
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Tomorrow' })).toBeEnabled())
    await user.selectOptions(screen.getByRole('combobox', { name: 'Technician' }), '5')
    await user.click(screen.getByRole('button', { name: 'Tomorrow' }))
    await user.type(screen.getByLabelText('Notes for the technician (optional)'), '  Ring the bell twice  ')
    await user.click(saveButton())
    await screen.findByRole('heading', { name: 'Job page' })
    expect(mockCreate).toHaveBeenCalledWith({ customer_id: 7, lines: [{ service_id: 1, area_sqft: '1200.00' }], technician_id: 5, scheduled_date: '2026-12-22', notes: '  Ring the bell twice  ' })
  })

  it('works the same for staff (the technician list is names only)', async () => {
    const user = setup()
    show('staff')
    await pickMehul(user)
    await fillWork(user)
    await user.click(saveButton())
    await screen.findByRole('heading', { name: 'Job page' })
    expect(mockTechs).toHaveBeenCalled()
  })

  it('refuses over-long notes and characters the server cannot store', async () => {
    const user = setup()
    show('owner')
    await pickMehul(user)
    await fillWork(user)
    fireEvent.change(screen.getByLabelText('Notes for the technician (optional)'), { target: { value: 'x'.repeat(2001) } })
    await user.click(saveButton())
    expect(await screen.findByText('Use at most 2000 characters.')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Notes for the technician (optional)'), { target: { value: 'bad\u0000text' } })
    await user.click(saveButton())
    expect(await screen.findByText('That contains a character that cannot be saved.')).toBeInTheDocument()
    expect(mockCreate).not.toHaveBeenCalled()
  })

  it('cannot be saved twice at once', async () => {
    let finish!: () => void
    mockCreate.mockReturnValue(new Promise((resolve) => (finish = () => resolve(MADE))))
    const user = setup()
    show('owner')
    await pickMehul(user)
    await fillWork(user)
    await user.click(saveButton())
    const working = await screen.findByRole('button', { name: 'Saving…' })
    expect(working).toBeDisabled()
    await user.click(working)
    expect(mockCreate).toHaveBeenCalledTimes(1)
    await act(async () => finish())
  })
})

describe('two quick presses', () => {
  it('make one job, even when the second comes before the screen has changed', async () => {
    mockCreate.mockReturnValue(new Promise(() => {}))
    const user = setup()
    show('owner')
    await pickMehul(user)
    await fillWork(user)
    const button = saveButton()
    await act(async () => {
      button.click()
      button.click()
    })
    expect(mockCreate).toHaveBeenCalledTimes(1)
  })
})

describe('when the server says no', () => {
  async function trySave(error: Error) {
    mockCreate.mockImplementation(() => Promise.reject(error))
    const user = setup()
    show('owner')
    await pickMehul(user)
    await fillWork(user)
    await user.click(saveButton())
  }

  it('puts a date problem under the date', async () => {
    await trySave(new ApiError(422, 'The date is in the past.'))
    expect(await screen.findByText('The date is in the past.')).toBeInTheDocument()
    expect(dateBox()).toHaveAttribute('aria-invalid', 'true')
  })
  it('puts a missing customer under the customer, and an erased one too (in the server\'s words)', async () => {
    await trySave(new ApiError(409, "This customer's data was erased. Add them as a new customer instead."))
    expect(await screen.findByText(/data was erased. Add them as a new customer instead/)).toBeInTheDocument()
  })
  it('puts a missing technician under the technician', async () => {
    await trySave(new ApiError(404, 'Technician not found.'))
    expect(await screen.findByText('Technician not found.')).toBeInTheDocument()
  })
  it('shows a service that was switched off meanwhile as a message at the top', async () => {
    await trySave(new ApiError(404, 'Service not found (line 1).'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Service not found (line 1).')
  })
  it('shows a fixed sentence for a server error, never its details', async () => {
    await trySave(new ApiError(500, 'Something went wrong on our side. Please try again in a moment.'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong on our side')
  })
  it('shows a fixed sentence for an unexpected failure', async () => {
    await trySave(new Error('TypeError: x at secret/path.ts:1'))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Something went wrong. Please try again.')
    expect(alert).not.toHaveTextContent(/secret/)
  })
  it('shows nothing of its own when the session has ended', async () => {
    await trySave(new ApiError(401, 'Not authenticated.'))
    await act(async () => undefined)
    expect(screen.queryByText('Not authenticated.')).toBeNull()
  })
  it('keeps everything typed so that it can be tried again', async () => {
    await trySave(new ApiError(0, "We can't reach the server. Check your internet connection and try again."))
    expect(await screen.findByRole('alert')).toHaveTextContent(/can't reach the server/i)
    expect(screen.getByLabelText('Area (square feet)')).toHaveValue('1200')
    expect(screen.getByText('Mehul Shah')).toBeInTheDocument()
    expect(saveButton()).toBeEnabled()
  })
})
