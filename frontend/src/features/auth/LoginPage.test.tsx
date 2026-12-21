import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { renderApp } from '@/test/renderApp'

import { fetchMe, login, type SessionUser } from './api'
import { LoginPage } from './LoginPage'

vi.mock('./api', () => ({ login: vi.fn(), fetchMe: vi.fn(), logout: vi.fn(), changePassword: vi.fn() }))
const mockLogin = vi.mocked(login)
const mockFetchMe = vi.mocked(fetchMe)

const OWNER: SessionUser = { id: 1, name: 'Asha', role: 'owner', business_id: 3 }
const TECH: SessionUser = { id: 3, name: 'Imran', role: 'technician', business_id: 3 }

function show(entry: Parameters<typeof renderApp>[1] = '/login') {
  return renderApp(
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/" element={<h1>Signed in home</h1>} />
      <Route path="/customers" element={<h1>Customers page</h1>} />
      <Route path="/today" element={<h1>Today page</h1>} />
    </Routes>,
    entry,
  )
}
const phone = () => screen.getByLabelText('Phone number') as HTMLInputElement
const password = () => screen.getByLabelText('Password') as HTMLInputElement
const submit = () => screen.getByRole('button', { name: /sign in|try again|signing in/i })

async function fill(user: ReturnType<typeof userEvent.setup>, p = '9876543210', pw = 'correct horse battery') {
  await user.type(phone(), p)
  await user.type(password(), pw)
}

// Braces matter: a function RETURNED from beforeEach is run by Vitest as cleanup, and mockReset() returns the mock itself.
beforeEach(() => {
  mockLogin.mockReset()
  mockFetchMe.mockReset()
  mockFetchMe.mockResolvedValue(null) // nobody is signed in
})

describe('the login screen', () => {
  it('has a heading, labelled fields, and the right keyboard and password-manager hints', () => {
    show()
    expect(screen.getByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument()
    expect(phone()).toHaveAttribute('type', 'tel')
    expect(phone()).toHaveAttribute('inputmode', 'tel')
    expect(phone()).toHaveAttribute('autocomplete', 'username')
    expect(password()).toHaveAttribute('type', 'password')
    expect(password()).toHaveAttribute('autocomplete', 'current-password')
    expect(document.title).toBe('Sign in · Pest Control')
  })

  it('checks both fields before sending anything', async () => {
    const user = userEvent.setup()
    show()
    await user.click(submit())
    expect(await screen.findByText('Enter your phone number.')).toBeInTheDocument()
    expect(screen.getByText('Enter your password.')).toBeInTheDocument()
    expect(phone()).toHaveAttribute('aria-invalid', 'true')
    expect(phone()).toHaveAccessibleDescription('Enter your phone number.')
    expect(mockLogin).not.toHaveBeenCalled()
  })

  it('sends the phone and password, then moves on', async () => {
    mockLogin.mockResolvedValue(OWNER)
    const user = userEvent.setup()
    show()
    await fill(user, '  9876543210 ', 'correct horse battery')
    await user.click(submit())
    expect(await screen.findByRole('heading', { name: 'Signed in home' })).toBeInTheDocument()
    expect(mockLogin).toHaveBeenCalledWith({ phone: '9876543210', password: 'correct horse battery' })
  })

  it('works with the Enter key', async () => {
    mockLogin.mockResolvedValue(OWNER)
    const user = userEvent.setup()
    show()
    await user.type(phone(), '9876543210')
    await user.type(password(), 'pw{Enter}')
    expect(await screen.findByRole('heading', { name: 'Signed in home' })).toBeInTheDocument()
  })

  it('shows the generic message, keeps the phone, clears and focuses the password', async () => {
    mockLogin.mockImplementation(() => Promise.reject(new ApiError(401, 'Invalid phone or password.')))
    const user = userEvent.setup()
    show()
    await fill(user)
    await user.click(submit())
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid phone or password.')
    expect(phone().value).toBe('9876543210')
    expect(password().value).toBe('')
    expect(password()).toHaveFocus()
    expect(screen.queryByText('correct horse battery')).toBeNull()
  })

  it('says the same thing for every failed sign-in (it cannot tell a locked account from a wrong password)', async () => {
    mockLogin.mockImplementation(() => Promise.reject(new ApiError(401, 'Invalid phone or password.')))
    const user = userEvent.setup()
    show()
    await fill(user)
    await user.click(submit())
    const first = (await screen.findByRole('alert')).textContent
    await user.type(password(), 'another')
    await user.click(submit())
    await waitFor(() => expect(mockLogin).toHaveBeenCalledTimes(2))
    expect(screen.getByRole('alert').textContent).toBe(first)
    expect(screen.getByText(/locked accounts open again after 15 minutes/i)).toBeInTheDocument()
  })

  it('explains a 403 as "wrong address" and tells a network failure plainly', async () => {
    const user = userEvent.setup()
    mockLogin.mockImplementationOnce(() => Promise.reject(new ApiError(403, "You don't have permission to do that.")))
    show()
    await fill(user)
    await user.click(submit())
    expect(await screen.findByRole('alert')).toHaveTextContent(/not available from this address/i)

    mockLogin.mockImplementationOnce(() => Promise.reject(new ApiError(0, "We can't reach the server. Check your internet connection and try again.")))
    await user.type(password(), 'x')
    await user.click(submit())
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/can't reach the server/i))
  })

  it('shows a plain message for a failure it did not expect', async () => {
    mockLogin.mockImplementation(() => Promise.reject(new Error('TypeError: x is undefined at secret/path.ts:1')))
    const user = userEvent.setup()
    show()
    await fill(user)
    await user.click(submit())
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Something went wrong. Please try again.')
    expect(alert).not.toHaveTextContent(/secret|undefined/)
  })

  it('cannot be sent twice while a request is waiting', async () => {
    let finish!: () => void
    mockLogin.mockReturnValue(new Promise((resolve) => (finish = () => resolve({ id: 1, name: 'A', role: 'owner', business_id: 1 }))))
    const user = userEvent.setup()
    show()
    await fill(user)
    await user.click(submit())
    expect(await screen.findByRole('button', { name: 'Signing in…' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Signing in…' }))
    await user.type(password(), '{Enter}')
    expect(mockLogin).toHaveBeenCalledTimes(1)
    await act(async () => finish())
    expect(await screen.findByRole('heading', { name: 'Signed in home' })).toBeInTheDocument()
  })

  it('can show and hide the password, and says what the button does', async () => {
    const user = userEvent.setup()
    show()
    const toggle = screen.getByRole('button', { name: 'Show password' })
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    await user.click(toggle)
    expect(password()).toHaveAttribute('type', 'text')
    expect(screen.getByRole('button', { name: 'Hide password' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: 'Hide password' }))
    expect(password()).toHaveAttribute('type', 'password')
  })
})

describe('too many attempts', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('locks the button with a countdown, then lets the person try again', async () => {
    mockLogin.mockImplementation(() => Promise.reject(new ApiError(429, 'Too many attempts. Please wait 3 seconds and try again.', {}, 3)))
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    show()
    await fill(user)
    await user.click(submit())
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many attempts. Please wait 3 seconds and try again.')
    expect(screen.getByRole('button', { name: 'Try again in 3s' })).toBeDisabled()
    await act(async () => void vi.advanceTimersByTime(1000))
    expect(screen.getByRole('button', { name: 'Try again in 2s' })).toBeDisabled()
    // One second at a time, like a real clock: React schedules each tick after it re-renders.
    await act(async () => void vi.advanceTimersByTime(1000))
    expect(screen.getByRole('button', { name: 'Try again in 1s' })).toBeDisabled()
    await act(async () => void vi.advanceTimersByTime(1000))
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeEnabled()
    expect(mockLogin).toHaveBeenCalledTimes(1)
  })

  it('does not let Enter bypass the countdown', async () => {
    mockLogin.mockImplementation(() => Promise.reject(new ApiError(429, 'Too many attempts.', {}, 30)))
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    show()
    await fill(user)
    await user.click(submit())
    await screen.findByRole('button', { name: /try again in/i })
    await user.type(password(), 'pw{Enter}')
    expect(mockLogin).toHaveBeenCalledTimes(1)
  })
})


describe('where signing in leads', () => {
  it('returns to the page the person was trying to reach', async () => {
    mockLogin.mockResolvedValue(OWNER)
    const user = userEvent.setup()
    show({ pathname: '/login', state: { from: { pathname: '/customers', search: '', hash: '' } } })
    await fill(user)
    await user.click(submit())
    expect(await screen.findByRole('heading', { name: 'Customers page' })).toBeInTheDocument()
  })

  it('ignores an address that would lead to another site, and goes home instead', async () => {
    mockLogin.mockResolvedValue(OWNER)
    const user = userEvent.setup()
    show({ pathname: '/login', state: { from: '//evil.example/phish' } })
    await fill(user)
    await user.click(submit())
    expect(await screen.findByRole('heading', { name: 'Signed in home' })).toBeInTheDocument()
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/$/)
  })

  it('takes a technician to their day', async () => {
    mockLogin.mockResolvedValue(TECH)
    const user = userEvent.setup()
    show()
    await fill(user)
    await user.click(submit())
    expect(await screen.findByRole('heading', { name: 'Today page' })).toBeInTheDocument()
  })

  it('skips the form when someone is already signed in', async () => {
    mockFetchMe.mockResolvedValue(OWNER)
    show()
    expect(await screen.findByRole('heading', { name: 'Signed in home' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Password')).toBeNull()
  })
})

describe('after a session ended', () => {
  it('says so, politely, and hides the notice once a real problem appears', async () => {
    mockLogin.mockImplementation(() => Promise.reject(new ApiError(401, 'Invalid phone or password.')))
    const user = userEvent.setup()
    show({ pathname: '/login', state: { expired: true } })
    expect(await screen.findByRole('status')).toHaveTextContent('Your session ended. Please sign in again.')
    await fill(user)
    await user.click(submit())
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid phone or password.')
    expect(screen.queryByText(/session ended/i)).toBeNull()
  })

  it('shows no such notice on a normal visit', async () => {
    show()
    await screen.findByRole('heading', { name: 'Sign in' })
    expect(screen.queryByRole('status')).toBeNull()
  })
})
