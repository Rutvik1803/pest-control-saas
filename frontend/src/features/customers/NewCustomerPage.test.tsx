import { act, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { renderApp } from '@/test/renderApp'

import { createCustomer, listCustomers, type Customer } from './api'
import { NewCustomerPage } from './NewCustomerPage'

vi.mock('./api', async (original) => ({ ...(await original<typeof import('./api')>()), listCustomers: vi.fn(), createCustomer: vi.fn() }))
vi.mock('@/features/auth/api', () => ({
  fetchMe: vi.fn().mockResolvedValue({ id: 1, name: 'Asha', role: 'owner', business_id: 3 }),
  login: vi.fn(), logout: vi.fn(), changePassword: vi.fn(),
}))
const mockList = vi.mocked(listCustomers)
const mockCreate = vi.mocked(createCustomer)

const saved = (over: Partial<Customer> = {}): Customer => ({
  id: 9, name: 'Mehul Shah', phone: '9876543210', address: null, area: null, notes: null, whatsapp_opt_out: false, created_at: '2026-12-21T10:00:00Z', ...over,
})

function show() {
  return renderApp(
    <Routes>
      <Route path="/customers/new" element={<NewCustomerPage />} />
      <Route path="/customers" element={<h1>Customer list</h1>} />
    </Routes>,
    '/customers/new',
  )
}
const field = (name: string) => screen.getByLabelText(name, { exact: true }) as HTMLInputElement
const save = () => screen.getByRole('button', { name: /save customer|saving/i })
async function fillBasics(user: ReturnType<typeof userEvent.setup>, name = 'Mehul Shah', phone = '98765 43210') {
  await user.type(field('Name'), name)
  await user.type(field('Phone number'), phone)
}

beforeEach(() => {
  mockList.mockReset()
  mockCreate.mockReset()
  mockList.mockResolvedValue([]) // nobody has this number yet
})

describe('the add-customer form', () => {
  it('has labelled fields with phone-friendly keyboards, and says what the notes are for', () => {
    show()
    expect(screen.getByRole('heading', { level: 1, name: 'Add customer' })).toBeInTheDocument()
    expect(field('Phone number')).toHaveAttribute('type', 'tel')
    expect(field('Phone number')).toHaveAttribute('inputmode', 'tel')
    expect(field('Private notes')).toHaveAccessibleDescription(/only the office sees these/i)
    expect(field('Area')).toHaveAccessibleDescription(/neighbourhood/i)
    expect(screen.getByRole('checkbox', { name: /does not want WhatsApp messages/i })).not.toBeChecked()
    expect(screen.getByRole('link', { name: 'Cancel' })).toHaveAttribute('href', '/customers')
  })

  it('asks for the name and phone before sending anything', async () => {
    const user = userEvent.setup()
    show()
    await user.click(save())
    expect(await screen.findByText("Enter the customer's name.")).toBeInTheDocument()
    expect(screen.getByText(/Enter a phone number with 5 to 15 digits/)).toBeInTheDocument()
    expect(field('Name')).toHaveAttribute('aria-invalid', 'true')
    expect(field('Phone number')).toHaveAccessibleDescription(/5 to 15 digits/)
    expect(mockList).not.toHaveBeenCalled()
    expect(mockCreate).not.toHaveBeenCalled()
  })

  it('saves, sends the cleaned phone, and goes back to the list with a notice', async () => {
    mockCreate.mockResolvedValue(saved())
    const user = userEvent.setup()
    const { queryClient } = show()
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
    await fillBasics(user, '  Mehul Shah ', '98765 43210')
    await user.type(field('Area'), 'Satellite')
    await user.type(field('Address'), '12 Shyamal Society')
    await user.type(field('Private notes'), 'Prefers mornings')
    await user.click(save())
    expect(await screen.findByRole('heading', { name: 'Customer list' })).toBeInTheDocument()
    expect(mockCreate).toHaveBeenCalledWith({
      name: 'Mehul Shah', phone: '9876543210', area: 'Satellite', address: '12 Shyamal Society', notes: 'Prefers mornings', whatsapp_opt_out: false,
    })
    expect(JSON.parse(screen.getByTestId('where').dataset['state']!)).toEqual({ added: 'Mehul Shah' })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['customers'] }) // so the list shows the new customer
  })

  it('records that a customer does not want WhatsApp messages', async () => {
    mockCreate.mockResolvedValue(saved({ whatsapp_opt_out: true }))
    const user = userEvent.setup()
    show()
    await fillBasics(user)
    await user.click(screen.getByRole('checkbox', { name: /does not want WhatsApp messages/i }))
    await user.click(save())
    await screen.findByRole('heading', { name: 'Customer list' })
    expect(mockCreate.mock.calls[0]![0]).toMatchObject({ whatsapp_opt_out: true })
  })

  it('refuses characters the server cannot store, in plain words', async () => {
    const user = userEvent.setup()
    show()
    await fillBasics(user, 'Bad\u0000Name')
    await user.click(save())
    expect(await screen.findByText('That contains a character that cannot be saved.')).toBeInTheDocument()
    expect(mockCreate).not.toHaveBeenCalled()
  })

  it('cannot be sent twice while saving', async () => {
    let finish!: () => void
    mockCreate.mockReturnValue(new Promise((resolve) => (finish = () => resolve(saved()))))
    const user = userEvent.setup()
    show()
    await fillBasics(user)
    await user.click(save())
    const working = await screen.findByRole('button', { name: 'Saving…' })
    expect(working).toBeDisabled()
    await user.click(working)
    expect(mockCreate).toHaveBeenCalledTimes(1)
    await act(async () => finish())
  })
})

describe('the same phone number twice', () => {
  const existing = saved({ id: 4, name: 'Asha Patel', area: 'Bopal', phone: '9876543210' })

  it('warns before creating a second customer with the same number, and creates nothing yet', async () => {
    mockList.mockResolvedValue([existing])
    const user = userEvent.setup()
    show()
    await fillBasics(user)
    await user.click(save())
    expect(await screen.findByRole('alert')).toHaveTextContent('There is already a customer with this phone number: Asha Patel (Bopal). Is this a different person?')
    expect(mockList).toHaveBeenCalledWith(expect.objectContaining({ q: '9876543210' }))
    expect(mockCreate).not.toHaveBeenCalled()
  })

  it('lets the person add anyway (two people can share a number)', async () => {
    mockList.mockResolvedValue([existing])
    mockCreate.mockResolvedValue(saved({ id: 10 }))
    const user = userEvent.setup()
    show()
    await fillBasics(user)
    await user.click(save())
    await user.click(await screen.findByRole('button', { name: 'Add anyway' }))
    expect(await screen.findByRole('heading', { name: 'Customer list' })).toBeInTheDocument()
    expect(mockCreate).toHaveBeenCalledTimes(1)
  })

  it('lets the person go back and change the number', async () => {
    mockList.mockResolvedValue([existing])
    const user = userEvent.setup()
    show()
    await fillBasics(user)
    await user.click(save())
    await user.click(await screen.findByRole('button', { name: 'Change the number' }))
    expect(screen.queryByText(/already a customer/)).toBeNull()
    expect(field('Phone number')).toHaveFocus()
  })

  it('takes the warning away as soon as the number is edited', async () => {
    mockList.mockResolvedValue([existing])
    const user = userEvent.setup()
    show()
    await fillBasics(user)
    await user.click(save())
    await screen.findByText(/already a customer/)
    await user.type(field('Phone number'), '1')
    expect(screen.queryByText(/already a customer/)).toBeNull()
  })

  it('does not mistake a number that only contains these digits for the same number', async () => {
    mockList.mockResolvedValue([saved({ id: 5, phone: '19876543210' }), saved({ id: 6, phone: '98765432109' })])
    mockCreate.mockResolvedValue(saved())
    const user = userEvent.setup()
    show()
    await fillBasics(user)
    await user.click(save())
    expect(await screen.findByRole('heading', { name: 'Customer list' })).toBeInTheDocument()
  })
})

describe('when the server says no', () => {
  it('shows the server\'s reason under the field it is about', async () => {
    mockCreate.mockImplementation(() => Promise.reject(new ApiError(422, 'Please check the highlighted fields.', { phone: 'Phone must be 5 to 15 digits, with an optional leading +.', notes: 'Text cannot contain NUL (0x00) characters.' })))
    const user = userEvent.setup()
    show()
    await fillBasics(user)
    await user.click(save())
    expect(await screen.findByText('Phone must be 5 to 15 digits, with an optional leading +.')).toBeInTheDocument()
    expect(screen.getByText('Text cannot contain NUL (0x00) characters.')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull() // reasons are on the fields, not a vague banner
  })

  it('shows a reason with no field as a message at the top', async () => {
    mockCreate.mockImplementation(() => Promise.reject(new ApiError(0, "We can't reach the server. Check your internet connection and try again.")))
    const user = userEvent.setup()
    show()
    await fillBasics(user)
    await user.click(save())
    expect(await screen.findByRole('alert')).toHaveTextContent(/can't reach the server/i)
    expect(screen.getByRole('button', { name: 'Save customer' })).toBeEnabled() // can try again, nothing typed is lost
    expect(field('Name').value).toBe('Mehul Shah')
  })

  it('shows a fixed sentence for an unexpected failure, never its details', async () => {
    mockCreate.mockImplementation(() => Promise.reject(new Error('TypeError: x at secret/path.ts:1')))
    const user = userEvent.setup()
    show()
    await fillBasics(user)
    await user.click(save())
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Something went wrong. Please try again.')
    expect(alert).not.toHaveTextContent(/secret/)
  })

  it('shows nothing of its own when the session ended (the app takes the person to sign in)', async () => {
    mockCreate.mockImplementation(() => Promise.reject(new ApiError(401, 'Not authenticated.')))
    const user = userEvent.setup()
    show()
    await fillBasics(user)
    await user.click(save())
    await act(async () => undefined)
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
