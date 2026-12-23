import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { StickyTotal } from './StickyTotal'

describe('StickyTotal', () => {
  it('shows the server\'s total in Indian grouping, from its exact text', () => {
    render(<StickyTotal total="123456.50" stale={false} />)
    expect(screen.getByTestId('sticky-total')).toHaveTextContent('Total₹1,23,456.50')
  })
  it('says it is updating, instead of "Total", while the next price is worked out', () => {
    render(<StickyTotal total="3000.00" stale />)
    expect(screen.getByTestId('sticky-total')).toHaveTextContent('Updating…₹3,000.00')
  })
  it('is for the eyes only: hidden from assistive technology so the Price box is the one announced', () => {
    render(<StickyTotal total="3000.00" stale={false} />)
    expect(screen.getByTestId('sticky-total')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.queryByRole('status')).toBeNull()
  })
  it('never shows a made-up number for an odd total', () => {
    render(<StickyTotal total="not money" stale={false} />)
    expect(screen.getByTestId('sticky-total')).toHaveTextContent('Total—')
  })
})
