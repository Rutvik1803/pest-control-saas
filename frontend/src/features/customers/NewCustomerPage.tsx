import { zodResolver } from '@hookform/resolvers/zod'
import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useNavigate } from 'react-router'

import { ApiError } from '@/api/client'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { usePageTitle } from '@/lib/usePageTitle'

import { createCustomer, listCustomers, type Customer } from './api'
import { customerSchema, type CustomerFormInput, type CustomerFormValues } from './customerSchema'

const EMPTY: CustomerFormInput = { name: '', phone: '', area: '', address: '', notes: '', whatsappOptOut: false }
const FIELDS = ['name', 'phone', 'area', 'address', 'notes'] as const

function FieldError({ id, message }: { id: string; message: string | undefined }) {
  return message ? (
    <p id={id} className="text-base text-destructive">
      {message}
    </p>
  ) : null
}

export function NewCustomerPage() {
  usePageTitle('Add customer')
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [problem, setProblem] = useState<string | null>(null)
  const [duplicate, setDuplicate] = useState<Customer | null>(null)
  const {
    register,
    handleSubmit,
    setError,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm<CustomerFormInput, unknown, CustomerFormValues>({ resolver: zodResolver(customerSchema), defaultValues: EMPTY })

  /** Saves the customer. Unless told to skip it, first checks whether this phone number is already in the book. */
  async function save(values: CustomerFormValues, skipDuplicateCheck: boolean) {
    setProblem(null)
    setDuplicate(null)
    try {
      if (!skipDuplicateCheck) {
        const matches = await listCustomers({ q: values.phone, offset: 0, limit: 20 })
        const same = matches.find((c) => c.phone === values.phone)
        if (same) {
          setDuplicate(same)
          return
        }
      }
      const created = await createCustomer({
        name: values.name,
        phone: values.phone,
        area: values.area,
        address: values.address,
        notes: values.notes,
        whatsapp_opt_out: values.whatsappOptOut,
      })
      void queryClient.invalidateQueries({ queryKey: ['customers'] }) // the list must show the new customer
      navigate('/customers', { state: { added: created.name } })
    } catch (error) {
      if (!(error instanceof ApiError)) return setProblem('Something went wrong. Please try again.')
      if (error.status === 401) return // the session ended: the app is already taking the person to sign in
      // The server can also say which field it dislikes.
      let shown = false
      for (const [field, message] of Object.entries(error.fieldErrors)) {
        if ((FIELDS as readonly string[]).includes(field)) {
          setError(field as (typeof FIELDS)[number], { message })
          shown = true
        }
      }
      if (!shown) setProblem(error.message)
    }
  }

  return (
    <>
      <PageHeader title="Add customer" description="Name and phone are needed. The rest can be added later." />
      <form onSubmit={handleSubmit((values) => save(values, false))} noValidate className="flex max-w-xl flex-col gap-4">
        {problem ? (
          <p role="alert" className="rounded-lg bg-destructive-soft p-3 text-base font-medium text-destructive">
            {problem}
          </p>
        ) : null}

        {duplicate ? (
          <div role="alert" className="flex flex-col gap-3 rounded-lg border border-warning/30 bg-warning-soft p-4">
            <p className="text-base font-medium text-warning">
              There is already a customer with this phone number: {duplicate.name}
              {duplicate.area ? ` (${duplicate.area})` : ''}. Is this a different person?
            </p>
            <div className="flex flex-wrap gap-3">
              <Button type="button" variant="outline" onClick={handleSubmit((values) => save(values, true))}>
                Add anyway
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setDuplicate(null)
                  setFocus('phone')
                }}
              >
                Change the number
              </Button>
            </div>
          </div>
        ) : null}

        <div className="flex flex-col gap-2">
          <Label htmlFor="name">Name</Label>
          <Input id="name" autoComplete="off" aria-invalid={errors.name ? true : undefined} aria-describedby={errors.name ? 'name-error' : undefined} {...register('name')} />
          <FieldError id="name-error" message={errors.name?.message} />
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="phone">Phone number</Label>
          <Input
            id="phone"
            type="tel"
            inputMode="tel"
            autoComplete="off"
            aria-invalid={errors.phone ? true : undefined}
            aria-describedby={errors.phone ? 'phone-error' : undefined}
            {...register('phone', { onChange: () => setDuplicate(null) })}
          />
          <FieldError id="phone-error" message={errors.phone?.message} />
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="area">Area</Label>
          <Input id="area" autoComplete="off" aria-describedby="area-hint area-error" aria-invalid={errors.area ? true : undefined} {...register('area')} />
          <p id="area-hint" className="text-base text-muted-foreground">
            The neighbourhood, for example Satellite. It makes customers easy to find.
          </p>
          <FieldError id="area-error" message={errors.area?.message} />
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="address">Address</Label>
          <Textarea id="address" rows={3} autoComplete="off" aria-invalid={errors.address ? true : undefined} aria-describedby={errors.address ? 'address-error' : undefined} {...register('address')} />
          <FieldError id="address-error" message={errors.address?.message} />
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="notes">Private notes</Label>
          <Textarea id="notes" rows={3} aria-describedby="notes-hint notes-error" aria-invalid={errors.notes ? true : undefined} {...register('notes')} />
          <p id="notes-hint" className="text-base text-muted-foreground">
            Only the office sees these, never the technician.
          </p>
          <FieldError id="notes-error" message={errors.notes?.message} />
        </div>

        <label className="flex min-h-11 items-center gap-3 text-base">
          <input type="checkbox" className="size-6 shrink-0 accent-primary" {...register('whatsappOptOut')} />
          This customer does not want WhatsApp messages
        </label>

        <Button type="submit" size="lg" disabled={isSubmitting} className="mt-2">
          {isSubmitting ? 'Saving…' : 'Save customer'}
        </Button>
        <Button asChild variant="ghost" size="lg">
          <Link to="/customers">Cancel</Link>
        </Button>
      </form>
    </>
  )
}
