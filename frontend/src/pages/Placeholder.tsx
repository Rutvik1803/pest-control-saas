import { PageHeader } from '@/components/PageHeader'

/** Stands in for a screen that is built in a later step. */
export function Placeholder({ title, step }: { title: string; step: string }) {
  return (
    <>
      <PageHeader title={title} />
      <p className="rounded-xl border border-dashed p-6 text-muted-foreground">This screen is built in {step}.</p>
    </>
  )
}
