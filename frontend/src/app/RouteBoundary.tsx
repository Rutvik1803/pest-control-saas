import { Component, Suspense, type ErrorInfo, type ReactNode } from 'react'
import { useLocation } from 'react-router'

import { Button } from '@/components/ui/button'

import { isLoadFailure } from './loadFailure'

type State = { failure: 'load' | 'crash' | null }

/**
 * Catches a screen that fails, so one broken screen is a message with a button and not a blank white page, and the menu around
 * it keeps working. It says nothing technical (the error's own words can hold internal details) and records nothing.
 */
class Boundary extends Component<{ children: ReactNode }, State> {
  state: State = { failure: null }
  static getDerivedStateFromError(error: unknown): State {
    return { failure: isLoadFailure(error) ? 'load' : 'crash' }
  }
  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Nothing is written anywhere on purpose: error text can contain customer details.
  }
  render() {
    if (this.state.failure === null) return this.props.children
    return (
      <div role="alert" className="flex max-w-xl flex-col items-start gap-3 rounded-xl border border-destructive/30 bg-destructive-soft p-4">
        <p className="text-base font-medium text-destructive">
          {this.state.failure === 'load'
            ? 'This screen could not be loaded. Check your connection, then reload the app.'
            : 'Something went wrong on this screen. Reloading the app usually fixes it.'}
        </p>
        <Button size="lg" onClick={() => window.location.reload()}>
          Reload the app
        </Button>
      </div>
    )
  }
}

/**
 * Around every screen inside the frame: while a screen's code is still being fetched it says so, and if the fetch (or the
 * screen) fails it shows a message. Moving to another screen starts fresh, so a broken screen never traps the person.
 */
export function RouteBoundary({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  return (
    <Boundary key={pathname}>
      <Suspense fallback={<p aria-live="polite" className="text-base text-muted-foreground">Opening…</p>}>{children}</Suspense>
    </Boundary>
  )
}
