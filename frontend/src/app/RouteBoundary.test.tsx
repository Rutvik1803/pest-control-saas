import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { lazy, useState } from 'react'
import { Link, MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { RouteBoundary } from './RouteBoundary'

const reload = vi.fn()
const original = window.location
afterEach(() => {
  reload.mockReset()
  Object.defineProperty(window, 'location', { value: original, configurable: true })
})
const stubReload = () => Object.defineProperty(window, 'location', { value: { ...original, reload }, configurable: true })

function Broken({ error }: { error: Error }): never {
  throw error
}

function show(screen: React.ReactNode) {
  return render(
    <MemoryRouter initialEntries={['/a']}>
      <nav>
        <Link to="/a">To A</Link> <Link to="/b">To B</Link>
      </nav>
      <RouteBoundary>
        <Routes>
          <Route path="/a" element={screen} />
          <Route path="/b" element={<h1>Screen B</h1>} />
        </Routes>
      </RouteBoundary>
    </MemoryRouter>,
  )
}

describe('the frame around every screen', () => {
  it('shows the screen when it is fine', () => {
    show(<h1>Screen A</h1>)
    expect(screen.getByRole('heading', { name: 'Screen A' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('says so while a screen\'s code is still being fetched, then shows it', async () => {
    let arrive: (m: { default: () => React.ReactElement }) => void = () => undefined
    const Late = lazy(() => new Promise<{ default: () => React.ReactElement }>((resolve) => void (arrive = resolve)))
    show(<Late />)
    expect(screen.getByText('Opening…')).toBeInTheDocument()
    arrive({ default: () => <h1>Late screen</h1> })
    expect(await screen.findByRole('heading', { name: 'Late screen' })).toBeInTheDocument()
    expect(screen.queryByText('Opening…')).toBeNull()
  })

  it('a screen that could not be downloaded is a message and a button, not a blank page', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined) // React reports a caught error to the console; the test expects it
    const Failed = lazy(() => Promise.reject(new TypeError('Failed to fetch dynamically imported module: https://x.test/assets/TeamPage-abc.js')))
    show(<Failed />)
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('This screen could not be loaded. Check your connection, then reload the app.')
    expect(alert).not.toHaveTextContent('assets/TeamPage') // the browser's own words are never shown
    stubReload()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Reload the app' }))
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('a screen that breaks while drawing is a different, plain message, and says nothing about what broke', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    show(<Broken error={new TypeError('Cannot read properties of undefined (reading "Mehul Shah")')} />)
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('Something went wrong on this screen. Reloading the app usually fixes it.')
    expect(alert).not.toHaveTextContent('Mehul Shah')
    expect(alert).not.toHaveTextContent('Cannot read')
  })

  it('the menu around a broken screen still works: moving to another screen starts fresh', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    show(<Broken error={new Error('boom')} />)
    expect(screen.getByRole('alert')).toBeInTheDocument()
    await userEvent.setup().click(screen.getByRole('link', { name: 'To B' }))
    expect(screen.getByRole('heading', { name: 'Screen B' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('a screen that was broken can be left and come back to when it works again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    function Flaky() {
      const [broken] = useState(() => !fixed.value)
      if (broken) throw new Error('first time')
      return <h1>Screen A works</h1>
    }
    const fixed = { value: false }
    show(<Flaky />)
    expect(screen.getByRole('alert')).toBeInTheDocument()
    fixed.value = true
    const user = userEvent.setup()
    await user.click(screen.getByRole('link', { name: 'To B' }))
    await user.click(screen.getByRole('link', { name: 'To A' }))
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Screen A works' })).toBeInTheDocument())
  })
})
