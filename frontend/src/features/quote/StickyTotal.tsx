import { formatRupees } from '@/lib/format'

/**
 * On a phone the price is below the lines being typed, so with several lines it is out of sight while the square feet are
 * changed. This keeps the total on screen, just above the bottom menu. It is only a repeat of the number already in the Price
 * box (which is what is announced), so it is hidden from screen readers to avoid saying it twice, and it is not shown at tablet
 * size and up, where the price sits beside the lines.
 */
export function StickyTotal({ total, stale }: { total: string; stale: boolean }) {
  return (
    <div
      data-testid="sticky-total"
      aria-hidden="true"
      className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-10 -mx-4 mt-4 flex flex-wrap items-baseline justify-between gap-x-3 border-t bg-background px-4 py-3 shadow-[0_-4px_12px_rgb(0_0_0/0.06)] md:hidden"
    >
      <span className="text-base font-medium">{stale ? 'Updating…' : 'Total'}</span>
      <span className="text-2xl font-semibold tabular-nums">{formatRupees(total)}</span>
    </div>
  )
}
