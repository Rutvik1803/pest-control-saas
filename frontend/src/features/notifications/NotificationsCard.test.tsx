import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { renderApp } from '@/test/renderApp'

import { fetchPushConfig, forgetSubscription, saveSubscription, sendTestNotification } from './api'
import { NotificationsCard } from './NotificationsCard'
import { fakePhone, fakeSub, PUBLIC_KEY, type FakePhone } from '@/test/pushPhone'

vi.mock('./api', async (original) => ({
  ...(await original<typeof import('./api')>()),
  fetchPushConfig: vi.fn(), saveSubscription: vi.fn(), forgetSubscription: vi.fn(), sendTestNotification: vi.fn(),
}))
const mockConfig = vi.mocked(fetchPushConfig)
const mockSave = vi.mocked(saveSubscription)
const mockForget = vi.mocked(forgetSubscription)
const mockTest = vi.mocked(sendTestNotification)

beforeEach(() => {
  for (const m of [mockConfig, mockSave, mockForget, mockTest]) m.mockReset()
  mockConfig.mockResolvedValue({ enabled: true, public_key: PUBLIC_KEY })
  mockSave.mockResolvedValue({})
  mockForget.mockResolvedValue(undefined)
  mockTest.mockResolvedValue(1)
})

function show(phone: FakePhone, role: 'owner' | 'staff' | 'technician' = 'technician') {
  return renderApp(<NotificationsCard role={role} env={phone.env} />, '/')
}
const card = () => screen.findByRole('region', { name: 'Notifications' })
const turnOnButton = () => screen.findByRole('button', { name: 'Turn on notifications' })

describe('what the card says before a choice', () => {
  it('tells a technician what they will get', async () => {
    show(fakePhone())
    expect(await card()).toHaveTextContent('when a new job is assigned to you')
  })

  it('does not promise the office anything yet, and says so', async () => {
    show(fakePhone(), 'owner')
    const section = await card()
    expect(section).toHaveTextContent('Messages for the office are coming later')
    expect(section).not.toHaveTextContent('assigned to you')
  })

  it.each([
    ['unsupported', { hasPushManager: false }, "This browser can't show notifications"],
    ['an iPhone not yet on the home screen', { isIos: true, hasPushManager: false }, 'Tap Share, then Add to Home Screen'],
    ['an iPhone that is too old', { isIos: true, isStandalone: true, hasPushManager: false }, 'iOS 16.4 or newer'],
  ] as const)('explains what to do on %s, with no button to press', async (_label, abilities, words) => {
    show(fakePhone(abilities))
    expect(await card()).toHaveTextContent(words)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(mockConfig).not.toHaveBeenCalled() // no point asking the server when this phone cannot
  })

  it('says so when the server has no push keys', async () => {
    mockConfig.mockResolvedValue({ enabled: false, public_key: null })
    show(fakePhone())
    expect(await card()).toHaveTextContent('not switched on for this app yet')
    expect(screen.queryByRole('button', { name: 'Turn on notifications' })).not.toBeInTheDocument()
  })

  it('says how to unblock it when the phone has said no', async () => {
    show(fakePhone({ permission: 'denied' }))
    const section = await card()
    await waitFor(() => expect(section).toHaveTextContent('Notifications are blocked for this app'))
    expect(section).toHaveTextContent('Settings, then Notifications, then Pest Control')
    expect(screen.queryByRole('button', { name: 'Turn on notifications' })).not.toBeInTheDocument()
  })

  it('offers to try again when the server could not be asked', async () => {
    mockConfig.mockRejectedValueOnce(new ApiError(0, 'No connection.'))
    show(fakePhone())
    expect(await screen.findByText(/couldn't check notifications/)).toBeInTheDocument()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await turnOnButton()).toBeInTheDocument()
  })
})

describe('turning on', () => {
  it('asks permission, subscribes, tells the server, and then shows that it is on', async () => {
    const phone = fakePhone()
    show(phone)
    const user = userEvent.setup()
    await user.click(await turnOnButton())
    expect(await screen.findByText('Notifications are on for this phone.', { selector: 'p.text-base.font-medium:not([role])' })).toBeInTheDocument()
    expect(phone.order[0]).toBe('registration') // (the very first call in the tap is the permission question: see browserPush.test)
    expect(phone.requestPermission).toHaveBeenCalledOnce()
    expect(mockSave).toHaveBeenCalledWith({ endpoint: 'https://fcm.googleapis.com/fcm/send/abc', p256dh: expect.any(String), auth: expect.any(String) })
    expect(screen.getByRole('button', { name: 'Send a test notification' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Turn off' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Notifications are on for this phone.')
  })

  it('stays off, with a plain line, when the permission question is closed without an answer', async () => {
    show(fakePhone({ asked: 'default' }))
    await userEvent.setup().click(await turnOnButton())
    expect(await screen.findByRole('alert')).toHaveTextContent('Notifications were not turned on. You can try again.')
    expect(mockSave).not.toHaveBeenCalled()
    expect(await turnOnButton()).toBeEnabled()
  })

  it('shows the blocked help when the person says no', async () => {
    show(fakePhone({ asked: 'denied' }))
    await userEvent.setup().click(await turnOnButton())
    expect(await screen.findByText(/Notifications are blocked for this app/)).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument() // the blocked help is the message; no second red box
  })

  it("shows the server's own words when it refuses, and stays off", async () => {
    mockSave.mockRejectedValue(new ApiError(422, 'That is not the address of a known push service.'))
    show(fakePhone({ permission: 'granted' }))
    await userEvent.setup().click(await turnOnButton())
    expect(await screen.findByRole('alert')).toHaveTextContent('That is not the address of a known push service.')
    expect(await turnOnButton()).toBeEnabled()
  })

  it('tells the person what to do when the app is not ready for it', async () => {
    show(fakePhone({ permission: 'granted', readyFails: true }))
    await userEvent.setup().click(await turnOnButton())
    expect(await screen.findByRole('alert')).toHaveTextContent("Close the app, open it again, and try once more.")
  })

  it('cannot be pressed twice at once (a quick double tap makes one request)', async () => {
    let finish: () => void = () => undefined
    mockSave.mockImplementation(() => new Promise((resolve) => void (finish = () => resolve({}))))
    show(fakePhone({ permission: 'granted' }))
    const button = await turnOnButton()
    // Two taps in the same instant: the screen has not had time to disable the button, so only the lock can stop the second one.
    act(() => {
      button.click()
      button.click()
    })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Turning on…' })).toBeDisabled())
    finish()
    await waitFor(() => expect(mockSave).toHaveBeenCalledTimes(1))
  })
})

describe('when it is already on', () => {
  const on = () => fakePhone({ permission: 'granted', existing: fakeSub() })

  it('opens already showing "on", with the test and off buttons', async () => {
    show(on())
    expect(await screen.findByRole('button', { name: 'Send a test notification' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Turn on notifications' })).not.toBeInTheDocument()
  })

  it('sends a test and says it was sent', async () => {
    show(on())
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Send a test notification' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Test sent. It should appear on this phone in a few seconds.')
  })

  it('says so, with what to try, when the server could not reach this phone', async () => {
    mockTest.mockResolvedValue(0)
    show(on())
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Send a test notification' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Try turning notifications off and on again.')
  })

  it("shows the server's words when the test is refused (for example this phone is not known to it)", async () => {
    mockTest.mockRejectedValue(new ApiError(409, 'Turn notifications on for this device first.'))
    show(on())
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Send a test notification' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Turn notifications on for this device first.')
  })

  it('turns off: the server is told, the phone is unsubscribed, and the button to turn on comes back', async () => {
    const phone = fakePhone({ permission: 'granted', existing: fakeSub() })
    show(phone)
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Turn off' }))
    expect(await turnOnButton()).toBeInTheDocument()
    expect(mockForget).toHaveBeenCalledWith('https://fcm.googleapis.com/fcm/send/abc')
    expect(screen.getByRole('status')).toHaveTextContent('Notifications are off for this phone.')
  })

  it('stays on, and says so, when the server could not be told (so the screen stays true)', async () => {
    mockForget.mockRejectedValue(new ApiError(0, 'No connection. Check your signal and try again.'))
    show(on())
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Turn off' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No connection.')
    expect(screen.getByRole('button', { name: 'Send a test notification' })).toBeInTheDocument()
  })
})
