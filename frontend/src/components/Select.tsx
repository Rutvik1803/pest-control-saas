import { cn } from '@/lib/utils'

/**
 * The browser's own drop-down: on a phone it opens the phone's native picker, which is easier to use than any custom
 * list. 44 px tall and 16 px text like every other field (a smaller size makes iPhones zoom in).
 */
export function Select({ className, children, ...props }: React.ComponentProps<'select'>) {
  return (
    <select
      className={cn(
        'h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 text-base shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20',
        className,
      )}
      {...props}
    >
      {children}
    </select>
  )
}
