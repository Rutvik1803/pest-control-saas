import { zodResolver } from '@hookform/resolvers/zod'
import { Eye, EyeOff, ShieldCheck } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useNavigate } from 'react-router'

import { ApiError } from '@/api/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { usePageTitle } from '@/lib/usePageTitle'

import { login } from './api'
import { loginSchema, type LoginValues } from './loginSchema'

/** What to say for each way sign-in can fail. Wrong phone, wrong password, locked and disabled all look the same on purpose. */
function messageFor(error: unknown): string {
  if (!(error instanceof ApiError)) return 'Something went wrong. Please try again.'
  // 403 on sign-in means the page was opened from an address the server does not trust.
  if (error.status === 403) return 'Sign-in is not available from this address. Open the app from its usual web address.'
  return error.message
}

export function LoginPage() {
  usePageTitle('Sign in')
  const navigate = useNavigate()
  const [problem, setProblem] = useState<string | null>(null)
  const [showPassword, setShowPassword] = useState(false)
  const [waitSeconds, setWaitSeconds] = useState(0)

  const {
    register,
    handleSubmit,
    resetField,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({ resolver: zodResolver(loginSchema), defaultValues: { phone: '', password: '' } })

  // After "too many attempts", count down and unlock the button again.
  useEffect(() => {
    if (waitSeconds <= 0) return
    const timer = setTimeout(() => setWaitSeconds((s) => s - 1), 1000)
    return () => clearTimeout(timer)
  }, [waitSeconds])

  async function onSubmit(values: LoginValues) {
    setProblem(null)
    try {
      await login(values)
      navigate('/', { replace: true }) // role-based landing page arrives in step 6
    } catch (error) {
      setProblem(messageFor(error))
      if (error instanceof ApiError && error.status === 429) setWaitSeconds(error.retryAfterSeconds ?? 30)
      resetField('password') // never leave a rejected password on screen
      setFocus('password')
    }
  }

  const blocked = isSubmitting || waitSeconds > 0

  return (
    <main className="flex min-h-dvh items-center justify-center bg-secondary/40 p-4">
      <div className="w-full max-w-sm rounded-2xl border bg-background p-6 shadow-sm sm:p-8">
        <div className="mb-6 flex flex-col items-center gap-2 text-center">
          <ShieldCheck aria-hidden className="size-10 text-primary" />
          <h1 className="text-2xl font-semibold tracking-tight">Sign in</h1>
          <p className="text-base text-muted-foreground">Use the phone number and password your business gave you.</p>
        </div>

        {problem ? (
          <p role="alert" className="mb-4 rounded-lg bg-destructive-soft p-3 text-base font-medium text-destructive">
            {problem}
          </p>
        ) : null}

        <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="phone">Phone number</Label>
            <Input
              id="phone"
              type="tel"
              inputMode="tel"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              aria-invalid={errors.phone ? true : undefined}
              aria-describedby={errors.phone ? 'phone-error' : undefined}
              {...register('phone')}
            />
            {errors.phone ? (
              <p id="phone-error" className="text-base text-destructive">
                {errors.phone.message}
              </p>
            ) : null}
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="password">Password</Label>
            <div className="relative">
              <Input
                id="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                className="pr-12"
                aria-invalid={errors.password ? true : undefined}
                aria-describedby={errors.password ? 'password-error' : undefined}
                {...register('password')}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="absolute top-0 right-0"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                aria-pressed={showPassword}
                onClick={() => setShowPassword((v) => !v)}
              >
                {showPassword ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
              </Button>
            </div>
            {errors.password ? (
              <p id="password-error" className="text-base text-destructive">
                {errors.password.message}
              </p>
            ) : null}
          </div>

          <Button type="submit" size="lg" disabled={blocked} className="mt-2">
            {isSubmitting ? 'Signing in…' : waitSeconds > 0 ? `Try again in ${waitSeconds}s` : 'Sign in'}
          </Button>
        </form>

        <p className="mt-6 text-center text-base text-muted-foreground">
          Forgot your password, or locked out after several wrong tries? Ask the business owner to reset it. Locked accounts open again after 15 minutes.
        </p>
      </div>
    </main>
  )
}
