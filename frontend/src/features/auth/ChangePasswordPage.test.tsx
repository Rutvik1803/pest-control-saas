import { act, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { renderApp } from '@/test/renderApp'

import { changePassword, fetchMe } from './api'
import { ChangePasswordPage } from './ChangePasswordPage'

vi.mock('./api', () => ({ login: vi.fn(), fetchMe: vi.fn(), logout: vi.fn(), changePassword: vi.fn() }))
const mockChange = vi.mocked(changePassword)

const field = (name: string) => screen.getByLabelText(name, { exact: true }) as HTMLInputElement
const current = () => field('Current password')
const next = () => field('New password')
const again = () => field('Type the new password again')
const submit = () => screen.getByRole('button', { name: /change password|saving/i })

function show() {
  return renderApp(
    <Routes>
      <Route path="/account/password" element={<ChangePasswordPage />} />
      <Route path="/login" element={<h1>Sign in</h1>} />
    </Routes>,
    '/account/password',
  )
}
async function fill(user: ReturnType<typeof userEvent.setup>, c = 'my old password', n = 'a brand new password', a = n) {
  await user.type(current(), c)
  await user.type(next(), n)
  await user.type(again(), a)
}

beforeEach(() => {
  mockChange.mockReset()
  vi.mocked(fetchMe).mockReset()
  vi.mocked(fetchMe).mockResolvedValue({ id: 1, name: 'Asha', role: 'owner', business_id: 3 })
})

describe('the change-password page', () => {
  it('has three labelled fields with the right password-manager hints, and a rule hint', () => {
    show()
    expect(screen.getByRole('heading', { level: 1, name: 'Change password' })).toBeInTheDocument()
    expect(current()).toHaveAttribute('autocomplete', 'current-password')
    expect(next()).toHaveAttribute('autocomplete', 'new-password')
    expect(again()).toHaveAttribute('autocomplete', 'new-password')
    expect(next()).toHaveAccessibleDescription(/at least 10 characters.*common passwords/i)
    expect(document.title).toBe('Change password · Pest Control')
  })

  it('names each show/hide button after its own field', () => {
    show()
    expect(screen.getByRole('button', { name: 'Show current password' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Show new password' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Show new password again' })).toBeInTheDocument()
  })

  it('checks everything before sending anything', async () => {
    const user = userEvent.setup()
    show()
    await fill(user, 'my old password', 'too short', 'different')
    await user.click(submit())
    expect(await screen.findByText('Use at least 10 characters.')).toBeInTheDocument()
    expect(mockChange).not.toHaveBeenCalled()
    expect(next()).toHaveAttribute('aria-invalid', 'true')
  })

  it('refuses a mismatch and a reused password without bothering the server', async () => {
    const user = userEvent.setup()
    show()
    await fill(user, 'my old password', 'a brand new password', 'a brand new passworD')
    await user.click(submit())
    expect(await screen.findByText('The two new passwords do not match.')).toBeInTheDocument()
    await user.clear(current())
    await user.clear(next())
    await user.clear(again())
    await fill(user, 'same password here', 'same password here')
    await user.click(submit())
    expect(await screen.findByText('Choose a password that is different from your current one.')).toBeInTheDocument()
    expect(mockChange).not.toHaveBeenCalled()
  })

  it('changes the password, says so, and leaves nothing on screen', async () => {
    mockChange.mockResolvedValue({ status: 'password changed' })
    const user = userEvent.setup()
    show()
    await fill(user)
    await user.click(submit())
    expect(await screen.findByRole('status')).toHaveTextContent('Your password was changed. Other devices have been signed out.')
    expect(mockChange).toHaveBeenCalledWith({ currentPassword: 'my old password', newPassword: 'a brand new password' })
    expect([current().value, next().value, again().value]).toEqual(['', '', ''])
  })

  it('a wrong current password: says so, clears only that field, and focuses it', async () => {
    mockChange.mockImplementation(() => Promise.reject(new ApiError(400, 'The current password is incorrect.')))
    const user = userEvent.setup()
    show()
    await fill(user)
    await user.click(submit())
    expect(await screen.findByRole('alert')).toHaveTextContent('The current password is incorrect.')
    expect(current().value).toBe('')
    expect(current()).toHaveFocus()
    expect(next().value).toBe('a brand new password')
  })

  it('a refused new password (too common, contains the phone number): shows the server\'s reason and clears the new fields', async () => {
    mockChange.mockImplementation(() => Promise.reject(new ApiError(422, 'That password is too common. Choose something harder to guess.')))
    const user = userEvent.setup()
    show()
    await fill(user)
    await user.click(submit())
    expect(await screen.findByRole('alert')).toHaveTextContent(/too common/i)
    expect([next().value, again().value]).toEqual(['', ''])
    expect(next()).toHaveFocus()
    expect(current().value).toBe('my old password')
  })

  it('shows no error of its own when the session has ended (the app takes the person to sign in)', async () => {
    mockChange.mockImplementation(() => Promise.reject(new ApiError(401, 'Not authenticated.')))
    const user = userEvent.setup()
    show()
    await fill(user)
    await user.click(submit())
    await act(async () => undefined)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('cannot be sent twice while saving', async () => {
    let finish!: () => void
    mockChange.mockReturnValue(new Promise((resolve) => (finish = () => resolve({}))))
    const user = userEvent.setup()
    show()
    await fill(user)
    await user.click(submit())
    const saving = await screen.findByRole('button', { name: 'Saving…' })
    expect(saving).toBeDisabled()
    await user.click(saving)
    expect(mockChange).toHaveBeenCalledTimes(1)
    await act(async () => finish())
  })

  it('never writes a typed password into the page text', async () => {
    const user = userEvent.setup()
    show()
    await fill(user, 'visible-secret-1', 'visible-secret-2', 'visible-secret-3')
    expect(document.body.textContent).not.toMatch(/visible-secret/)
  })
})
