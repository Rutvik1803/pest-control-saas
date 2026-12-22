import { act, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { fetchMe, type Role } from '@/features/auth/api'
import { RequireAuth, RequireRole } from '@/features/auth/guards'
import { renderApp } from '@/test/renderApp'

import { getSettings, updateSettings, type ReminderSettings } from './api'
import { SettingsPage } from './SettingsPage'

vi.mock('./api', async (original) => ({ ...(await original<typeof import('./api')>()), getSettings: vi.fn(), updateSettings: vi.fn() }))
vi.mock('@/features/auth/api', () => ({ fetchMe: vi.fn(), login: vi.fn(), logout: vi.fn(), changePassword: vi.fn() }))
const mockGet = vi.mocked(getSettings)
const mockUpdate = vi.mocked(updateSettings)

const SETTINGS: ReminderSettings = {
  confirmation_text: 'Hello {customer_name}, we visit on {date}.', warranty_text: 'Hello {customer_name}, warranty for {service} ends {expires_on}.', warranty_lead_days: 30,
  followup_text: 'Is everything fine, {customer_name}?', followup_days: 0, payment_text: 'Invoice {invoice_number} for {amount} is unpaid.', payment_days: 0, country_code: '91',
  placeholders: ['{customer_name}', '{business_name}', '{date}', '{service}', '{expires_on}', '{amount}', '{invoice_number}'],
  confirmation_preview: 'Hello Ramesh Shah, we visit on 22 Dec 2026.', warranty_preview: 'Hello Ramesh Shah, warranty for Cockroach treatment ends 21 Jan 2027.',
  followup_preview: 'Is everything fine, Ramesh Shah?', payment_preview: 'Invoice INV-00012 for ₹3,000.00 is unpaid.',
}

function show(role: Role = 'owner', entry = '/more/reminders/settings') {
  vi.mocked(fetchMe).mockResolvedValue({ id: 1, name: 'Asha', role, business_id: 3 })
  return renderApp(
    <Routes>
      <Route element={<RequireAuth />}>
        <Route element={<RequireRole allow={['owner', 'staff']} />}>
          <Route path="/more/reminders/settings" element={<SettingsPage />} />
          <Route path="/more/reminders" element={<h1>Reminders page</h1>} />
        </Route>
        <Route path="/today" element={<h1>Today</h1>} />
      </Route>
    </Routes>,
    entry,
  )
}
const box = (label: string) => screen.getByLabelText(label) as HTMLInputElement | HTMLTextAreaElement
const LABELS = ['Message for visit confirmation', 'Message for warranty ending', 'Message for check-in after the visit', 'Message for payment reminder']
const message = (index: number) => screen.getByLabelText(LABELS[index] as string) as HTMLTextAreaElement
const ready = () => screen.findByLabelText(LABELS[0] as string) // the form shows once the settings have loaded
const save = () => screen.getByRole('button', { name: /Save changes|Saving/ })

beforeEach(() => {
  mockGet.mockReset()
  mockUpdate.mockReset()
  mockGet.mockResolvedValue(SETTINGS)
})

describe('reminder wording and timing', () => {
  it('shows every message, its timing, the blanks that can be used, a preview of each, and the country code', async () => {
    show()
    expect(await screen.findByRole('heading', { level: 1, name: 'Reminder wording and timing' })).toBeInTheDocument()
    await ready()
    expect(message(0)).toHaveValue(SETTINGS.confirmation_text)
    expect(message(1)).toHaveValue(SETTINGS.warranty_text)
    expect(message(2)).toHaveValue(SETTINGS.followup_text)
    expect(message(3)).toHaveValue(SETTINGS.payment_text)
    expect(box('Days before the warranty ends')).toHaveValue('30')
    expect(box('Days after the visit')).toHaveValue('0')
    expect(box('Days after the bill is made')).toHaveValue('0')
    expect(box('Added to 10-digit phone numbers')).toHaveValue('91')
    expect(screen.getByText(/\{customer_name\}\s+\{business_name\}\s+\{date\}\s+\{service\}\s+\{expires_on\}\s+\{amount\}\s+\{invoice_number\}/)).toBeInTheDocument()
    expect(screen.getByText('Hello Ramesh Shah, we visit on 22 Dec 2026.')).toBeInTheDocument()
    expect(screen.getByText('Invoice INV-00012 for ₹3,000.00 is unpaid.')).toBeInTheDocument()
    expect(screen.getAllByText('0 means off.')).toHaveLength(2)
    expect(save()).toBeDisabled() // nothing changed yet
    expect(screen.getByRole('link', { name: 'WhatsApp reminders' })).toHaveAttribute('href', '/more/reminders')
  })

  it('sends only what changed, then shows it saved and starts from what the server now says', async () => {
    mockUpdate.mockResolvedValue({ ...SETTINGS, confirmation_text: 'Namaste {customer_name}', confirmation_preview: 'Namaste Ramesh Shah', followup_days: 7 })
    const user = userEvent.setup()
    const { queryClient } = show()
    queryClient.setQueryData(['reminders', 'send'], [])
    await ready()
    await user.clear(message(0))
    await user.click(message(0))
    await user.paste('  Namaste {customer_name}  ')
    await user.clear(box('Days after the visit'))
    await user.type(box('Days after the visit'), '7')
    expect(save()).toBeEnabled()
    await user.click(save())
    expect(mockUpdate).toHaveBeenCalledWith({ confirmation_text: 'Namaste {customer_name}', followup_days: 7 })
    expect(await screen.findByText(/Saved\. The new wording applies to messages shown from now on/)).toBeInTheDocument()
    expect(screen.getByText('Namaste Ramesh Shah')).toBeInTheDocument()
    expect(save()).toBeDisabled()
    expect(queryClient.getQueryState(['reminders', 'send'])?.isInvalidated).toBe(true) // the list now reads with the new wording
  })
  it('accepts Gujarati and Hindi wording', async () => {
    mockUpdate.mockResolvedValue(SETTINGS)
    const user = userEvent.setup()
    show()
    await ready()
    await user.clear(message(0))
    await user.click(message(0))
    await user.paste('નમસ્તે {customer_name}, तारीख {date}')
    await user.click(save())
    expect(mockUpdate).toHaveBeenCalledWith({ confirmation_text: 'નમસ્તે {customer_name}, तारीख {date}' })
  })

  it('refuses an unknown blank on the screen, naming it and the blanks that can be used, and sends nothing', async () => {
    const user = userEvent.setup()
    show()
    await ready()
    await user.clear(message(1))
    await user.click(message(1))
    await user.paste('Hello {name}')
    await user.click(save())
    expect(await screen.findByText(/Unknown blank: \{name\}\. You can use: \{customer_name\}/)).toBeInTheDocument()
    expect(message(1)).toHaveAttribute('aria-invalid', 'true')
    expect(mockUpdate).not.toHaveBeenCalled()
  })
  it('refuses a blank message, a message that is too long and impossible numbers, each next to its own field', async () => {
    const user = userEvent.setup()
    show()
    await ready()
    await user.clear(message(0))
    await user.clear(box('Days before the warranty ends'))
    await user.type(box('Days before the warranty ends'), '0')
    await user.clear(box('Days after the visit'))
    await user.type(box('Days after the visit'), '400')
    await user.clear(box('Added to 10-digit phone numbers'))
    await user.click(save())
    expect(await screen.findByText('Write the message, or use the built-in wording.')).toBeInTheDocument()
    expect(screen.getByText('Use a whole number of days from 1 to 365.')).toBeInTheDocument()
    expect(screen.getByText('Use a whole number of days from 0 to 365 (0 is off).')).toBeInTheDocument()
    expect(screen.getByText('Use 1 to 3 digits, for example 91 for India.')).toBeInTheDocument()
    expect(mockUpdate).not.toHaveBeenCalled()
  })
  it('counts the characters and refuses more than 600', async () => {
    const user = userEvent.setup()
    show()
    await ready()
    await user.clear(message(3))
    await user.click(message(3))
    await user.paste('x'.repeat(601))
    expect(screen.getByText('Use at most 600 characters.')).toBeInTheDocument() // shown at once for length
  })
  it('puts the server\'s complaint about one field next to that field', async () => {
    mockUpdate.mockRejectedValue(new ApiError(422, 'Please check the highlighted fields.', { confirmation_text: 'Value error, Unknown blank(s): {x}. Allowed: {customer_name}.' }))
    const user = userEvent.setup()
    show()
    await ready()
    await user.type(message(0), ' ok')
    await user.click(save())
    expect(await screen.findByText(/Unknown blank\(s\): \{x\}/)).toBeInTheDocument()
    expect(message(0)).toHaveAttribute('aria-invalid', 'true')
  })
  it('says a plain sentence for any other failure, and nothing for an ended session', async () => {
    mockUpdate.mockRejectedValueOnce(new Error('boom: secret')).mockRejectedValue(new ApiError(401, 'Please sign in.'))
    const user = userEvent.setup()
    show()
    await ready()
    await user.type(message(0), ' ok')
    await user.click(save())
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong. Please try again.')
    expect(document.body.textContent).not.toMatch(/secret/)
    await user.click(save())
    await vi.waitFor(() => expect(mockUpdate).toHaveBeenCalledTimes(2))
    expect(screen.queryByRole('alert')).toBeNull()
  })
  it('sends one request even for two presses so quick the screen has not changed between them', async () => {
    mockUpdate.mockImplementation(() => new Promise(() => {}))
    const user = userEvent.setup()
    show()
    await ready()
    await user.type(message(0), ' ok')
    const button = save()
    await act(async () => {
      button.click()
      button.click()
    })
    expect(mockUpdate).toHaveBeenCalledTimes(1)
  })

  it('goes back to the built-in wording only after a clear question, and sends null for that one message', async () => {
    mockUpdate.mockResolvedValue({ ...SETTINGS, payment_text: 'Built-in {customer_name} {invoice_number} {amount}', payment_preview: 'Built-in Ramesh Shah INV-00012 ₹3,000.00' })
    const user = userEvent.setup()
    show()
    await user.click(await screen.findByRole('button', { name: 'Use the built-in wording for payment reminder' }))
    expect(screen.getByRole('group', { name: 'Confirm the built-in wording for Payment reminder' })).toHaveTextContent('Replace your wording for payment reminder with the built-in wording?')
    expect(mockUpdate).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Keep mine' }))
    expect(screen.queryByRole('group', { name: /Confirm the built-in wording/ })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Use the built-in wording for payment reminder' }))
    await user.click(screen.getByRole('button', { name: 'Yes, use the built-in wording' }))
    expect(mockUpdate).toHaveBeenCalledWith({ payment_text: null })
    expect(await screen.findByText('Built-in Ramesh Shah INV-00012 ₹3,000.00')).toBeInTheDocument()
    expect(message(3)).toHaveValue('Built-in {customer_name} {invoice_number} {amount}')
  })

  it('shows hostile wording as plain text in the box and in the preview', async () => {
    mockGet.mockResolvedValue({ ...SETTINGS, confirmation_text: '<img src=x onerror="window.__pwned=1">', confirmation_preview: '<script>window.__pwned=2</script>' })
    show()
    await ready()
    expect(await screen.findByText('<script>window.__pwned=2</script>')).toBeInTheDocument()
    expect(message(0)).toHaveValue('<img src=x onerror="window.__pwned=1">')
    expect(document.querySelector('script, img[src="x"]')).toBeNull()
  })

  it('lets staff read it but not change it: read-only boxes, no Save, no reset buttons, and it says why', async () => {
    show('staff')
    await ready()
    expect(await screen.findByText('Only the owner can change the wording and timing. You can read them here.')).toBeInTheDocument()
    expect(message(0)).toHaveAttribute('readonly')
    expect(box('Days before the warranty ends')).toHaveAttribute('readonly')
    expect(screen.queryByRole('button', { name: /Save changes/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /built-in wording/ })).toBeNull()
  })
  it('is for the office only: a technician is steered to their own page and nothing is asked for', async () => {
    show('technician')
    expect(await screen.findByRole('heading', { name: 'Today' })).toBeInTheDocument()
    expect(mockGet).not.toHaveBeenCalled()
  })
  it('says plainly when it cannot load, and can try again', async () => {
    mockGet.mockRejectedValueOnce(new ApiError(0, "We can't reach the server. Check your internet connection and try again.")).mockResolvedValue(SETTINGS)
    const user = userEvent.setup()
    show()
    expect(await screen.findByRole('alert')).toHaveTextContent(/can't reach the server/i)
    await user.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Try again' }))
    await ready()
    expect(message(0)).toHaveValue(SETTINGS.confirmation_text)
  })
})
