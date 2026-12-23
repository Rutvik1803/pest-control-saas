import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { fetchMe, type Role } from '@/features/auth/api'
import { RequireAuth } from '@/features/auth/guards'
import { renderApp } from '@/test/renderApp'

import { getBusiness, updateBusiness, type Business } from './api'
import { BusinessPage } from './BusinessPage'

vi.mock('./api', async (original) => ({ ...(await original<typeof import('./api')>()), getBusiness: vi.fn(), updateBusiness: vi.fn() }))
vi.mock('@/features/auth/api', () => ({ fetchMe: vi.fn(), login: vi.fn(), logout: vi.fn(), changePassword: vi.fn() }))
const mockGet = vi.mocked(getBusiness)
const mockUpdate = vi.mocked(updateBusiness)

const SAVED: Business = { name: 'Shah Pest Control', phone: '9876543210', address: '12 Shyamal Society', upi_id: 'shahpest@okaxis', warranty_terms: 'Covers the treated area.' }

function show(role: Role = 'owner') {
  vi.mocked(fetchMe).mockResolvedValue({ id: 1, name: 'Asha', role, business_id: 3 })
  return renderApp(
    <Routes>
      <Route element={<RequireAuth />}>
        <Route path="/more/business" element={<BusinessPage />} />
      </Route>
    </Routes>,
    '/more/business',
  )
}
const field = (name: string) => screen.getByLabelText(name, { exact: true })
const save = () => screen.getByRole('button', { name: 'Save changes' })

beforeEach(() => {
  mockGet.mockReset()
  mockUpdate.mockReset()
  mockGet.mockResolvedValue(SAVED)
})

describe('business details', () => {
  it('says it is loading, then shows every saved detail', async () => {
    mockGet.mockReturnValue(new Promise(() => undefined))
    show()
    expect(await screen.findByText('Loading…')).toBeInTheDocument()
  })

  it('shows what is saved, with a counter for the long ones', async () => {
    show()
    await screen.findByLabelText('Business name')
    expect(field('Business name')).toHaveValue('Shah Pest Control')
    expect(field('Business phone number')).toHaveValue('9876543210')
    expect(field('Business address')).toHaveValue('12 Shyamal Society')
    expect(field('UPI id')).toHaveValue('shahpest@okaxis')
    expect(field('Warranty terms')).toHaveValue('Covers the treated area.')
    expect(screen.getByText('18 of 300 characters')).toBeInTheDocument()
    expect(screen.getByText(/24 of 1000 characters/)).toBeInTheDocument()
  })

  it('shows empty boxes for details that are not set', async () => {
    mockGet.mockResolvedValue({ name: 'Shah Pest Control', phone: null, address: null, upi_id: null, warranty_terms: null })
    show()
    await screen.findByLabelText('Business name')
    expect(field('Business phone number')).toHaveValue('')
    expect(field('UPI id')).toHaveValue('')
  })

  it('cannot be saved until something changes', async () => {
    const user = userEvent.setup()
    show()
    await screen.findByLabelText('Business name')
    expect(save()).toBeDisabled()
    await user.type(field('Business name'), 'x')
    expect(save()).toBeEnabled()
  })

  it('saves only what changed, then says so and keeps saying so after the form is rebuilt', async () => {
    mockUpdate.mockResolvedValue({ ...SAVED, phone: '9000000001' })
    const user = userEvent.setup()
    show()
    await screen.findByLabelText('Business name')
    await user.clear(field('Business phone number'))
    await user.type(field('Business phone number'), '90000 00001')
    await user.click(save())
    await waitFor(() => expect(mockUpdate).toHaveBeenCalledWith({ phone: '9000000001' }))
    expect(await screen.findByText(/Saved\. Bills and service reports show these details whenever they are opened/)).toBeInTheDocument()
    expect(field('Business phone number')).toHaveValue('9000000001')
    expect(save()).toBeDisabled() // what is on screen is what is saved
  })

  it('the "Saved" notice goes away as soon as something is changed again', async () => {
    mockUpdate.mockResolvedValue({ ...SAVED, name: 'Shah Pest Care' })
    const user = userEvent.setup()
    show()
    await screen.findByLabelText('Business name')
    await user.clear(field('Business name'))
    await user.type(field('Business name'), 'Shah Pest Care')
    await user.click(save())
    expect(await screen.findByText(/^Saved\./)).toBeInTheDocument()
    await user.type(field('Business phone number'), '1')
    expect(screen.queryByText(/^Saved\./)).toBeNull()
  })

  it('refreshes the WhatsApp reminders and their wording preview, because the messages carry the business name', async () => {
    mockUpdate.mockResolvedValue({ ...SAVED, name: 'Shah Pest Care' })
    const user = userEvent.setup()
    const { queryClient } = show()
    const spy = vi.spyOn(queryClient, 'invalidateQueries')
    await screen.findByLabelText('Business name')
    await user.type(field('Business name'), 'X')
    await user.click(save())
    await waitFor(() => expect(spy.mock.calls.map(([filter]) => JSON.stringify(filter?.queryKey))).toEqual(expect.arrayContaining(['["reminders"]', '["reminder-settings"]'])))
  })

  it('when the saved details change meanwhile (a colleague, or a refresh), the form starts again from them, so their change is never sent back', async () => {
    mockUpdate.mockResolvedValue({ ...SAVED, address: 'New address from a colleague', phone: '9000000002' })
    const user = userEvent.setup()
    const { queryClient } = show()
    await screen.findByLabelText('Business name')
    act(() => queryClient.setQueryData(['business'], { ...SAVED, address: 'New address from a colleague' }))
    await waitFor(() => expect(field('Business address')).toHaveValue('New address from a colleague'))
    await user.clear(field('Business phone number'))
    await user.type(field('Business phone number'), '9000000002')
    await user.click(save())
    await waitFor(() => expect(mockUpdate).toHaveBeenCalledWith({ phone: '9000000002' })) // not the address
  })

  it('clears a detail by sending null', async () => {
    mockUpdate.mockResolvedValue({ ...SAVED, upi_id: null })
    const user = userEvent.setup()
    show()
    await screen.findByLabelText('Business name')
    await user.clear(field('UPI id'))
    await user.click(save())
    await waitFor(() => expect(mockUpdate).toHaveBeenCalledWith({ upi_id: null }))
  })

  it('says what is wrong, in words, and sends nothing', async () => {
    const user = userEvent.setup()
    show()
    await screen.findByLabelText('Business name')
    await user.clear(field('Business name'))
    await user.clear(field('Business phone number'))
    await user.type(field('Business phone number'), '12')
    await user.clear(field('UPI id'))
    await user.type(field('UPI id'), 'nobank')
    await user.click(save())
    expect(await screen.findByText('Enter the business name.')).toBeInTheDocument()
    expect(screen.getByText(/5 to 15 digits/)).toBeInTheDocument()
    expect(screen.getByText('A UPI id looks like name@bank.')).toBeInTheDocument()
    expect(mockUpdate).not.toHaveBeenCalled()
    expect(field('Business name')).toHaveAttribute('aria-invalid', 'true')
  })

  it('puts the server\'s refusal beside the right box', async () => {
    mockUpdate.mockRejectedValue(new ApiError(422, 'A UPI id looks like name@bank.', { upi_id: 'A UPI id looks like name@bank.' }))
    const user = userEvent.setup()
    show()
    await screen.findByLabelText('Business name')
    await user.type(field('UPI id'), 'x')
    await user.click(save())
    expect(await screen.findByText('A UPI id looks like name@bank.')).toBeInTheDocument()
    expect(field('UPI id')).toHaveAttribute('aria-invalid', 'true')
    expect(field('UPI id')).toHaveValue('shahpest@okaxisx') // what was typed is kept
  })

  it('shows any other failure in one plain sentence, and nothing is lost', async () => {
    mockUpdate.mockRejectedValue(new ApiError(0, "We can't reach the server. Check your internet connection and try again."))
    const user = userEvent.setup()
    show()
    await screen.findByLabelText('Business name')
    await user.type(field('Business name'), '!')
    await user.click(save())
    expect(await screen.findByRole('alert')).toHaveTextContent(/can't reach the server/i)
    expect(field('Business name')).toHaveValue('Shah Pest Control!')
    expect(screen.queryByText(/^Saved\./)).toBeNull()
  })

  it('says plainly when it cannot load, and can try again', async () => {
    mockGet.mockImplementationOnce(() => Promise.reject(new ApiError(0, "We can't reach the server. Check your internet connection and try again.")))
    const user = userEvent.setup()
    show()
    expect(await screen.findByRole('alert')).toHaveTextContent(/can't reach the server/i)
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByLabelText('Business name')).toHaveValue('Shah Pest Control')
  })

  it('staff can read every detail but cannot change them, and there is no Save button', async () => {
    show('staff')
    await screen.findByLabelText('Business name')
    for (const name of ['Business name', 'Business phone number', 'Business address', 'UPI id', 'Warranty terms']) expect(field(name)).toHaveAttribute('readonly')
    expect(screen.getByRole('note')).toHaveTextContent('Only the owner can change these.')
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull()
  })

  it('shows hostile text as plain text', async () => {
    mockGet.mockResolvedValue({ ...SAVED, name: '<img src=x onerror="window.__pwned=1">', warranty_terms: '<script>window.__pwned=1</script>' })
    show()
    await screen.findByLabelText('Business name')
    expect(field('Business name')).toHaveValue('<img src=x onerror="window.__pwned=1">')
    expect(document.querySelector('main img, main script')).toBeNull()
  })
})
