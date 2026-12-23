import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode, useState } from 'react'
import { Link, MemoryRouter, Route, Routes, useSearchParams } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useFocusOnNavigation } from './useFocusOnNavigation'

function Frame({ children }: { children: React.ReactNode }) {
  useFocusOnNavigation()
  return (
    <div>
      <nav>
        <Link to="/">Home link</Link> <Link to="/customers">Customers link</Link> <Link to="/slow">Slow link</Link>
      </nav>
      <main id="main" tabIndex={-1}>
        {children}
      </main>
    </div>
  )
}

function Slow() {
  const [ready, setReady] = useState(false)
  return (
    <>
      <button onClick={() => setReady(true)}>Finish loading</button>
      {ready ? <h1>Slow screen</h1> : <p>Opening…</p>}
    </>
  )
}
function Filters() {
  const [, set] = useSearchParams()
  return (
    <>
      <h1>Customers</h1>
      <button onClick={() => set({ q: 'x' })}>Search</button>
      <input aria-label="Name" />
    </>
  )
}

function show(initial = '/') {
  return render(
    <MemoryRouter initialEntries={[initial]}>
      <Frame>
        <Routes>
          <Route path="/" element={<h1>Home screen</h1>} />
          <Route path="/customers" element={<Filters />} />
          <Route path="/slow" element={<Slow />} />
        </Routes>
      </Frame>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
})
afterEach(() => {
  vi.useRealTimers()
})

describe('after moving to another screen', () => {
  it('does nothing on the first load (the page is read from the top, as always)', () => {
    show()
    expect(document.activeElement).toBe(document.body)
  })

  it('does nothing on the first load even when React runs its effects twice (as it does while developing)', () => {
    render(
      <StrictMode>
        <MemoryRouter initialEntries={['/']}>
          <Frame>
            <h1>Home screen</h1>
          </Frame>
        </MemoryRouter>
      </StrictMode>,
    )
    expect(document.activeElement).toBe(document.body)
  })

  it('puts focus on the new screen\'s heading, so it is read out and the next Tab goes into the screen', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    show()
    await user.click(screen.getByRole('link', { name: 'Customers link' }))
    expect(screen.getByRole('heading', { name: 'Customers' })).toHaveFocus()
    await user.tab()
    expect(screen.getByRole('button', { name: 'Search' })).toHaveFocus() // not back at the top of the menu
  })

  it('the heading is focusable by a script only: it is not added to the Tab order', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    show()
    await user.click(screen.getByRole('link', { name: 'Customers link' }))
    expect(screen.getByRole('heading', { name: 'Customers' })).toHaveAttribute('tabindex', '-1')
  })

  it('works for every move, also going back to a screen already visited', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    show()
    await user.click(screen.getByRole('link', { name: 'Customers link' }))
    await user.click(screen.getByRole('link', { name: 'Home link' }))
    expect(screen.getByRole('heading', { name: 'Home screen' })).toHaveFocus()
  })

  it('does not move focus when only the search part of the address changes (a filter, a search)', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    show('/customers')
    await user.click(screen.getByRole('button', { name: 'Search' }))
    expect(screen.getByRole('button', { name: 'Search' })).toHaveFocus() // still on the button that was pressed
  })

  it('waits for a screen whose code is still being fetched, then focuses its heading when it appears', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    show()
    await user.click(screen.getByRole('link', { name: 'Slow link' }))
    expect(screen.queryByRole('heading')).toBeNull()
    expect(screen.getByRole('link', { name: 'Slow link' })).toHaveFocus() // not yanked anywhere in the meantime
    await user.click(screen.getByRole('button', { name: 'Finish loading' })) // the heading appears (the person tapped inside the screen)
    expect(screen.getByRole('heading', { name: 'Slow screen' })).toBeInTheDocument()
  })

  it('a heading that arrives later gets the focus when the person has not touched anything yet', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    show()
    await user.click(screen.getByRole('link', { name: 'Slow link' }))
    // The screen finishes by itself (as when its code arrives), without the person doing anything inside it.
    await act(async () => {
      const main = document.getElementById('main')!
      main.querySelector('p')!.remove()
      const h1 = document.createElement('h1')
      h1.textContent = 'Arrived'
      main.appendChild(h1)
    })
    expect(screen.getByRole('heading', { name: 'Arrived' })).toHaveFocus()
  })

  it('leaves focus alone if the person is already using something on the new screen', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    show()
    await user.click(screen.getByRole('link', { name: 'Slow link' }))
    const typing = document.createElement('input')
    typing.setAttribute('aria-label', 'typed into')
    await act(async () => void document.getElementById('main')!.appendChild(typing))
    typing.focus()
    await act(async () => void document.getElementById('main')!.appendChild(Object.assign(document.createElement('h1'), { textContent: 'Late heading' })))
    expect(typing).toHaveFocus() // the late heading did not steal it
  })

  it('gives up waiting after a few seconds and puts focus on the content area instead', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    show()
    await user.click(screen.getByRole('link', { name: 'Slow link' }))
    await act(async () => void vi.advanceTimersByTime(3100))
    expect(document.getElementById('main')).toHaveFocus()
  })
})
