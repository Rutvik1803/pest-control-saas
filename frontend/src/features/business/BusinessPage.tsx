import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'

import { ApiError } from '@/api/client'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useSignedInUser } from '@/features/auth/sessionContext'
import { usePageTitle } from '@/lib/usePageTitle'

import { getBusiness, updateBusiness, type Business } from './api'
import { buildBusinessPatch, inputFromBusiness } from './buildBusinessPatch'
import { businessSchema, MAX_ADDRESS, MAX_TERMS, type BusinessFormInput, type BusinessFormValues } from './businessSchema'

const FIELD_FOR_SERVER_NAME = { name: 'name', phone: 'phone', address: 'address', upi_id: 'upiId', warranty_terms: 'warrantyTerms' } as const

function FieldError({ id, message }: { id: string; message: string | undefined }) {
  return message ? (
    <p id={id} className="text-base text-destructive">
      {message}
    </p>
  ) : null
}

/** `saved` lives in the page above, because saving replaces the form (it is rebuilt from what is now saved) and a notice kept inside would vanish with it. */
function BusinessForm({ business, canEdit, saved, setSaved }: { business: Business; canEdit: boolean; saved: boolean; setSaved: (saved: boolean) => void }) {
  const queryClient = useQueryClient()
  const [problem, setProblem] = useState<string | null>(null)
  const {
    register,
    handleSubmit,
    setError,
    reset,
    control,
    formState: { errors, isDirty },
  } = useForm<BusinessFormInput, unknown, BusinessFormValues>({ resolver: zodResolver(businessSchema), defaultValues: inputFromBusiness(business) })
  const [address, terms] = useWatch({ control, name: ['address', 'warrantyTerms'] })

  const save = useMutation({
    mutationFn: (values: BusinessFormValues) => {
      const patch = buildBusinessPatch(business, values)
      // Nothing changed after tidying (for example only a stray space): nothing to send, and nothing to say went wrong.
      return Object.keys(patch).length === 0 ? Promise.resolve(business) : updateBusiness(patch)
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(['business'], updated)
      reset(inputFromBusiness(updated)) // the boxes now show exactly what was saved
      setSaved(true)
      void queryClient.invalidateQueries({ queryKey: ['reminders'] }) // messages carry the business name
      void queryClient.invalidateQueries({ queryKey: ['reminder-settings'] })
    },
    onError: (error) => {
      setSaved(false)
      if (!(error instanceof ApiError)) return setProblem('Something went wrong. Please try again.')
      if (error.status === 401) return // the session ended: the app is already taking the person to sign in
      let shown = false
      for (const [serverName, message] of Object.entries(error.fieldErrors)) {
        const field = FIELD_FOR_SERVER_NAME[serverName as keyof typeof FIELD_FOR_SERVER_NAME]
        if (field) {
          setError(field, { message })
          shown = true
        }
      }
      if (!shown) setProblem(error.message)
    },
  })

  return (
    <form
      noValidate
      onSubmit={handleSubmit((values) => {
        setProblem(null)
        setSaved(false)
        save.mutate(values)
      })}
      className="flex max-w-xl flex-col gap-4"
    >
      {saved && !isDirty ? ( // it fades out as soon as something is changed again: it was about what was saved before
        <p role="status" className="rounded-lg bg-success-soft p-3 text-base font-medium text-success">
          Saved. Bills and service reports show these details whenever they are opened, so older ones show them too.
        </p>
      ) : null}
      {problem ? (
        <p role="alert" className="rounded-lg bg-destructive-soft p-3 text-base font-medium text-destructive">
          {problem}
        </p>
      ) : null}
      {canEdit ? null : (
        <p role="note" className="rounded-lg bg-info-soft p-3 text-base text-info">
          Only the owner can change these. You can read them here.
        </p>
      )}

      <div className="flex flex-col gap-2">
        <Label htmlFor="name">Business name</Label>
        <Input id="name" autoComplete="off" readOnly={!canEdit} aria-describedby={errors.name ? 'name-error' : 'name-hint'} aria-invalid={errors.name ? true : undefined} {...register('name')} />
        <p id="name-hint" className="text-base text-muted-foreground">
          Printed at the top of every bill and service report, and used in your WhatsApp messages.
        </p>
        <FieldError id="name-error" message={errors.name?.message} />
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="phone">Business phone number</Label>
        <Input id="phone" type="tel" inputMode="tel" autoComplete="off" readOnly={!canEdit} aria-describedby={errors.phone ? 'phone-error' : 'phone-hint'} aria-invalid={errors.phone ? true : undefined} {...register('phone')} />
        <p id="phone-hint" className="text-base text-muted-foreground">
          So customers can call you from a bill. Leave empty to print none.
        </p>
        <FieldError id="phone-error" message={errors.phone?.message} />
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="address">Business address</Label>
        <Textarea id="address" rows={3} readOnly={!canEdit} aria-describedby={errors.address ? 'address-count address-error' : 'address-count'} aria-invalid={errors.address ? true : undefined} {...register('address')} />
        <p id="address-count" className="text-base text-muted-foreground">
          {address.length} of {MAX_ADDRESS} characters
        </p>
        <FieldError id="address-error" message={errors.address?.message} />
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="upiId">UPI id</Label>
        <Input id="upiId" autoComplete="off" autoCapitalize="none" spellCheck={false} readOnly={!canEdit} aria-describedby={errors.upiId ? 'upi-error' : 'upi-hint'} aria-invalid={errors.upiId ? true : undefined} {...register('upiId')} />
        <p id="upi-hint" className="text-base text-muted-foreground">
          Printed on the bill so customers can pay by UPI. It looks like name@bank, for example shahpest@okaxis.
        </p>
        <FieldError id="upi-error" message={errors.upiId?.message} />
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="warrantyTerms">Warranty terms</Label>
        <Textarea id="warrantyTerms" rows={6} readOnly={!canEdit} aria-describedby={errors.warrantyTerms ? 'terms-hint terms-error' : 'terms-hint'} aria-invalid={errors.warrantyTerms ? true : undefined} {...register('warrantyTerms')} />
        <p id="terms-hint" className="text-base text-muted-foreground">
          Printed at the bottom of every bill: what the warranty covers and what it does not. {terms.length} of {MAX_TERMS} characters.
        </p>
        <FieldError id="terms-error" message={errors.warrantyTerms?.message} />
      </div>

      {canEdit ? (
        <Button type="submit" size="lg" disabled={!isDirty || save.isPending} className="self-start">
          {save.isPending ? 'Saving…' : 'Save changes'}
        </Button>
      ) : null}
    </form>
  )
}

/** The business's own details, printed on every bill and service report. Owner changes them; staff can read them. */
export function BusinessPage() {
  usePageTitle('Business details')
  const me = useSignedInUser()
  const [saved, setSaved] = useState(false)
  const query = useQuery({ queryKey: ['business'], queryFn: ({ signal }) => getBusiness(signal), staleTime: 30_000 })
  return (
    <>
      <PageHeader title="Business details" description="What is printed on every bill and service report." />
      {query.isPending ? (
        <p role="status" className="text-base text-muted-foreground">
          Loading…
        </p>
      ) : query.isError ? (
        <div role="alert" className="flex flex-col items-start gap-3 rounded-xl border border-destructive/30 bg-destructive-soft p-4">
          <p className="text-base font-medium text-destructive">{query.error.message}</p>
          <Button onClick={() => void query.refetch()}>Try again</Button>
        </div>
      ) : (
        // A different saved copy (for example after a refresh) is a different form: it starts from what is now saved.
        <BusinessForm key={JSON.stringify(query.data)} business={query.data} canEdit={me.role === 'owner'} saved={saved} setSaved={setSaved} />
      )}
    </>
  )
}
