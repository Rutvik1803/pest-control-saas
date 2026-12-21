import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link } from 'react-router'

import { ApiError } from '@/api/client'
import { PageHeader } from '@/components/PageHeader'
import { PasswordInput } from '@/components/PasswordInput'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { usePageTitle } from '@/lib/usePageTitle'

import { changePassword } from './api'
import { changePasswordSchema, MIN_PASSWORD_LENGTH, type ChangePasswordValues } from './changePasswordSchema'

const EMPTY: ChangePasswordValues = { currentPassword: '', newPassword: '', confirmPassword: '' }

function FieldError({ id, message }: { id: string; message: string | undefined }) {
  return message ? (
    <p id={id} className="text-base text-destructive">
      {message}
    </p>
  ) : null
}

export function ChangePasswordPage() {
  usePageTitle('Change password')
  const [problem, setProblem] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const {
    register,
    handleSubmit,
    reset,
    resetField,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm<ChangePasswordValues>({ resolver: zodResolver(changePasswordSchema), defaultValues: EMPTY })

  async function onSubmit(values: ChangePasswordValues) {
    setProblem(null)
    setDone(false)
    try {
      await changePassword({ currentPassword: values.currentPassword, newPassword: values.newPassword })
      reset(EMPTY) // nothing left on screen
      setDone(true)
    } catch (error) {
      if (error instanceof ApiError && error.status === 400) {
        // The server says the current password is wrong. Wrong guesses count toward the same lockout as sign-in.
        setProblem(error.message)
        resetField('currentPassword')
        setFocus('currentPassword')
      } else if (error instanceof ApiError && error.status !== 401) {
        // 401 means the session ended: the app is already sending the person to sign in.
        setProblem(error.message)
        resetField('newPassword')
        resetField('confirmPassword')
        setFocus('newPassword')
      }
    }
  }

  return (
    <>
      <PageHeader title="Change password" description="You will stay signed in here. Your other phones and computers will be signed out." />
      <div className="max-w-sm">
        {done ? (
          <p role="status" className="mb-4 rounded-lg bg-success-soft p-3 text-base font-medium text-success">
            Your password was changed. Other devices have been signed out.
          </p>
        ) : null}
        {problem ? (
          <p role="alert" className="mb-4 rounded-lg bg-destructive-soft p-3 text-base font-medium text-destructive">
            {problem}
          </p>
        ) : null}
        <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="current">Current password</Label>
            <PasswordInput
              id="current"
              fieldName="current password"
              autoComplete="current-password"
              aria-invalid={errors.currentPassword ? true : undefined}
              aria-describedby={errors.currentPassword ? 'current-error' : undefined}
              {...register('currentPassword')}
            />
            <FieldError id="current-error" message={errors.currentPassword?.message} />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="new">New password</Label>
            <PasswordInput
              id="new"
              fieldName="new password"
              autoComplete="new-password"
              aria-invalid={errors.newPassword ? true : undefined}
              aria-describedby={errors.newPassword ? 'new-hint new-error' : 'new-hint'}
              {...register('newPassword')}
            />
            <p id="new-hint" className="text-base text-muted-foreground">
              Use at least {MIN_PASSWORD_LENGTH} characters. Avoid common passwords and your phone number.
            </p>
            <FieldError id="new-error" message={errors.newPassword?.message} />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="confirm">Type the new password again</Label>
            <PasswordInput
              id="confirm"
              fieldName="new password again"
              autoComplete="new-password"
              aria-invalid={errors.confirmPassword ? true : undefined}
              aria-describedby={errors.confirmPassword ? 'confirm-error' : undefined}
              {...register('confirmPassword')}
            />
            <FieldError id="confirm-error" message={errors.confirmPassword?.message} />
          </div>
          <Button type="submit" size="lg" disabled={isSubmitting} className="mt-2">
            {isSubmitting ? 'Saving…' : 'Change password'}
          </Button>
          <Button asChild variant="ghost" size="lg">
            <Link to="/account">Back to account</Link>
          </Button>
        </form>
      </div>
    </>
  )
}
