import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { InstallCard } from './InstallCard'
import { listenForInstallOffer, resetInstallOffer } from './install'
import { PwaBanners } from './PwaBanners'
import { resetUpdateState, watchRegistration } from './register'

const setOnline = (value: boolean) => {
  Object.defineProperty(navigator, 'onLine', { value, configurable: true })
  act(() => void window.dispatchEvent(new Event(value ? 'online' : 'offline')))
}
beforeEach(() => {
  resetUpdateState()
  resetInstallOffer()
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
})
afterEach(() => {
  vi.restoreAllMocks()
})

describe('the banners above every screen', () => {
  it('show nothing when there is a connection and no new version', () => {
    const { container } = render(<PwaBanners />)
    expect(container).toBeEmptyDOMElement()
  })

  it('say so plainly when the connection goes, and go away when it returns', () => {
    render(<PwaBanners />)
    setOnline(false)
    expect(screen.getByRole('status')).toHaveTextContent('You are offline.')
    expect(screen.getByRole('status')).toHaveTextContent('nothing can be saved or loaded until the signal is back')
    setOnline(true)
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('start offline when the page opens offline', () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    render(<PwaBanners />)
    expect(screen.getByRole('status')).toHaveTextContent('You are offline.')
  })

  it('offer a waiting new version, warn that it reloads, and apply it only when asked', async () => {
    const waiting = { postMessage: vi.fn(), state: 'installed' }
    render(<PwaBanners />)
    act(() => watchRegistration({ waiting, addEventListener: () => undefined } as never, { controller: {} as ServiceWorker }))
    expect(screen.getByRole('status')).toHaveTextContent('A new version of the app is ready.')
    expect(screen.getByRole('status')).toHaveTextContent('finish what you are typing first')
    expect(waiting.postMessage).not.toHaveBeenCalled() // nothing happens by itself
    await userEvent.setup().click(screen.getByRole('button', { name: 'Update now' }))
    expect(waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
    expect(screen.getByRole('button', { name: 'Updating…' })).toBeDisabled() // pressed once, cannot be pressed again
  })

  it('can show both at once', () => {
    render(<PwaBanners />)
    setOnline(false)
    act(() => watchRegistration({ waiting: { postMessage: vi.fn() }, addEventListener: () => undefined } as never, { controller: {} as ServiceWorker }))
    expect(screen.getAllByRole('status')).toHaveLength(2)
  })
})

describe('the install card', () => {
  it('shows nothing in an ordinary browser that has made no offer', () => {
    const { container } = render(<InstallCard installed={false} apple={false} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('offers an Install button once the browser has made its offer, and uses it', async () => {
    const handlers: Record<string, (event: Event) => void> = {}
    listenForInstallOffer({ addEventListener: (t: string, f: (event: Event) => void) => void (handlers[t] = f) } as never)
    const prompt = vi.fn(async () => undefined)
    render(<InstallCard installed={false} apple={false} />)
    act(() => handlers['beforeinstallprompt']!(Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt, userChoice: Promise.resolve({ outcome: 'accepted' }) })))
    expect(screen.getByRole('heading', { name: 'Put the app on your phone' })).toBeInTheDocument()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Install the app' }))
    expect(prompt).toHaveBeenCalledTimes(1)
  })

  it('on an iPhone or iPad tells how, since there is no button to press', () => {
    render(<InstallCard installed={false} apple />)
    expect(screen.getByText(/tap the Share button in Safari, then “Add to Home Screen”/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Install the app' })).toBeNull()
  })

  it('shows nothing when the app is already installed', () => {
    const { container } = render(<InstallCard installed apple />)
    expect(container).toBeEmptyDOMElement()
  })
})
