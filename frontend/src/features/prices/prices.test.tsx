import { act, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { fetchMe, type Role } from '@/features/auth/api'
import { RequireAuth } from '@/features/auth/guards'
import { renderApp } from '@/test/renderApp'

import { createService, listServices, updateService, type Service } from './api'
import { EditServicePage } from './EditServicePage'
import { NewServicePage } from './NewServicePage'
import { PriceListPage } from './PriceListPage'

vi.mock('./api', async (original) => ({ ...(await original<typeof import('./api')>()), listServices: vi.fn(), createService: vi.fn(), updateService: vi.fn() }))
vi.mock('@/features/auth/api', () => ({ fetchMe: vi.fn(), login: vi.fn(), logout: vi.fn(), changePassword: vi.fn() }))
const mockList = vi.mocked(listServices)
const mockCreate = vi.mocked(createService)
const mockUpdate = vi.mocked(updateService)

const COCKROACH: Service = { id: 1, name: 'Cockroach - drilling', pest_type: 'cockroach', rate_per_sqft: '2.50', warranty_months: 24, is_active: true }
const TERMITE: Service = { id: 2, name: 'Termite - drilling', pest_type: 'termite', rate_per_sqft: '12.00', warranty_months: 60, is_active: true }
const OLD: Service = { id: 3, name: 'Gel (old)', pest_type: 'cockroach', rate_per_sqft: '1.25', warranty_months: 0, is_active: false }

function show(role: Role, entry: Parameters<typeof renderApp>[1] = '/prices') {
  vi.mocked(fetchMe).mockResolvedValue({ id: 1, name: 'Asha', role, business_id: 3 })
  return renderApp(
    <Routes>
      <Route element={<RequireAuth />}>
        <Route path="/prices" element={<PriceListPage />} />
        <Route path="/prices/new" element={<NewServicePage />} />
        <Route path="/prices/:id/edit" element={<EditServicePage />} />
      </Route>
    </Routes>,
    entry,
  )
}
const where = () => screen.getByTestId('where')

beforeEach(() => {
  for (const m of [mockList, mockCreate, mockUpdate]) m.mockReset()
  mockList.mockImplementation(async ({ includeInactive }) => (includeInactive ? [COCKROACH, TERMITE, OLD] : [COCKROACH, TERMITE]))
})

describe('the price list', () => {
  it('shows each service with its price, what it treats, and the warranty', async () => {
    show('owner')
    const rows = within(await screen.findByRole('list')).getAllByRole('listitem')
    expect(rows).toHaveLength(2)
    expect(rows[0]).toHaveTextContent('Cockroach - drilling')
    expect(rows[0]).toHaveTextContent('₹2.50 per sq ft · Cockroach')
    expect(rows[0]).toHaveTextContent('24 months warranty')
    expect(rows[1]).toHaveTextContent('₹12.00 per sq ft · Termite')
    expect(rows[1]).toHaveTextContent('60 months warranty')
    expect(document.title).toBe('Price list · Pest Control')
  })

  it('lets the owner add and edit', async () => {
    show('owner')
    expect(await screen.findByRole('link', { name: /add service/i })).toHaveAttribute('href', '/prices/new')
    expect(await screen.findByRole('link', { name: 'Edit Cockroach - drilling' })).toHaveAttribute('href', '/prices/1/edit')
  })

  it('lets staff see prices but offers no way to change them', async () => {
    show('staff')
    await screen.findByText('Cockroach - drilling')
    expect(screen.queryByRole('link', { name: /add service/i })).toBeNull()
    expect(screen.queryByRole('link', { name: /^Edit/ })).toBeNull()
    expect(screen.getByText(/Only the owner can change prices/)).toBeInTheDocument()
  })

  it('shows switched-off services only when asked, marked as switched off', async () => {
    const user = userEvent.setup()
    show('owner')
    await screen.findByText('Cockroach - drilling')
    expect(screen.queryByText('Gel (old)')).toBeNull()
    await user.click(screen.getByRole('checkbox', { name: 'Show services that are switched off' }))
    const old = (await screen.findByText('Gel (old)')).closest('li')!
    expect(old).toHaveTextContent('Switched off')
    expect(old).toHaveTextContent('No warranty')
    expect(mockList).toHaveBeenLastCalledWith(expect.objectContaining({ includeInactive: true }))
  })

  it('uses the singular for one month', async () => {
    mockList.mockResolvedValue([{ ...COCKROACH, warranty_months: 1 }])
    show('owner')
    expect(await screen.findByText('1 month warranty')).toBeInTheDocument()
  })

  it('invites the owner to add the first service, and tells staff the owner will', async () => {
    mockList.mockResolvedValue([])
    show('owner')
    expect(await screen.findByText(/No services yet. Add the services you sell/)).toBeInTheDocument()
  })
  it('tells staff the owner adds them', async () => {
    mockList.mockResolvedValue([])
    show('staff')
    expect(await screen.findByText('No services yet. The owner adds them.')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /add service/i })).toBeNull()
  })

  it('says plainly when it cannot load, and can try again', async () => {
    mockList.mockImplementationOnce(() => Promise.reject(new ApiError(0, "We can't reach the server. Check your internet connection and try again.")))
    const user = userEvent.setup()
    show('owner')
    expect(await screen.findByRole('alert')).toHaveTextContent(/can't reach the server/i)
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Cockroach - drilling')).toBeInTheDocument()
  })

  it('shows a "Saved" notice once, then clears it from the history', async () => {
    show('owner', { pathname: '/prices', state: { saved: 'Gel' } } as never)
    expect(await screen.findByText('Saved Gel.')).toBeInTheDocument()
    await vi.waitFor(() => expect(JSON.parse(where().dataset['state']!)).toBeNull())
    expect(screen.getByText('Saved Gel.')).toBeInTheDocument()
  })

  it('shows hostile service names as plain text', async () => {
    mockList.mockResolvedValue([{ ...COCKROACH, name: '<img src=x onerror="window.__pwned=1">' }])
    show('owner')
    expect(await screen.findByText('<img src=x onerror="window.__pwned=1">')).toBeInTheDocument()
    expect(document.querySelector('li img')).toBeNull()
  })
})

describe('adding a service', () => {
  const field = (name: string) => screen.getByLabelText(name, { exact: false }) as HTMLInputElement
  const save = () => screen.getByRole('button', { name: /save service|saving/i })

  it('has labelled fields with the right keyboards, and hints', async () => {
    show('owner', '/prices/new')
    expect(await screen.findByRole('heading', { level: 1, name: 'Add service' })).toBeInTheDocument()
    expect(field('Price per square foot')).toHaveAttribute('inputmode', 'decimal')
    expect(field('Warranty (months)')).toHaveAttribute('inputmode', 'numeric')
    expect(field('Price per square foot')).toHaveAccessibleDescription('In rupees, for example 2.50.')
    expect(screen.getByRole('combobox', { name: 'What it treats' })).toBeInTheDocument()
    expect(screen.queryByRole('checkbox')).toBeNull() // "sold now" belongs to editing
  })

  it('checks everything before sending anything', async () => {
    const user = userEvent.setup()
    show('owner', '/prices/new')
    await screen.findByRole('heading', { level: 1, name: 'Add service' })
    await user.click(save())
    expect(await screen.findByText('Enter the name of the service.')).toBeInTheDocument()
    expect(screen.getByText('Choose what it treats.')).toBeInTheDocument()
    expect(screen.getByText(/Enter a rate such as 2.50/)).toBeInTheDocument()
    expect(mockCreate).not.toHaveBeenCalled()
  })

  it('saves exact values, refreshes the price list, and returns with a notice', async () => {
    mockCreate.mockResolvedValue({ ...COCKROACH, id: 9, name: 'Rodent - traps', pest_type: 'rodent', rate_per_sqft: '1.50', warranty_months: 6 })
    const user = userEvent.setup()
    const { queryClient } = show('owner', '/prices/new')
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
    await screen.findByRole('heading', { level: 1, name: 'Add service' })
    await user.type(field('Service name'), '  Rodent - traps ')
    await user.selectOptions(screen.getByRole('combobox', { name: 'What it treats' }), 'rodent')
    await user.type(field('Price per square foot'), '1.5')
    await user.clear(field('Warranty (months)'))
    await user.type(field('Warranty (months)'), '6')
    await user.click(save())
    expect(await screen.findByRole('heading', { name: 'Price list' })).toBeInTheDocument()
    expect(mockCreate).toHaveBeenCalledWith({ name: 'Rodent - traps', pest_type: 'rodent', rate_per_sqft: '1.50', warranty_months: 6 })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['services'] })
    expect(await screen.findByText('Saved Rodent - traps.')).toBeInTheDocument()
  })

  it('says so, under the name, when the name is already used', async () => {
    mockCreate.mockImplementation(() => Promise.reject(new ApiError(409, 'You already have a service with that name.')))
    const user = userEvent.setup()
    show('owner', '/prices/new')
    await screen.findByRole('heading', { level: 1, name: 'Add service' })
    await user.type(field('Service name'), 'Cockroach - drilling')
    await user.selectOptions(screen.getByRole('combobox', { name: 'What it treats' }), 'cockroach')
    await user.type(field('Price per square foot'), '2')
    await user.click(save())
    expect(await screen.findByText('You already have a service with that name.')).toBeInTheDocument()
    expect(field('Service name')).toHaveAttribute('aria-invalid', 'true')
    expect(field('Price per square foot').value).toBe('2') // nothing typed is lost
  })

  it("shows the server's reason under the right field", async () => {
    mockCreate.mockImplementation(() => Promise.reject(new ApiError(422, 'Please check the highlighted fields.', { rate_per_sqft: 'Input should be less than or equal to 1000' })))
    const user = userEvent.setup()
    show('owner', '/prices/new')
    await screen.findByRole('heading', { level: 1, name: 'Add service' })
    await user.type(field('Service name'), 'X')
    await user.selectOptions(screen.getByRole('combobox', { name: 'What it treats' }), 'other')
    await user.type(field('Price per square foot'), '5')
    await user.click(save())
    expect(await screen.findByText('Input should be less than or equal to 1000')).toBeInTheDocument()
  })

  it('cannot be saved twice at once', async () => {
    let finish!: () => void
    mockCreate.mockReturnValue(new Promise((resolve) => (finish = () => resolve(COCKROACH))))
    const user = userEvent.setup()
    show('owner', '/prices/new')
    await screen.findByRole('heading', { level: 1, name: 'Add service' })
    await user.type(field('Service name'), 'X')
    await user.selectOptions(screen.getByRole('combobox', { name: 'What it treats' }), 'other')
    await user.type(field('Price per square foot'), '5')
    await user.click(save())
    const working = await screen.findByRole('button', { name: 'Saving…' })
    expect(working).toBeDisabled()
    await user.click(working)
    expect(mockCreate).toHaveBeenCalledTimes(1)
    await act(async () => finish())
  })
})

describe('changing a service', () => {
  const field = (name: string) => screen.getByLabelText(name, { exact: false }) as HTMLInputElement
  const save = () => screen.getByRole('button', { name: /save changes|saving/i })
  const open = async (id = 1) => {
    const view = show('owner', `/prices/${id}/edit`)
    await screen.findByRole('heading', { level: 1, name: 'Change service' })
    return view
  }

  it('starts with what is saved, and Save is off until something changes', async () => {
    await open()
    expect(field('Service name').value).toBe('Cockroach - drilling')
    expect(screen.getByRole('combobox', { name: 'What it treats' })).toHaveValue('cockroach')
    expect(field('Price per square foot').value).toBe('2.50')
    expect(field('Warranty (months)').value).toBe('24')
    expect(screen.getByRole('checkbox', { name: /Sold now/ })).toBeChecked()
    expect(save()).toBeDisabled()
  })

  it('explains what a new price does and does not do, as soon as it is a different valid price', async () => {
    const user = userEvent.setup()
    await open()
    expect(screen.queryByRole('note')).toBeNull()
    await user.clear(field('Price per square foot'))
    await user.type(field('Price per square foot'), '3')
    expect(screen.getByRole('note')).toHaveTextContent('The price changes from ₹2.50 to ₹3.00 per sq ft. It applies to quotes made from now on. Quotes and jobs that already exist keep the price they were made with.')
    await user.clear(field('Price per square foot'))
    await user.type(field('Price per square foot'), '2.5') // the same price written differently: nothing changes
    expect(screen.queryByRole('note')).toBeNull()
    await user.clear(field('Price per square foot'))
    await user.type(field('Price per square foot'), 'abc') // not a price: no claim is made
    expect(screen.queryByRole('note')).toBeNull()
  })

  it('sends only the price when only the price changed, refreshes lists, and returns with a notice', async () => {
    mockUpdate.mockResolvedValue({ ...COCKROACH, rate_per_sqft: '3.00' })
    const user = userEvent.setup()
    const { queryClient } = show('owner', '/prices/1/edit')
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
    await screen.findByRole('heading', { level: 1, name: 'Change service' })
    await user.clear(field('Price per square foot'))
    await user.type(field('Price per square foot'), '3')
    expect(save()).toBeEnabled()
    await user.click(save())
    expect(await screen.findByRole('heading', { name: 'Price list' })).toBeInTheDocument()
    expect(mockUpdate).toHaveBeenCalledWith(1, { rate_per_sqft: '3.00' })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['services'] })
    expect(await screen.findByText('Saved Cockroach - drilling.')).toBeInTheDocument()
  })

  it('can switch a service off', async () => {
    mockUpdate.mockResolvedValue({ ...COCKROACH, is_active: false })
    const user = userEvent.setup()
    await open()
    await user.click(screen.getByRole('checkbox', { name: /Sold now/ }))
    await user.click(save())
    await screen.findByRole('heading', { name: 'Price list' })
    expect(mockUpdate).toHaveBeenCalledWith(1, { is_active: false })
  })

  it('edits a switched-off service too (it is found even though it is hidden from the list)', async () => {
    await open(3)
    expect(field('Service name').value).toBe('Gel (old)')
    expect(screen.getByRole('checkbox', { name: /Sold now/ })).not.toBeChecked()
  })

  it('keeps Save off if a change is typed and then undone', async () => {
    const user = userEvent.setup()
    await open()
    await user.type(field('Service name'), 'X')
    expect(save()).toBeEnabled()
    await user.type(field('Service name'), '{Backspace}')
    expect(save()).toBeDisabled()
  })

  it('says "not found" for a service that does not exist, and never asks about a bad address', async () => {
    show('owner', '/prices/999/edit')
    expect(await screen.findByRole('heading', { name: 'Service not found' })).toBeInTheDocument()
  })
  it.each(['abc', '0', '1e5'])('does not even look for /prices/%s/edit', async (raw) => {
    show('owner', `/prices/${raw}/edit`)
    expect(await screen.findByRole('heading', { name: 'Service not found' })).toBeInTheDocument()
  })

  it('says so under the name when the new name is already used', async () => {
    mockUpdate.mockImplementation(() => Promise.reject(new ApiError(409, 'You already have a service with that name.')))
    const user = userEvent.setup()
    await open()
    await user.clear(field('Service name'))
    await user.type(field('Service name'), 'Termite - drilling')
    await user.click(save())
    expect(await screen.findByText('You already have a service with that name.')).toBeInTheDocument()
  })
})
