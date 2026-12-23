import { beforeEach, describe, expect, it, vi } from 'vitest'

import { installStore, isAppleMobile, isInstalled, listenForInstallOffer, resetInstallOffer, showInstallOffer } from './install'

const target = () => {
  const handlers: Record<string, (event: Event) => void> = {}
  return { addEventListener: (t: string, f: (event: Event) => void) => void (handlers[t] = f), handlers } as never as Pick<Window, 'addEventListener'> & { handlers: Record<string, (event: Event) => void> }
}
const offerEvent = (outcome: 'accepted' | 'dismissed' = 'accepted') => Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt: vi.fn(async () => undefined), userChoice: Promise.resolve({ outcome }) })

beforeEach(() => {
  resetInstallOffer()
})

describe('the install offer', () => {
  it('is not there at first', () => {
    expect(installStore.getSnapshot()).toBe(false)
  })
  it('is kept when the browser makes it, and the browser\'s own small bar is held back', () => {
    const t = target()
    listenForInstallOffer(t)
    const event = offerEvent()
    t.handlers['beforeinstallprompt']!(event)
    expect(event.defaultPrevented).toBe(true)
    expect(installStore.getSnapshot()).toBe(true)
  })
  it('showing it asks the browser\'s question and says whether the person accepted', async () => {
    const t = target()
    listenForInstallOffer(t)
    const event = offerEvent('accepted')
    t.handlers['beforeinstallprompt']!(event)
    expect(await showInstallOffer()).toBe(true)
    expect(event.prompt).toHaveBeenCalledTimes(1)
    expect(installStore.getSnapshot()).toBe(false) // an offer can be used once
  })
  it('a "no" is reported as no', async () => {
    const t = target()
    listenForInstallOffer(t)
    t.handlers['beforeinstallprompt']!(offerEvent('dismissed'))
    expect(await showInstallOffer()).toBe(false)
  })
  it('with no offer there is nothing to show', async () => {
    expect(await showInstallOffer()).toBe(false)
  })
  it('once the app is installed the offer goes away', () => {
    const t = target()
    listenForInstallOffer(t)
    t.handlers['beforeinstallprompt']!(offerEvent())
    t.handlers['appinstalled']!(new Event('appinstalled'))
    expect(installStore.getSnapshot()).toBe(false)
  })
  it('listeners are told of every change, and a stopped one is not', () => {
    const t = target()
    listenForInstallOffer(t)
    const told = vi.fn()
    const stop = installStore.subscribe(told)
    t.handlers['beforeinstallprompt']!(offerEvent())
    expect(told).toHaveBeenCalledTimes(1)
    stop()
    t.handlers['appinstalled']!(new Event('appinstalled'))
    expect(told).toHaveBeenCalledTimes(1)
  })
})

describe('is the app already installed', () => {
  it('yes when it runs full screen from the home screen', () => {
    expect(isInstalled({ matchMedia: () => ({ matches: true }) as MediaQueryList })).toBe(true)
  })
  it('yes on an iPhone when opened from the home screen', () => {
    expect(isInstalled({ matchMedia: () => ({ matches: false }) as MediaQueryList, standalone: true })).toBe(true)
  })
  it('no in an ordinary browser tab', () => {
    expect(isInstalled({ matchMedia: () => ({ matches: false }) as MediaQueryList, standalone: false })).toBe(false)
    expect(isInstalled({})).toBe(false)
  })
  it('asks about the standalone display mode', () => {
    const ask = vi.fn(() => ({ matches: false }) as MediaQueryList)
    isInstalled({ matchMedia: ask })
    expect(ask).toHaveBeenCalledWith('(display-mode: standalone)')
  })
})

describe('is it an iPhone or iPad', () => {
  it('recognises them, and nothing else', () => {
    expect(isAppleMobile('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1')).toBe(true)
    expect(isAppleMobile('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)')).toBe(true)
    expect(isAppleMobile('Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/126 Mobile Safari/537.36')).toBe(false)
    expect(isAppleMobile('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/126 Safari/537.36')).toBe(false)
  })
})
