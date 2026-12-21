import { useEffect } from 'react'

const BRAND = 'Pest Control'

/** Sets the browser tab title, which screen readers announce when the page changes. */
export function usePageTitle(title: string): void {
  useEffect(() => {
    document.title = title === BRAND ? BRAND : `${title} · ${BRAND}`
  }, [title])
}
