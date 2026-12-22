import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { ApiError } from '@/api/client'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useSignedInUser } from '@/features/auth/sessionContext'
import { useOneAtATime } from '@/lib/useOneAtATime'
import { usePageTitle } from '@/lib/usePageTitle'

import { getSettings, updateSettings, type ReminderSettings, type ReminderSettingsUpdate } from './api'
import { buildSettingsPatch, inputFromSettings, MAX_TEXT, settingsProblems, type Field, type SettingsInput } from './settingsForm'

type Kind = { key: 'confirmation' | 'warranty' | 'followup' | 'payment'; title: string; when: string; text: Field; days?: Field; daysLabel?: string; daysHelp?: string; serverText: keyof ReminderSettingsUpdate; preview: keyof ReminderSettings }
const KINDS: Kind[] = [
  { key: 'confirmation', title: 'Visit confirmation', when: 'Made when a visit is scheduled, and shown the day before it.', text: 'confirmationText', serverText: 'confirmation_text', preview: 'confirmation_preview' },
  { key: 'warranty', title: 'Warranty ending', when: 'Made when a visit is finished, and shown before the warranty ends.', text: 'warrantyText', days: 'warrantyLeadDays', daysLabel: 'Days before the warranty ends', daysHelp: 'From 1 to 365.', serverText: 'warranty_text', preview: 'warranty_preview' },
  { key: 'followup', title: 'Check-in after the visit', when: 'Asks the customer if everything is fine. Off until you give a number of days.', text: 'followupText', days: 'followupDays', daysLabel: 'Days after the visit', daysHelp: '0 means off.', serverText: 'followup_text', preview: 'followup_preview' },
  { key: 'payment', title: 'Payment reminder', when: 'A gentle reminder about a bill that is still unpaid. Off until you give a number of days.', text: 'paymentText', days: 'paymentDays', daysLabel: 'Days after the bill is made', daysHelp: '0 means off.', serverText: 'payment_text', preview: 'payment_preview' },
]

function sentence(error: unknown): string | null {
  if (!(error instanceof ApiError)) return 'Something went wrong. Please try again.'
  return error.status === 401 ? null : error.message
}
const SERVER_FIELDS: Record<string, Field> = {
  confirmation_text: 'confirmationText', warranty_text: 'warrantyText', followup_text: 'followupText', payment_text: 'paymentText',
  warranty_lead_days: 'warrantyLeadDays', followup_days: 'followupDays', payment_days: 'paymentDays', country_code: 'countryCode',
}

/** The form itself, mounted once the settings are loaded (and again after each save, so it starts from what the server now says). */
function SettingsForm({ settings, canEdit, saved, setSaved }: { settings: ReminderSettings; canEdit: boolean; saved: boolean; setSaved: (saved: boolean) => void }) {
  const queryClient = useQueryClient()
  const lock = useOneAtATime()
  const [input, setInput] = useState<SettingsInput>(() => inputFromSettings(settings))
  const [tried, setTried] = useState(false)
  const [asking, setAsking] = useState<Kind['key'] | null>(null)
  const [serverFields, setServerFields] = useState<Partial<Record<Field, string>>>({})
  const [general, setGeneral] = useState<string | null>(null)
  const set = (field: Field, value: string) => { setSaved(false); setInput((was) => ({ ...was, [field]: value })) }

  const problems = settingsProblems(input, settings.placeholders)
  const patch = buildSettingsPatch(settings, input)
  const changed = Object.keys(patch).length > 0

  const save = useMutation({
    mutationFn: (body: ReminderSettingsUpdate) => updateSettings(body),
    onSuccess: (updated) => {
      queryClient.setQueryData(['reminder-settings'], updated)
      void queryClient.invalidateQueries({ queryKey: ['reminders'] }) // the messages on the list now read with the new wording
      setSaved(true)
      setAsking(null)
    },
    onError: (error) => {
      if (error instanceof ApiError && Object.keys(error.fieldErrors).length > 0) {
        const mapped: Partial<Record<Field, string>> = {}
        for (const [name, message] of Object.entries(error.fieldErrors)) if (SERVER_FIELDS[name]) mapped[SERVER_FIELDS[name]] = message
        if (Object.keys(mapped).length > 0) return setServerFields(mapped)
      }
      setGeneral(sentence(error))
    },
    onSettled: lock.finish,
  })

  function submit(event: React.FormEvent) {
    event.preventDefault()
    setTried(true)
    setServerFields({})
    setGeneral(null)
    if (!changed || Object.keys(problems).length > 0 || !lock.start()) return
    save.mutate(patch)
  }
  // Problems show after the first Save, except a message that is too long, which is said as it is typed.
  const shown = (field: Field) => (tried || input[field].length > MAX_TEXT ? problems[field] : undefined) ?? serverFields[field]

  return (
    <form onSubmit={submit} noValidate className="flex max-w-2xl flex-col gap-6">
      {!canEdit ? <p className="rounded-lg bg-muted p-3 text-base font-medium">Only the owner can change the wording and timing. You can read them here.</p> : null}
      {saved ? (
        <p role="status" className="rounded-lg bg-success-soft p-3 text-base font-medium text-success">
          Saved. The new wording applies to messages shown from now on; the number of days applies to reminders made from now on.
        </p>
      ) : null}
      {general ? (
        <p role="alert" className="rounded-lg bg-destructive-soft p-3 text-base font-medium text-destructive">
          {general}
        </p>
      ) : null}

      <section aria-labelledby="blanks" className="rounded-xl border p-4">
        <h2 id="blanks" className="mb-2 text-lg font-semibold">
          Blanks you can use
        </h2>
        <p className="mb-2 text-base">Write a message in any language (English, Gujarati, Hindi). Put a blank where each customer&apos;s own detail should go; it is filled in for each message:</p>
        <p className="text-base break-words">{settings.placeholders.join('  ')}</p>
      </section>

      {KINDS.map((kind) => {
        const id = `text-${kind.key}`
        const problem = shown(kind.text)
        const daysProblem = kind.days ? shown(kind.days) : undefined
        return (
          <section key={kind.key} aria-labelledby={`title-${kind.key}`} className="flex min-w-0 flex-col gap-3 rounded-xl border p-4">
            <h2 id={`title-${kind.key}`} className="text-lg font-semibold">
              {kind.title}
            </h2>
            <p className="text-base text-muted-foreground">{kind.when}</p>
            {kind.days ? (
              <div className="flex max-w-xs flex-col gap-2">
                <Label htmlFor={`days-${kind.key}`}>{kind.daysLabel}</Label>
                <Input id={`days-${kind.key}`} inputMode="numeric" autoComplete="off" value={input[kind.days]} readOnly={!canEdit} onChange={(event) => set(kind.days as Field, event.target.value)} aria-invalid={daysProblem ? true : undefined} aria-describedby={`days-${kind.key}-help`} />
                <p id={`days-${kind.key}-help`} className={`text-base ${daysProblem ? 'text-destructive' : 'text-muted-foreground'}`}>
                  {daysProblem ?? kind.daysHelp}
                </p>
              </div>
            ) : null}
            <div className="flex min-w-0 flex-col gap-2">
              <Label htmlFor={id}>Message for {kind.title.toLowerCase()}</Label>
              <Textarea id={id} rows={5} className="max-w-full min-w-0" value={input[kind.text]} readOnly={!canEdit} onChange={(event) => set(kind.text, event.target.value)} aria-invalid={problem ? true : undefined} aria-describedby={problem ? `${id}-error` : `${id}-count`} />
              {problem ? (
                <p id={`${id}-error`} className="text-base text-destructive">
                  {problem}
                </p>
              ) : (
                <p id={`${id}-count`} className="text-base text-muted-foreground">
                  {input[kind.text].length} of {MAX_TEXT} characters
                </p>
              )}
            </div>
            <div className="rounded-lg bg-muted p-3">
              <h3 className="mb-1 text-base font-semibold">How it reads now (your saved message, with an example customer)</h3>
              <p className="text-base break-words whitespace-pre-wrap">{String(settings[kind.preview])}</p>
            </div>
            {canEdit ? (
              asking === kind.key ? (
                <div role="group" aria-label={`Confirm the built-in wording for ${kind.title}`} className="flex flex-col gap-3 rounded-lg border border-destructive/40 bg-background p-4">
                  <p className="text-base font-medium text-destructive">Replace your wording for {kind.title.toLowerCase()} with the built-in wording?</p>
                  <div className="flex flex-wrap gap-3">
                    <Button type="button" variant="destructive" size="lg" disabled={save.isPending} onClick={() => lock.start() && save.mutate({ [kind.serverText]: null } as ReminderSettingsUpdate)}>
                      {save.isPending ? 'Saving…' : 'Yes, use the built-in wording'}
                    </Button>
                    <Button type="button" variant="outline" size="lg" disabled={save.isPending} onClick={() => setAsking(null)}>
                      Keep mine
                    </Button>
                  </div>
                </div>
              ) : (
                <Button type="button" variant="ghost" className="h-auto min-h-11 max-w-full self-start py-2 whitespace-normal" aria-label={`Use the built-in wording for ${kind.title.toLowerCase()}`} onClick={() => { setGeneral(null); save.reset(); setAsking(kind.key) }}>
                  Use the built-in wording
                </Button>
              )
            ) : null}
          </section>
        )
      })}

      <section aria-labelledby="country" className="flex flex-col gap-3 rounded-xl border p-4">
        <h2 id="country" className="text-lg font-semibold">
          Country code
        </h2>
        <div className="flex max-w-xs flex-col gap-2">
          <Label htmlFor="country-code">Added to 10-digit phone numbers</Label>
          <Input id="country-code" inputMode="numeric" autoComplete="off" value={input.countryCode} readOnly={!canEdit} onChange={(event) => set('countryCode', event.target.value)} aria-invalid={shown('countryCode') ? true : undefined} aria-describedby="country-help" />
          <p id="country-help" className={`text-base ${shown('countryCode') ? 'text-destructive' : 'text-muted-foreground'}`}>
            {shown('countryCode') ?? 'India is 91.'}
          </p>
        </div>
      </section>

      {canEdit ? (
        <Button type="submit" size="lg" className="w-full sm:w-auto sm:self-start" disabled={!changed || save.isPending}>
          {save.isPending ? 'Saving…' : 'Save changes'}
        </Button>
      ) : null}
    </form>
  )
}

/** The wording and timing of the WhatsApp messages. Owner and staff can read it; only the owner can change it. */
export function SettingsPage() {
  usePageTitle('Reminder wording')
  const user = useSignedInUser()
  const query = useQuery({ queryKey: ['reminder-settings'], queryFn: ({ signal }) => getSettings(signal), staleTime: 30_000 })
  const [saved, setSaved] = useState(false) // kept here: the form starts again from the server's answer after each save, and would lose it
  return (
    <>
      <Link to="/more/reminders" className="mb-4 inline-flex min-h-11 items-center gap-2 text-base font-medium text-primary underline-offset-4 hover:underline">
        <ArrowLeft aria-hidden className="size-4" />
        WhatsApp reminders
      </Link>
      <PageHeader title="Reminder wording and timing" description="What the messages say, and when they are made." />
      {query.isError && !query.data ? (
        <div role="alert" className="flex flex-col items-start gap-3 rounded-xl border border-destructive/30 bg-destructive-soft p-4">
          <p className="text-base font-medium text-destructive">{query.error.message}</p>
          <Button onClick={() => void query.refetch()}>Try again</Button>
        </div>
      ) : !query.data ? (
        <p role="status" className="text-base text-muted-foreground">
          Loading…
        </p>
      ) : (
        <SettingsForm key={JSON.stringify(query.data)} settings={query.data} canEdit={user.role === 'owner'} saved={saved} setSaved={setSaved} />
      )}
    </>
  )
}
