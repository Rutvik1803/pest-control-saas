import { act, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { renderApp } from '@/test/renderApp'

import { getCustomer, listCustomers, updateCustomer, type Customer } from './api'
import { EditCustomerPage } from './EditCustomerPage'

vi.mock('./api', async (original) => ({ ...(await original<typeof import('./api')>()), getCustomer: vi.fn(), listCustomers: vi.fn(), updateCustomer: vi.fn() }))
vi.mock('@/features/auth/api', () => ({
  fetchMe: vi.fn().mockResolvedValue({ id: 1, name: 'Asha', role: 'owner', business_id: 3 }),
  login: vi.fn(), logout: vi.fn(), changePassword: vi.fn(),
}))
const mockGet = vi.mocked(getCustomer)
const mockList = vi.mocked(listCustomers)
const mockUpdate = vi.mocked(updateCustomer)

const MEHUL: Customer = {
  id: 7, name: 'Mehul Shah', phone: '9876543210', area: 'Satellite', address: '12 Shyamal Society', notes: 'Prefers mornings', whatsapp_opt_out: true, created_at: '2026-12-01T10:00:00Z',
}

function show(path = '/customers/7/edit') {
  return renderApp(
    <Routes>
      <Route path="/customers/:id/edit" element={<EditCustomerPage />} />
      <Route path="/customers/:id" element={<h1>Customer page</h1>} />
    </Routes>,
    path,
  )
}
const field = (name: string) => screen.getByLabelText(name, { exact: true }) as HTMLInputElement
const save = () => screen.getByRole('button', { name: /save changes|saving/i })

beforeEach(() => {
  for (const m of [mockGet, mockList, mockUpdate]) m.mockReset()
  mockGet.mockResolvedValue(MEHUL)
  mockList.mockResolvedValue([])
})

describe('the edit page', () => {
  it('starts with what is saved, and Save is off until something changes', async () => {
    show()
    expect(await screen.findByRole('heading', { level: 1, name: 'Edit customer' })).toBeInTheDocument()
    expect(field('Name').value).toBe('Mehul Shah')
    expect(field('Phone number').value).toBe('9876543210')
    expect(field('Area').value).toBe('Satellite')
    expect(field('Address').value).toBe('12 Shyamal Society')
    expect(field('Private notes').value).toBe('Prefers mornings')
    expect(save()).toBeDisabled()
    expect(screen.getByRole('link', { name: 'Cancel' })).toHaveAttribute('href', '/customers/7')
  })

  it('has no WhatsApp box here: it has its own button on the customer page', async () => {
    show()
    await screen.findByRole('heading', { level: 1, name: 'Edit customer' })
    expect(screen.queryByRole('checkbox')).toBeNull()
  })

  it('sends only what changed, then returns to the customer with a "Saved" notice and fresh data', async () => {
    mockUpdate.mockResolvedValue({ ...MEHUL, area: 'Bopal' })
    const user = userEvent.setup()
    const { queryClient } = show()
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
    await screen.findByRole('heading', { level: 1, name: 'Edit customer' })
    await user.clear(field('Area'))
    await user.type(field('Area'), 'Bopal')
    expect(save()).toBeEnabled()
    await user.click(save())
    expect(await screen.findByRole('heading', { name: 'Customer page' })).toBeInTheDocument()
    expect(mockUpdate).toHaveBeenCalledWith(7, { area: 'Bopal' })
    expect(JSON.parse(screen.getByTestId('where').dataset['state']!)).toEqual({ saved: true })
    expect(queryClient.getQueryData(['customer', 7])).toMatchObject({ area: 'Bopal' })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['customers'] })
  })

  it('clears an optional field by sending null', async () => {
    mockUpdate.mockResolvedValue({ ...MEHUL, notes: null })
    const user = userEvent.setup()
    show()
    await screen.findByRole('heading', { level: 1, name: 'Edit customer' })
    await user.clear(field('Private notes'))
    await user.click(save())
    await screen.findByRole('heading', { name: 'Customer page' })
    expect(mockUpdate).toHaveBeenCalledWith(7, { notes: null })
  })

  it('keeps Save off if a change is typed and then undone', async () => {
    const user = userEvent.setup()
    show()
    await screen.findByRole('heading', { level: 1, name: 'Edit customer' })
    await user.type(field('Area'), 'X')
    expect(save()).toBeEnabled()
    await user.type(field('Area'), '{Backspace}')
    expect(save()).toBeDisabled()
  })

  it('checks the same rules as the add form', async () => {
    const user = userEvent.setup()
    show()
    await screen.findByRole('heading', { level: 1, name: 'Edit customer' })
    await user.clear(field('Name'))
    await user.clear(field('Phone number'))
    await user.type(field('Phone number'), '123')
    await user.click(save())
    expect(await screen.findByText("Enter the customer's name.")).toBeInTheDocument()
    expect(screen.getByText(/Enter a phone number with 5 to 15 digits/)).toBeInTheDocument()
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it('does not look for duplicates when the phone number is not being changed', async () => {
    mockUpdate.mockResolvedValue({ ...MEHUL, area: 'Bopal' })
    const user = userEvent.setup()
    show()
    await screen.findByRole('heading', { level: 1, name: 'Edit customer' })
    await user.type(field('Area'), 'x')
    await user.click(save())
    await screen.findByRole('heading', { name: 'Customer page' })
    expect(mockList).not.toHaveBeenCalled()
  })

  it('warns when the new phone number belongs to another customer, and can save anyway', async () => {
    mockList.mockResolvedValue([{ ...MEHUL, id: 99, name: 'Asha Patel', area: 'Bopal', phone: '9000000001' }])
    mockUpdate.mockResolvedValue({ ...MEHUL, phone: '9000000001' })
    const user = userEvent.setup()
    show()
    await screen.findByRole('heading', { level: 1, name: 'Edit customer' })
    await user.clear(field('Phone number'))
    await user.type(field('Phone number'), '9000000001')
    await user.click(save())
    expect(await screen.findByRole('alert')).toHaveTextContent('There is already a customer with this phone number: Asha Patel (Bopal). Is this a different person?')
    expect(mockUpdate).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Save anyway' }))
    expect(await screen.findByRole('heading', { name: 'Customer page' })).toBeInTheDocument()
    expect(mockUpdate).toHaveBeenCalledWith(7, { phone: '9000000001' })
  })

  it('is not told it duplicates itself', async () => {
    mockList.mockResolvedValue([{ ...MEHUL, phone: '9000000002' }]) // the only match is this very customer
    mockUpdate.mockResolvedValue({ ...MEHUL, phone: '9000000002' })
    const user = userEvent.setup()
    show()
    await screen.findByRole('heading', { level: 1, name: 'Edit customer' })
    await user.clear(field('Phone number'))
    await user.type(field('Phone number'), '9000000002')
    await user.click(save())
    expect(await screen.findByRole('heading', { name: 'Customer page' })).toBeInTheDocument()
  })

  it('says so, in the server\'s words, when the customer\'s data was erased', async () => {
    mockUpdate.mockImplementation(() => Promise.reject(new ApiError(409, "This customer's data was erased and cannot be edited.")))
    const user = userEvent.setup()
    show()
    await screen.findByRole('heading', { level: 1, name: 'Edit customer' })
    await user.type(field('Area'), 'x')
    await user.click(save())
    expect(await screen.findByRole('alert')).toHaveTextContent("This customer's data was erased and cannot be edited.")
  })

  it('shows the server\'s reason under the right field', async () => {
    mockUpdate.mockImplementation(() => Promise.reject(new ApiError(422, 'Please check the highlighted fields.', { area: 'Text cannot contain NUL (0x00) characters.' })))
    const user = userEvent.setup()
    show()
    await screen.findByRole('heading', { level: 1, name: 'Edit customer' })
    await user.type(field('Area'), 'x')
    await user.click(save())
    expect(await screen.findByText('Text cannot contain NUL (0x00) characters.')).toBeInTheDocument()
    expect(field('Area').value).toBe('Satellitex') // nothing typed is lost
  })

  it('cannot be saved twice at once', async () => {
    let finish!: () => void
    mockUpdate.mockReturnValue(new Promise((resolve) => (finish = () => resolve({ ...MEHUL, area: 'x' }))))
    const user = userEvent.setup()
    show()
    await screen.findByRole('heading', { level: 1, name: 'Edit customer' })
    await user.type(field('Area'), 'x')
    await user.click(save())
    const working = await screen.findByRole('button', { name: 'Saving…' })
    expect(working).toBeDisabled()
    await user.click(working)
    expect(mockUpdate).toHaveBeenCalledTimes(1)
    await act(async () => finish())
  })

  it('does not offer a form for an erased customer, and says why', async () => {
    mockGet.mockResolvedValue({ ...MEHUL, name: 'Erased customer #7', phone: '', area: null, address: null, notes: null })
    show()
    expect(await screen.findByRole('note')).toHaveTextContent(/erased at their request. Their jobs and bills are kept.*It cannot be edited/)
    expect(screen.queryByLabelText('Phone number')).toBeNull()
    expect(screen.getByRole('link', { name: 'Back to customer' })).toHaveAttribute('href', '/customers/7')
  })

  it.each(['abc', '0', '1e5'])('never asks the server about /customers/%s/edit', async (raw) => {
    show(`/customers/${raw}/edit`)
    expect(await screen.findByRole('heading', { name: 'Customer not found' })).toBeInTheDocument()
    expect(mockGet).not.toHaveBeenCalled()
  })

  it('says "not found" when the server does', async () => {
    mockGet.mockImplementation(() => Promise.reject(new ApiError(404, 'Customer not found.')))
    show()
    expect(await screen.findByRole('heading', { name: 'Customer not found' })).toBeInTheDocument()
  })
})
