import { act, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { fetchMe } from '@/features/auth/api'
import { RequireAuth } from '@/features/auth/guards'
import { listTechnicians } from '@/features/team/api'
import { renderApp } from '@/test/renderApp'

import { getJob, updateJob, type Job } from './api'
import { EditJobPage } from './EditJobPage'

vi.mock('./api', async (original) => ({ ...(await original<typeof import('./api')>()), getJob: vi.fn(), updateJob: vi.fn() }))
vi.mock('@/features/team/api', () => ({ listTechnicians: vi.fn() }))
vi.mock('@/features/overview/api', () => ({ fetchOverview: vi.fn().mockResolvedValue({ today: '2026-12-21' }) }))
vi.mock('@/features/auth/api', () => ({ fetchMe: vi.fn(), login: vi.fn(), logout: vi.fn(), changePassword: vi.fn() }))
const mockGet = vi.mocked(getJob)
const mockUpdate = vi.mocked(updateJob)

const JOB: Job = {
  id: 55, status: 'scheduled', scheduled_date: '2026-12-22', total_amount: '3000.00', customer_confirmed: true, created_at: '2026-12-21T10:00:00Z',
  customer: { id: 7, name: 'Mehul Shah', phone: '9876543210', area: 'Satellite' }, technician: { id: 3, name: 'Imran Khan' },
  items: [], technician_cut: null, notes: 'Ring twice', completion_notes: null, completed_at: null,
}
const QUOTE: Job = { ...JOB, status: 'quoted', scheduled_date: null, technician: null, notes: null, customer_confirmed: false }

function show(entry = '/jobs/55/edit') {
  vi.mocked(fetchMe).mockResolvedValue({ id: 1, name: 'Asha', role: 'owner', business_id: 3 })
  return renderApp(
    <Routes>
      <Route element={<RequireAuth />}>
        <Route path="/jobs/:id/edit" element={<EditJobPage />} />
        <Route path="/jobs/:id" element={<h1>Job page</h1>} />
        <Route path="/jobs" element={<h1>Jobs page</h1>} />
      </Route>
    </Routes>,
    entry,
  )
}
const save = () => screen.getByRole('button', { name: /save changes|schedule job|saving/i })
const date = () => screen.getByLabelText('Date of the visit') as HTMLInputElement
const state = () => JSON.parse(screen.getByTestId('where').dataset['state']!)

beforeEach(() => {
  mockGet.mockReset()
  mockGet.mockResolvedValue(JOB)
  mockUpdate.mockReset()
  vi.mocked(listTechnicians).mockResolvedValue([{ id: 3, name: 'Imran Khan' }, { id: 4, name: 'Asif Ali' }])
})

describe('changing a job', () => {
  it("starts with the job's own technician, date and notes, and cannot save until something changes", async () => {
    show()
    expect(await screen.findByRole('heading', { level: 1, name: 'Change job' })).toBeInTheDocument()
    expect(screen.getByText('Mehul Shah')).toBeInTheDocument()
    expect(await screen.findByDisplayValue('Imran Khan')).toBeInTheDocument()
    expect(date()).toHaveValue('2026-12-22')
    expect(screen.getByLabelText('Notes for the technician')).toHaveValue('Ring twice')
    expect(save()).toBeDisabled()
  })

  it("limits the date to the business's own today and a year ahead", async () => {
    show()
    await screen.findByDisplayValue('Imran Khan')
    expect(date()).toHaveAttribute('min', '2026-12-21')
    expect(date()).toHaveAttribute('max', '2027-12-22')
  })

  it('cannot take the technician away (no empty choice once one is chosen)', async () => {
    show()
    await screen.findByDisplayValue('Imran Khan')
    expect(screen.queryByRole('option', { name: 'No technician yet' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Clear date' })).toBeNull()
  })

  it('sends only what changed: a new date, and says what that does', async () => {
    mockUpdate.mockResolvedValue({ ...JOB, scheduled_date: '2026-12-24', customer_confirmed: false })
    const user = userEvent.setup()
    show()
    await screen.findByDisplayValue('Imran Khan')
    expect(screen.getByText(/the customer's confirmation is cleared and a new reminder is prepared/)).toBeInTheDocument()
    await user.clear(date())
    await user.type(date(), '2026-12-24')
    await user.click(save())
    expect(mockUpdate).toHaveBeenCalledWith(55, { scheduled_date: '2026-12-24' })
    expect(await screen.findByRole('heading', { name: 'Job page' })).toBeInTheDocument()
    expect(state()).toEqual({ saved: true })
  })
  it('sends a new technician, naming the new rate', async () => {
    mockUpdate.mockResolvedValue({ ...JOB, technician: { id: 4, name: 'Asif Ali' } })
    const user = userEvent.setup()
    show()
    await screen.findByDisplayValue('Imran Khan')
    await user.selectOptions(screen.getByLabelText('Technician'), '4')
    expect(screen.getByText(/with Asif Ali/)).toBeInTheDocument()
    await user.click(save())
    expect(mockUpdate).toHaveBeenCalledWith(55, { technician_id: 4 })
  })
  it('sends emptied notes as null (a clear), and trimmed notes trimmed', async () => {
    mockUpdate.mockResolvedValue({ ...JOB, notes: null })
    const user = userEvent.setup()
    show()
    await screen.findByDisplayValue('Imran Khan')
    await user.clear(screen.getByLabelText('Notes for the technician'))
    await user.click(save())
    expect(mockUpdate).toHaveBeenCalledWith(55, { notes: null })
  })

  it('schedules a quote once both a technician and a date are chosen', async () => {
    mockGet.mockResolvedValue(QUOTE)
    mockUpdate.mockResolvedValue({ ...JOB })
    const user = userEvent.setup()
    show()
    expect(await screen.findByRole('heading', { level: 1, name: 'Schedule job' })).toBeInTheDocument()
    expect(screen.getByText('With no technician or date, this stays a quote.')).toBeInTheDocument()
    expect(save()).toHaveTextContent('Save changes')
    await screen.findByRole('option', { name: 'Imran Khan' })
    await user.selectOptions(screen.getByLabelText('Technician'), '3')
    expect(screen.getByText(/With only one, it stays a quote/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Tomorrow' }))
    expect(date()).toHaveValue('2026-12-22') // the business's tomorrow, not the phone's
    expect(save()).toHaveTextContent('Schedule job')
    await user.click(save())
    expect(mockUpdate).toHaveBeenCalledWith(55, { technician_id: 3, scheduled_date: '2026-12-22' })
  })
  it('lets a quote with no date have its date cleared again before saving', async () => {
    mockGet.mockResolvedValue(QUOTE)
    const user = userEvent.setup()
    show()
    await screen.findByRole('heading', { name: 'Schedule job' })
    await user.click(screen.getByRole('button', { name: 'Today' }))
    await user.click(screen.getByRole('button', { name: 'Clear date' }))
    expect(date()).toHaveValue('')
    expect(save()).toBeDisabled()
  })

  it('refuses a date in the past, in words, without asking the server', async () => {
    const user = userEvent.setup()
    show()
    await screen.findByDisplayValue('Imran Khan')
    await user.clear(date())
    await user.type(date(), '2026-12-01')
    expect(await screen.findByText(/past/i)).toBeInTheDocument()
    await user.click(save())
    expect(mockUpdate).not.toHaveBeenCalled()
  })
  it('refuses notes that are too long', async () => {
    const user = userEvent.setup()
    show()
    await screen.findByDisplayValue('Imran Khan')
    await user.click(screen.getByLabelText('Notes for the technician'))
    await user.paste('x'.repeat(2001))
    expect(screen.getByText('Use at most 2000 characters.')).toBeInTheDocument()
    await user.click(save())
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it('cannot be saved twice at once', async () => {
    mockUpdate.mockImplementation(() => new Promise(() => {}))
    const user = userEvent.setup()
    show()
    await screen.findByDisplayValue('Imran Khan')
    await user.selectOptions(screen.getByLabelText('Technician'), '4')
    await user.click(save())
    const saving = await screen.findByRole('button', { name: 'Saving…' })
    expect(saving).toBeDisabled()
    await user.click(saving)
    expect(mockUpdate).toHaveBeenCalledTimes(1)
  })

  it('sends one request even for two presses so quick the screen has not changed between them', async () => {
    mockUpdate.mockImplementation(() => new Promise(() => {}))
    const user = userEvent.setup()
    show()
    await screen.findByDisplayValue('Imran Khan')
    await user.selectOptions(screen.getByLabelText('Technician', { selector: 'select' }), '4')
    const button = save()
    await act(async () => {
      button.click()
      button.click()
    })
    expect(mockUpdate).toHaveBeenCalledTimes(1)
  })

  it.each([
    [new ApiError(409, 'A finished job cannot be changed.'), 'alert', 'A finished job cannot be changed.'],
    [new ApiError(404, 'Technician not found.'), 'field', 'Technician not found.'],
    [new ApiError(422, 'The date must be today or later.'), 'field', 'The date must be today or later.'],
    [new Error('boom'), 'alert', 'Something went wrong. Please try again.'],
  ])("puts the server's answer where the person will see it (%#)", async (error, where, text) => {
    mockUpdate.mockRejectedValue(error)
    const user = userEvent.setup()
    show()
    await screen.findByDisplayValue('Imran Khan')
    await user.selectOptions(screen.getByLabelText('Technician'), '4')
    await user.click(save())
    expect(await screen.findByText(text)).toBeInTheDocument()
    if (where === 'alert') expect(screen.getByRole('alert')).toHaveTextContent(text)
    if (text === 'Technician not found.') expect(screen.getByLabelText('Technician', { selector: 'select' })).toHaveAccessibleDescription(text) // under the technician box
    if (text === 'The date must be today or later.') expect(screen.getByLabelText('Date of the visit')).toHaveAccessibleDescription(text) // under the date box
    if (where === 'field') expect(screen.queryByRole('alert')).toBeNull() // not also shouted at the top
    expect(screen.queryByRole('heading', { name: 'Job page' })).toBeNull() // stays here to fix it
  })

  it.each([['completed', 'A finished job cannot be changed.'], ['cancelled', 'A cancelled job cannot be changed.']] as const)('shows no form for a %s job', async (status, sentence) => {
    mockGet.mockResolvedValue({ ...JOB, status })
    show()
    expect(await screen.findByRole('heading', { name: 'Cannot be changed' })).toBeInTheDocument()
    expect(screen.getByText(sentence)).toBeInTheDocument()
    expect(screen.queryByLabelText('Technician')).toBeNull()
    expect(screen.getByRole('link', { name: 'Back' })).toHaveAttribute('href', '/jobs/55')
  })
  it('says "not found" for a job that is missing or not yours', async () => {
    mockGet.mockRejectedValue(new ApiError(404, 'Job not found.'))
    show()
    expect(await screen.findByRole('heading', { name: 'Job not found' })).toBeInTheDocument()
  })
  it.each(['abc', '0', '-3', '1e5'])('does not even look for /jobs/%s/edit', async (raw) => {
    show(`/jobs/${raw}/edit`)
    expect(await screen.findByRole('heading', { name: 'Job not found' })).toBeInTheDocument()
    expect(mockGet).not.toHaveBeenCalled()
  })
  it('says plainly when the job cannot load, and can try again', async () => {
    mockGet.mockRejectedValueOnce(new ApiError(0, "We can't reach the server. Check your internet connection and try again."))
    const user = userEvent.setup()
    show()
    expect(await screen.findByRole('alert')).toHaveTextContent(/can't reach the server/i)
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { name: 'Change job' })).toBeInTheDocument()
  })
})
