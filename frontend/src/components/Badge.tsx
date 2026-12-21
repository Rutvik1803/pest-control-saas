import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

const TONES = {
  success: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-warning',
  info: 'bg-info-soft text-info',
  quiet: 'bg-muted text-muted-foreground',
} as const

/** A short status label. Colour never carries the meaning alone: the words do. */
export function Badge({ tone, children }: { tone: keyof typeof TONES; children: ReactNode }) {
  return <span className={cn('shrink-0 rounded-full px-2.5 py-1 text-sm font-medium', TONES[tone])}>{children}</span>
}
