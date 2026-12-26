import { describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'

import { availability, deviceOf, isSubscribed, turnOff, turnOn, urlBase64ToBytes } from './browserPush'
import { fakePhone, fakeSub, KEY_BYTES, PUBLIC_KEY } from '@/test/pushPhone'

describe('availability', () => {
  it.each([
    ['a phone with everything', {}, 'ok'],
    ['a browser with no push support', { hasPushManager: false }, 'unsupported'],
    ['a browser with no service worker', { hasServiceWorker: false }, 'unsupported'],
    ['a browser with no notifications', { hasNotification: false }, 'unsupported'],
    ['an iPhone in a browser tab (push is missing until the app is on the home screen)', { isIos: true, isStandalone: false, hasPushManager: false }, 'install-first'],
    ['an iPhone app on the home screen that is too old', { isIos: true, isStandalone: true, hasPushManager: false }, 'update-ios'],
    ['an iPhone app on the home screen, new enough', { isIos: true, isStandalone: true }, 'ok'],
  ] as const)('%s -> %s', (_label, abilities, expected) => {
    expect(availability(fakePhone(abilities).env)).toBe(expected)
  })
})

describe('urlBase64ToBytes', () => {
  it('turns the server key into the exact bytes the browser wants', () => {
    expect([...urlBase64ToBytes(PUBLIC_KEY)]).toEqual([...KEY_BYTES])
  })
  it('handles the URL-safe alphabet and missing padding', () => {
    expect([...urlBase64ToBytes('_-8')]).toEqual([0xff, 0xef])
    expect([...urlBase64ToBytes('AQID')]).toEqual([1, 2, 3])
  })
})

describe('deviceOf', () => {
  it('reads the address and the two keys', () => {
    expect(deviceOf(fakeSub())).toEqual({ endpoint: 'https://fcm.googleapis.com/fcm/send/abc', p256dh: 'BP256dhKeyForTestsOnly0123456789', auth: 'AuthSecret0123456' })
  })
  it.each([[{ endpoint: 'x' }], [{ keys: { p256dh: 'a', auth: 'b' } }], [{ endpoint: 'x', keys: { p256dh: 'a' } }], [{ endpoint: 'x', keys: { auth: 'b' } }]])('refuses an incomplete answer %j', (json) => {
    expect(() => deviceOf({ ...fakeSub(), toJSON: () => json })).toThrow()
  })
})

describe('isSubscribed', () => {
  it('is yes only when the browser holds a subscription', async () => {
    expect(await isSubscribed(fakePhone({ existing: fakeSub() }).env)).toBe(true)
    expect(await isSubscribed(fakePhone({ existing: null }).env)).toBe(false)
  })
  it('is no, not an error, when the phone cannot or the worker is not ready', async () => {
    expect(await isSubscribed(fakePhone({ hasPushManager: false }).env)).toBe(false)
    expect(await isSubscribed(fakePhone({ readyFails: true }).env)).toBe(false)
  })
})

describe('turnOn', () => {
  const save = () => vi.fn(async () => ({}))

  it('asks permission FIRST (straight from the tap, which an iPhone insists on), then subscribes with the server key, then tells the server', async () => {
    const phone = fakePhone({ permission: 'default' })
    const saved = save()
    expect(await turnOn(phone.env, PUBLIC_KEY, saved)).toEqual({ ok: true })
    expect(phone.order).toEqual(['requestPermission', 'registration', 'getSubscription', 'subscribe'])
    const options = phone.subscribe.mock.calls[0]![0] as { userVisibleOnly: boolean; applicationServerKey: Uint8Array }
    expect(options.userVisibleOnly).toBe(true) // the browser requires every push to be shown
    expect([...options.applicationServerKey]).toEqual([...KEY_BYTES])
    expect(saved).toHaveBeenCalledWith({ endpoint: 'https://fcm.googleapis.com/fcm/send/abc', p256dh: 'BP256dhKeyForTestsOnly0123456789', auth: 'AuthSecret0123456' })
  })

  it('does not ask again when permission was already given', async () => {
    const phone = fakePhone({ permission: 'granted' })
    await turnOn(phone.env, PUBLIC_KEY, save())
    expect(phone.requestPermission).not.toHaveBeenCalled()
  })

  it.each(['denied', 'default'] as const)('stops, without subscribing or telling the server, when the answer is %s', async (answer) => {
    const phone = fakePhone({ permission: 'default', asked: answer })
    const saved = save()
    expect(await turnOn(phone.env, PUBLIC_KEY, saved)).toEqual({ ok: false, reason: 'blocked' })
    expect(phone.subscribe).not.toHaveBeenCalled()
    expect(saved).not.toHaveBeenCalled()
  })

  it('does nothing on a phone that cannot', async () => {
    const phone = fakePhone({ isIos: true, hasPushManager: false })
    expect(await turnOn(phone.env, PUBLIC_KEY, save())).toEqual({ ok: false, reason: 'unsupported' })
    expect(phone.requestPermission).not.toHaveBeenCalled()
  })

  it('reuses a subscription made with the same server key instead of making another', async () => {
    const phone = fakePhone({ permission: 'granted', existing: fakeSub('https://fcm.googleapis.com/fcm/send/old') })
    const saved = save()
    await turnOn(phone.env, PUBLIC_KEY, saved)
    expect(phone.subscribe).not.toHaveBeenCalled()
    expect(saved).toHaveBeenCalledWith(expect.objectContaining({ endpoint: 'https://fcm.googleapis.com/fcm/send/old' }))
  })

  it('starts again when the existing subscription was made for a different server key', async () => {
    const stale = fakeSub('https://fcm.googleapis.com/fcm/send/stale', Uint8Array.from({ length: 65 }, () => 9))
    const phone = fakePhone({ permission: 'granted', existing: stale })
    await turnOn(phone.env, PUBLIC_KEY, save())
    expect(stale.unsubscribe).toHaveBeenCalledOnce()
    expect(phone.subscribe).toHaveBeenCalledOnce()
  })

  it('leaves the phone NOT subscribed when the server refuses, and passes on the server\'s own words', async () => {
    const phone = fakePhone({ permission: 'granted' })
    const refusal = new ApiError(409, 'Notifications are not set up on the server yet.')
    await expect(turnOn(phone.env, PUBLIC_KEY, async () => Promise.reject(refusal))).rejects.toBe(refusal)
    const created = (await phone.subscribe.mock.results[0]!.value) as { unsubscribe: ReturnType<typeof vi.fn> }
    expect(created.unsubscribe).toHaveBeenCalledOnce() // rolled back, so the screen and the server agree
  })

  it.each([['the worker is not ready', { readyFails: true }], ['an incomplete address', {}]])('answers "failed" and does not throw when %s', async (_label, options) => {
    const phone = fakePhone({ permission: 'granted', ...options })
    if (_label === 'an incomplete address') phone.subscribe.mockResolvedValueOnce({ ...fakeSub(), toJSON: () => ({}) })
    expect(await turnOn(phone.env, PUBLIC_KEY, save())).toEqual({ ok: false, reason: 'failed' })
  })
})

describe('turnOff', () => {
  it('tells the server first, then the browser', async () => {
    const sub = fakeSub()
    const phone = fakePhone({ existing: sub })
    const order: string[] = []
    sub.unsubscribe.mockImplementation(async () => (order.push('browser'), true))
    await turnOff(phone.env, async () => void order.push('server'), true)
    expect(order).toEqual(['server', 'browser'])
  })

  it('when the server cannot be told, a deliberate "off" fails and leaves the phone on, so the screen stays true', async () => {
    const sub = fakeSub()
    const problem = new ApiError(0, 'No connection.')
    await expect(turnOff(fakePhone({ existing: sub }).env, async () => Promise.reject(problem), true)).rejects.toBe(problem)
    expect(sub.unsubscribe).not.toHaveBeenCalled()
  })

  it('when signing out, the same failure is ignored and the browser is switched off anyway', async () => {
    const sub = fakeSub()
    await turnOff(fakePhone({ existing: sub }).env, async () => Promise.reject(new Error('offline')), false)
    expect(sub.unsubscribe).toHaveBeenCalledOnce()
  })

  it('does nothing when there is nothing to turn off, or the phone cannot', async () => {
    const forget = vi.fn()
    await turnOff(fakePhone({ existing: null }).env, forget, true)
    await turnOff(fakePhone({ hasPushManager: false }).env, forget, true)
    expect(forget).not.toHaveBeenCalled()
  })
})
