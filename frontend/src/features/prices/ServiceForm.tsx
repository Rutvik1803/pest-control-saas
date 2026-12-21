import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { Link } from 'react-router'

import { ApiError } from '@/api/client'
import { Select } from '@/components/Select'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { canonicalAmount } from '@/lib/decimal'
import { formatRupees } from '@/lib/format'

import { PEST_TYPES } from './api'
import { serviceSchema, type ServiceFormInput, type ServiceFormValues } from './serviceSchema'

const FIELD_FOR_SERVER_NAME = { name: 'name', pest_type: 'pestType', rate_per_sqft: 'rate', warranty_months: 'warrantyMonths', is_active: 'isActive' } as const

function FieldError({ id, message }: { id: string; message: string | undefined }) {
  return message ? (
    <p id={id} className="text-base text-destructive">
      {message}
    </p>
  ) : null
}

type Props = {
  defaults: ServiceFormInput
  submitLabel: string
  /** Editing: the rate as saved, so a change can be explained, and the "sold" box is shown. */
  editing?: { originalRate: string }
  save: (values: ServiceFormValues) => Promise<void>
  cancelTo: string
}

/** One form for adding a service and for changing one. */
export function ServiceForm({ defaults, submitLabel, editing, save, cancelTo }: Props) {
  const [problem, setProblem] = useState<string | null>(null)
  const {
    register,
    handleSubmit,
    setError,
    control,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<ServiceFormInput, unknown, ServiceFormValues>({ resolver: zodResolver(serviceSchema), defaultValues: defaults })

  async function submit(values: ServiceFormValues) {
    setProblem(null)
    try {
      await save(values)
    } catch (error) {
      if (!(error instanceof ApiError)) return setProblem('Something went wrong. Please try again.')
      if (error.status === 401) return // the session ended: the app is already taking the person to sign in
      if (error.status === 409) return setError('name', { message: error.message }) // "You already have a service with that name."
      let shown = false
      for (const [serverName, message] of Object.entries(error.fieldErrors)) {
        const field = FIELD_FOR_SERVER_NAME[serverName as keyof typeof FIELD_FOR_SERVER_NAME]
        if (field) {
          setError(field, { message })
          shown = true
        }
      }
      if (!shown) setProblem(error.message)
    }
  }

  // Say what a rate change will and will not do, as soon as the new rate is a valid, different amount.
  const typedRate = canonicalAmount(useWatch({ control, name: 'rate' }) ?? '')
  const rateChange = editing && typedRate && typedRate !== canonicalAmount(editing.originalRate) ? { from: editing.originalRate, to: typedRate } : null

  return (
    <form onSubmit={handleSubmit(submit)} noValidate className="flex max-w-xl flex-col gap-4">
      {problem ? (
        <p role="alert" className="rounded-lg bg-destructive-soft p-3 text-base font-medium text-destructive">
          {problem}
        </p>
      ) : null}

      <div className="flex flex-col gap-2">
        <Label htmlFor="name">Service name</Label>
        <Input id="name" autoComplete="off" aria-describedby={errors.name ? 'name-error' : 'name-hint'} aria-invalid={errors.name ? true : undefined} {...register('name')} />
        <p id="name-hint" className="text-base text-muted-foreground">
          For example: Cockroach - drilling treatment.
        </p>
        <FieldError id="name-error" message={errors.name?.message} />
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="pestType">What it treats</Label>
        <Select id="pestType" aria-invalid={errors.pestType ? true : undefined} aria-describedby={errors.pestType ? 'pest-error' : undefined} {...register('pestType')}>
          <option value="" disabled>
            Choose…
          </option>
          {PEST_TYPES.map((pest) => (
            <option key={pest.value} value={pest.value}>
              {pest.label}
            </option>
          ))}
        </Select>
        <FieldError id="pest-error" message={errors.pestType?.message} />
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="rate">Price per square foot (₹)</Label>
        <Input
          id="rate"
          inputMode="decimal"
          autoComplete="off"
          aria-describedby={errors.rate ? 'rate-error' : 'rate-hint'}
          aria-invalid={errors.rate ? true : undefined}
          {...register('rate')}
        />
        <p id="rate-hint" className="text-base text-muted-foreground">
          In rupees, for example 2.50.
        </p>
        <FieldError id="rate-error" message={errors.rate?.message} />
        {rateChange ? (
          <p role="note" className="rounded-lg bg-info-soft p-3 text-base text-info">
            The price changes from {formatRupees(rateChange.from)} to {formatRupees(rateChange.to)} per sq ft. It applies to quotes made from now on. Quotes and jobs that already exist keep the price they were made with.
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="warrantyMonths">Warranty (months)</Label>
        <Input
          id="warrantyMonths"
          inputMode="numeric"
          autoComplete="off"
          aria-describedby={errors.warrantyMonths ? 'warranty-error' : 'warranty-hint'}
          aria-invalid={errors.warrantyMonths ? true : undefined}
          {...register('warrantyMonths')}
        />
        <p id="warranty-hint" className="text-base text-muted-foreground">
          How long the customer is covered after the job. Use 0 for no warranty.
        </p>
        <FieldError id="warranty-error" message={errors.warrantyMonths?.message} />
      </div>

      {editing ? (
        <label className="flex min-h-11 items-start gap-3 text-base">
          <input type="checkbox" className="mt-1 size-6 shrink-0 accent-primary" {...register('isActive')} />
          <span>
            Sold now
            <span className="block text-muted-foreground">Untick when you stop selling it. It disappears from new quotes, and old jobs keep it.</span>
          </span>
        </label>
      ) : null}

      <Button type="submit" size="lg" disabled={isSubmitting || (editing !== undefined && !isDirty)} className="mt-2">
        {isSubmitting ? 'Saving…' : submitLabel}
      </Button>
      <Button asChild variant="ghost" size="lg">
        <Link to={cancelTo}>Cancel</Link>
      </Button>
    </form>
  )
}
