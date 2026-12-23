import { zodResolver } from '@hookform/resolvers/zod'
import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useForm, useWatch, type Resolver } from 'react-hook-form'
import { Link, useNavigate } from 'react-router'

import { ApiError } from '@/api/client'
import { PageHeader } from '@/components/PageHeader'
import { PasswordInput } from '@/components/PasswordInput'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { canonicalAmount } from '@/lib/decimal'
import { usePageTitle } from '@/lib/usePageTitle'

import { addMember } from './api'
import { crossFieldProblems, memberSchema, type MemberFormInput, type MemberFormValues } from './memberSchema'
import { MIN_PASSWORD_LENGTH, suggestPassword } from './password'

/** The schema's own messages, plus the pay and password problems even while another field is still wrong. */
const schemaResolver = zodResolver(memberSchema)
const resolver: Resolver<MemberFormInput, unknown, MemberFormValues> = async (values, context, options) => {
  const result = await schemaResolver(values, context, options)
  const extra = Object.entries(crossFieldProblems(values))
  if (extra.length === 0) return result
  const errors: Record<string, unknown> = { ...(result.errors ?? {}) }
  for (const [field, message] of extra) if (!errors[field]) errors[field] = { type: 'validate', message }
  return { values: {}, errors } as ReturnType<typeof schemaResolver> extends Promise<infer R> ? R : never
}

const EMPTY: MemberFormInput = { name: '', phone: '', role: '' as never, jobPay: '', password: '' }
const FIELD_FOR_SERVER_NAME = { name: 'name', phone: 'phone', role: 'role', job_cut: 'jobPay', password: 'password' } as const

function FieldError({ id, message }: { id: string; message: string | undefined }) {
  return message ? (
    <p id={id} className="text-base text-destructive">
      {message}
    </p>
  ) : null
}

/** The owner adds a staff member or a technician, choosing their first password and telling it to them. */
export function NewMemberPage() {
  usePageTitle('Add a person')
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [problem, setProblem] = useState<string | null>(null)
  const [shown, setShown] = useState(false)
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    control,
    formState: { errors, isSubmitting },
  } = useForm<MemberFormInput, unknown, MemberFormValues>({ resolver, defaultValues: EMPTY })
  const role = useWatch({ control, name: 'role' })

  async function submit(values: MemberFormValues) {
    setProblem(null)
    try {
      const created = await addMember({
        name: values.name,
        phone: values.phone,
        password: values.password,
        role: values.role,
        job_cut: values.role === 'technician' ? (canonicalAmount(values.jobPay) as string) : '0.00',
      })
      void queryClient.invalidateQueries({ queryKey: ['team'] })
      void queryClient.invalidateQueries({ queryKey: ['technicians'] }) // a new technician can be given jobs at once
      navigate('/more/team', { state: { notice: `Added ${created.name}. Tell them their phone number and the password you chose. They can change it in Account. The app does not keep it.` } })
    } catch (error) {
      if (!(error instanceof ApiError)) return setProblem('Something went wrong. Please try again.')
      if (error.status === 401) return // the session ended: the app is already taking the person to sign in
      if (error.status === 409) return setError('phone', { message: error.message }) // "A user with this phone number already exists."
      let shownAt = false
      for (const [serverName, message] of Object.entries(error.fieldErrors)) {
        const field = FIELD_FOR_SERVER_NAME[serverName as keyof typeof FIELD_FOR_SERVER_NAME]
        if (field) {
          setError(field, { message })
          shownAt = true
        }
      }
      // A refusal of the password itself ("too common") comes as one sentence, not as a field.
      if (!shownAt) {
        if (error.status === 422) setError('password', { message: error.message })
        else setProblem(error.message)
      }
    }
  }

  return (
    <>
      <PageHeader title="Add a person" description="Give someone their own sign-in. They use their phone number and the password you choose." />
      <form onSubmit={handleSubmit(submit)} noValidate className="flex max-w-xl flex-col gap-4">
        {problem ? (
          <p role="alert" className="rounded-lg bg-destructive-soft p-3 text-base font-medium text-destructive">
            {problem}
          </p>
        ) : null}

        <div className="flex flex-col gap-2">
          <Label htmlFor="name">Name</Label>
          <Input id="name" autoComplete="off" aria-invalid={errors.name ? true : undefined} aria-describedby={errors.name ? 'name-error' : undefined} {...register('name')} />
          <FieldError id="name-error" message={errors.name?.message} />
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="phone">Phone number</Label>
          <Input id="phone" type="tel" inputMode="tel" autoComplete="off" aria-invalid={errors.phone ? true : undefined} aria-describedby={errors.phone ? 'phone-error' : 'phone-hint'} {...register('phone')} />
          <p id="phone-hint" className="text-base text-muted-foreground">
            This is what they type to sign in. It cannot be used by anyone else.
          </p>
          <FieldError id="phone-error" message={errors.phone?.message} />
        </div>

        <fieldset className="flex flex-col gap-2" aria-describedby={errors.role ? 'role-error' : undefined}>
          <legend className="mb-1 text-base font-medium">What they do</legend>
          <label className="flex min-h-11 items-start gap-3 text-base">
            <input type="radio" value="staff" className="mt-1 size-6 shrink-0 accent-primary" {...register('role')} />
            <span>
              Office staff
              <span className="block text-muted-foreground">Customers, jobs, bills and reminders. They never see technician pay.</span>
            </span>
          </label>
          <label className="flex min-h-11 items-start gap-3 text-base">
            <input type="radio" value="technician" className="mt-1 size-6 shrink-0 accent-primary" {...register('role')} />
            <span>
              Technician
              <span className="block text-muted-foreground">Sees only their own visits, with no prices.</span>
            </span>
          </label>
          <FieldError id="role-error" message={errors.role?.message} />
        </fieldset>

        {role === 'technician' ? (
          <div className="flex flex-col gap-2">
            <Label htmlFor="jobPay">Pay per job (₹)</Label>
            <Input id="jobPay" inputMode="decimal" autoComplete="off" aria-invalid={errors.jobPay ? true : undefined} aria-describedby={errors.jobPay ? 'pay-error' : 'pay-hint'} {...register('jobPay')} />
            <p id="pay-hint" className="text-base text-muted-foreground">
              A fixed amount for each job they finish, for example 500. Each technician can have a different amount.
            </p>
            <FieldError id="pay-error" message={errors.jobPay?.message} />
          </div>
        ) : null}

        <div className="flex flex-col gap-2">
          <Label htmlFor="password">First password</Label>
          <PasswordInput
            id="password"
            fieldName="first password"
            autoComplete="new-password"
            shown={shown}
            onShownChange={setShown}
            aria-invalid={errors.password ? true : undefined}
            aria-describedby={errors.password ? 'password-hint password-error' : 'password-hint'}
            {...register('password')}
          />
          <p id="password-hint" className="text-base text-muted-foreground">
            At least {MIN_PASSWORD_LENGTH} characters, not a common one, and without their phone number. Tell it to them privately. The app does not keep it and cannot show it again.
          </p>
          <FieldError id="password-error" message={errors.password?.message} />
          <Button
            type="button"
            variant="outline"
            size="lg"
            className="self-start"
            onClick={() => {
              setValue('password', suggestPassword(), { shouldValidate: true, shouldDirty: true })
              setShown(true) // so it can be read out
            }}
          >
            Suggest a password
          </Button>
        </div>

        <Button type="submit" size="lg" disabled={isSubmitting} className="mt-2">
          {isSubmitting ? 'Saving…' : 'Add this person'}
        </Button>
        <Button asChild variant="ghost" size="lg">
          <Link to="/more/team">Cancel</Link>
        </Button>
      </form>
    </>
  )
}
