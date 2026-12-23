import type { ReactNode } from 'react'

/** The title at the top of every screen, with room for one main action (for example "Add customer"). */
export function PageHeader({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight break-words">{title}</h1>
        {description ? <p className="mt-1 text-base break-words text-muted-foreground">{description}</p> : null}
      </div>
      {/* With very large text a button's words are wider than the screen: let them wrap instead of pushing the page sideways. */}
      {action ? <div className="max-w-full [&>*]:max-w-full [&>*]:whitespace-normal [&>*]:text-center">{action}</div> : null}
    </div>
  )
}
