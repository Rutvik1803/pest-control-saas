import { Eye, EyeOff } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

type Props = Omit<React.ComponentProps<typeof Input>, 'type'> & {
  /** What the field is called, so the show/hide button says "Show current password" and not just "Show password". */
  fieldName?: string
  /** Optional: lets the screen show the text itself (for example right after it makes a password to read out). Without it the field decides. */
  shown?: boolean
  onShownChange?: (shown: boolean) => void
}

/** A password field with a show/hide button, 44 px tall, with the keyboard hints phones need. */
export function PasswordInput({ className, fieldName = 'password', shown: controlled, onShownChange, ...props }: Props) {
  const [own, setOwn] = useState(false)
  const shown = controlled ?? own
  const setShown = (next: boolean) => (onShownChange ? onShownChange(next) : setOwn(next))
  return (
    <div className="relative">
      <Input {...props} type={shown ? 'text' : 'password'} autoCapitalize="none" autoCorrect="off" spellCheck={false} className={cn('pr-12', className)} />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="absolute top-0 right-0"
        aria-label={`${shown ? 'Hide' : 'Show'} ${fieldName}`}
        aria-pressed={shown}
        onClick={() => setShown(!shown)}
      >
        {shown ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
      </Button>
    </div>
  )
}
