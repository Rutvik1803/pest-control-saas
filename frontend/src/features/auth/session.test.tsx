import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi, beforeEach } from 'vitest'

import { ApiError } from '@/api/client'
import App from '@/App'
import { switchOffThisPhone } from '@/features/notifications/signOutCleanup'
import { renderApp } from '@/test/renderApp'

import { fetchMe, logout, type SessionUser } from './api'
import { SESSION_KEY } from './sessionContext'

vi.mock('./api', () => ({ fetchMe: vi.fn(), login: vi.fn(), logout: vi.fn(), changePassword: vi.fn() }))
vi.mock('@/features/notifications/signOutCleanup', () => ({ switchOffThisPhone: vi.fn(async () => undefined) }))
// The screens inside the app are not under test here, so their data calls just wait.
vi.mock('@/features/overview/api', () => ({ fetchOverview: vi.fn(() => new Promise(() => undefined)) }))
vi.mock('@/features/customers/api', () => ({ listCustomers: vi.fn(() => new Promise(() => undefined)), createCustomer: vi.fn(), PAGE_SIZE: 50 }))

// Capture the handler the session registers for "the server says your session is gone".
let sessionLost: (() => void) | undefined
vi.mock('@/api/client', async (original) => {
  const real = await original<typeof import('@/api/client')>()
  return { ...real, setSessionLostHandler: (handler: (() => void) | undefined) => void (sessionLost = handler) }
})

const mockFetchMe = vi.mocked(fetchMe)
const mockLogout = vi.mocked(logout)
const mockSwitchOff = vi.mocked(switchOffThisPhone)
const owner: SessionUser = { id: 1, name: 'Asha Patel', role: 'owner', business_id: 3 }
const staff: SessionUser = { id: 2, name: 'Ravi Shah', role: 'staff', business_id: 3 }
const tech: SessionUser = { id: 3, name: 'Imran Khan', role: 'technician', business_id: 3 }

const where = () => screen.getByTestId('where')
// The page also has a side menu for tablets (hidden by CSS on phones), so look inside the page content.
const page = () => within(screen.getByRole('main'))

beforeEach(() => {
  sessionLost = undefined
  mockFetchMe.mockReset()
  mockLogout.mockReset()
  mockSwitchOff.mockReset()
  mockSwitchOff.mockResolvedValue(undefined)
})

describe('route guards', () => {
  it('shows nothing private until the server has said who is signed in', async () => {
    let answer!: (u: SessionUser | null) => void
    mockFetchMe.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    renderApp(<App />, '/customers')
    expect(await screen.findByRole('status')).toHaveTextContent('Checking your sign-in…')
    expect(screen.queryByRole('heading', { name: 'Customers' })).toBeNull()
    await act(async () => answer(owner))
    expect(await screen.findByRole('heading', { name: 'Customers' })).toBeInTheDocument()
  })

  it('sends a signed-out visitor to sign in, remembering where they were going', async () => {
    mockFetchMe.mockResolvedValue(null)
    renderApp(<App />, '/jobs?day=today')
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(where()).toHaveTextContent('/login')
    expect(JSON.parse(where().dataset['state']!).from).toMatchObject({ pathname: '/jobs', search: '?day=today' })
  })

  it('lets owner and staff into the office screens, with the office menu', async () => {
    for (const user of [owner, staff]) {
      mockFetchMe.mockResolvedValue(user)
      const view = renderApp(<App />, '/customers')
      expect(await screen.findByRole('heading', { name: 'Customers' })).toBeInTheDocument()
      expect(screen.getAllByRole('link', { name: 'Money' }).length).toBeGreaterThan(0)
      view.unmount()
    }
  })

  it('keeps technicians out of the office screens: they go to their own day', async () => {
    mockFetchMe.mockResolvedValue(tech)
    renderApp(<App />, '/customers')
    expect(await screen.findByRole('heading', { name: 'Today' })).toBeInTheDocument()
    expect(where()).toHaveTextContent('/today')
    expect(screen.queryByRole('link', { name: 'Money' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Customers' })).toBeNull()
  })

  it('sends a technician who opens the home address to their day', async () => {
    mockFetchMe.mockResolvedValue(tech)
    renderApp(<App />, '/')
    expect(await screen.findByRole('heading', { name: 'Today' })).toBeInTheDocument()
  })

  it('sends owner and staff away from the technician screen', async () => {
    mockFetchMe.mockResolvedValue(owner)
    renderApp(<App />, '/today')
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument()
    expect(where()).toHaveTextContent('/')
  })

  it('lets every role open the account page', async () => {
    for (const user of [owner, staff, tech]) {
      mockFetchMe.mockResolvedValue(user)
      const view = renderApp(<App />, '/account')
      expect(await screen.findByRole('heading', { name: 'Account' })).toBeInTheDocument()
      expect(page().getByText(user.name)).toBeInTheDocument()
      view.unmount()
    }
  })

  it('says plainly when the server cannot be reached, and can try again', async () => {
    mockFetchMe.mockRejectedValueOnce(new ApiError(0, "We can't reach the server. Check your internet connection and try again."))
    mockFetchMe.mockResolvedValue(owner)
    const user = userEvent.setup()
    renderApp(<App />, '/customers')
    expect(await screen.findByRole('alert')).toHaveTextContent(/can't reach the server/i)
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { name: 'Customers' })).toBeInTheDocument()
  })
})

describe('signing out', () => {
  it('ends the session on the server, wipes everything cached, and goes to sign in', async () => {
    mockFetchMe.mockResolvedValue(owner)
    mockLogout.mockResolvedValue(undefined)
    const user = userEvent.setup()
    const { queryClient } = renderApp(<App />, '/account')
    await screen.findByRole('heading', { name: 'Account' })
    queryClient.setQueryData(['customers'], [{ name: 'Private Customer', phone: '9999999999' }]) // pretend a screen loaded this

    await user.click(page().getByRole('button', { name: 'Sign out' }))
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(mockLogout).toHaveBeenCalledTimes(1)
    expect(queryClient.getQueryData(['customers'])).toBeUndefined() // the next person on this phone sees none of it
    expect(queryClient.getQueryData(SESSION_KEY)).toBeNull()
    expect(where()).toHaveTextContent('/login')
    expect(JSON.parse(where().dataset['state']!)).toBeNull() // a deliberate sign-out is not "your session ended"
    expect(screen.queryByText(/session ended/i)).toBeNull()
  })

  it("first switches this phone's notifications off, then ends the session, so the next person on the phone gets none of this person's messages", async () => {
    const order: string[] = []
    mockFetchMe.mockResolvedValue(tech)
    mockSwitchOff.mockImplementation(async () => void order.push('notifications off'))
    mockLogout.mockImplementation(async () => void order.push('session ended'))
    const user = userEvent.setup()
    renderApp(<App />, '/account')
    await screen.findByRole('heading', { name: 'Account' })
    await user.click(page().getByRole('button', { name: 'Sign out' }))
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(order).toEqual(['notifications off', 'session ended']) // the server can only be told while still signed in
  })

  it('if the server cannot be told, it stays signed in and says so (the server session still exists)', async () => {
    mockFetchMe.mockResolvedValue(owner)
    mockLogout.mockRejectedValue(new ApiError(0, 'offline'))
    const user = userEvent.setup()
    renderApp(<App />, '/account')
    await screen.findByRole('heading', { name: 'Account' })
    await user.click(page().getByRole('button', { name: 'Sign out' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/couldn't sign you out/i)
    expect(screen.getByRole('heading', { name: 'Account' })).toBeInTheDocument()
    expect(page().getByRole('button', { name: 'Sign out' })).toBeEnabled() // can try again
  })

  it('a second press while it is working does nothing', async () => {
    mockFetchMe.mockResolvedValue(owner)
    let finish!: () => void
    mockLogout.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)))
    const user = userEvent.setup()
    renderApp(<App />, '/account')
    await screen.findByRole('heading', { name: 'Account' })
    await user.click(page().getByRole('button', { name: 'Sign out' }))
    const working = await page().findByRole('button', { name: 'Signing out…' })
    expect(working).toBeDisabled()
    await user.click(working)
    expect(mockLogout).toHaveBeenCalledTimes(1)
    await act(async () => finish())
  })
})

describe('when the session ends behind our back', () => {
  it('goes to sign in with a notice, and wipes the cache, when the server answers 401 to anything', async () => {
    mockFetchMe.mockResolvedValue(owner)
    const { queryClient } = renderApp(<App />, '/customers')
    await screen.findByRole('heading', { name: 'Customers' })
    queryClient.setQueryData(['customers'], ['secret'])

    act(() => sessionLost?.())
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Your session ended. Please sign in again.')
    expect(queryClient.getQueryData(['customers'])).toBeUndefined()
  })

  it('does the same when coming back to the app finds the session gone', async () => {
    mockFetchMe.mockResolvedValueOnce(owner)
    mockFetchMe.mockResolvedValue(null) // the re-check on returning to the app
    const { queryClient } = renderApp(<App />, '/customers')
    await screen.findByRole('heading', { name: 'Customers' })
    await act(async () => void (await queryClient.invalidateQueries({ queryKey: SESSION_KEY })))
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Your session ended. Please sign in again.')
  })

  it('does nothing when nobody was signed in (a 401 on the sign-in page is just a wrong password)', async () => {
    mockFetchMe.mockResolvedValue(null)
    renderApp(<App />, '/login')
    await screen.findByRole('heading', { name: 'Sign in' })
    act(() => sessionLost?.())
    await waitFor(() => expect(where()).toHaveTextContent('/login'))
    expect(screen.queryByText(/session ended/i)).toBeNull()
  })
})
