import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router'

const WAIT_MS = 3000

/**
 * After moving to another screen, puts keyboard focus on its heading.
 *
 * Without this, the link that was tapped disappears with the old screen and focus falls back to the top of the page: a screen
 * reader says nothing about the new screen, and a keyboard user has to tab through the whole menu again to reach it. With it, the
 * new heading is read out and the next Tab goes to the first thing on the screen.
 *
 * - Only when the path changes: not for a filter or a search that only changes the address's query, and not on the first load.
 * - A screen whose code is still being fetched has no heading yet, so it waits for it (and gives up after a few seconds, putting
 *   focus on the content area instead).
 * - If the person has already started using something on the new screen (typing in a box), it leaves focus where it is.
 */
export function useFocusOnNavigation(): void {
  const { pathname } = useLocation()
  // The path the focus was last handled for. (A flag for "first time" would be wrong: in development React runs every effect twice on
  // purpose, and the second run would be taken for a move to another screen.)
  const handled = useRef(pathname)
  useEffect(() => {
    if (handled.current === pathname) return
    handled.current = pathname
    const main = document.getElementById('main')
    if (!main) return
    let done = false
    const settle = (): boolean => {
      if (done) return true
      const active = document.activeElement
      if (active && active !== document.body && active !== main && main.contains(active)) return (done = true)
      const heading = main.querySelector('h1')
      if (!heading) return false
      if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1') // so a script may focus it; it is not in the Tab order
      heading.focus()
      return (done = true)
    }
    if (settle()) return
    const observer = new MutationObserver(() => {
      if (settle()) observer.disconnect()
    })
    observer.observe(main, { childList: true, subtree: true })
    const giveUp = setTimeout(() => {
      observer.disconnect()
      if (!done) main.focus()
    }, WAIT_MS)
    return () => {
      observer.disconnect()
      clearTimeout(giveUp)
    }
  }, [pathname])
}
