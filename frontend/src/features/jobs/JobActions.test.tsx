import { act, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { fetchMe } from '@/features/auth/api'
import { RequireAuth } from '@/features/auth/guards'
import { renderApp } from '@/test/renderApp'

import { cancelJob, confirmJob, unconfirmJob, type Job } from './api'
import { JobActions } from './JobActions'

vi.mock('./api', async (original) => ({ ...(await original<typeof import('./api')>()), cancelJob: vi.fn(), confirmJob: vi.fn(), unconfirmJob: vi.fn() }))
vi.mock('@/features/auth/api', () => ({ fetchMe: vi.fn(), login: vi.fn(), logout: vi.fn(), changePassword: vi.fn() }))
const mockCancel = vi.mocked(cancelJob)
const mockConfirm = vi.mocked(confirmJob)
const mockUnconfirm = vi.mocked(unconfirmJob)

const JOB: Job = {
  id: 55, status: 'scheduled', scheduled_date: '2026-12-22', total_amount: '3000.00', customer_confirmed: false, created_at: '2026-12-21T10:00:00Z',
  customer: { id: 7, name: 'Mehul Shah', phone: '9876543210', area: 'Satellite' }, technician: { id: 3, name: 'Imran Khan' },
  items: [], technician_cut: null, notes: null, completion_notes: null, completed_at: null,
}
const onDone = vi.fn()

function show(job: Job = JOB) {
  vi.mocked(fetchMe).mockResolvedValue({ id: 1, name: 'Asha', role: 'owner', business_id: 3 })
  return renderApp(
    <Routes>
      <Route element={<RequireAuth />}>
        <Route path="/" element={<JobActions job={job} onDone={onDone} />} />
      </Route>
    </Routes>,
  )
}
const never = () => new Promise<Job>(() => {})

beforeEach(() => {
  for (const mock of [mockCancel, mockConfirm, mockUnconfirm, onDone]) mock.mockReset()
})

describe('what you can do with a job', () => {
  it('offers to schedule a quote, and has no confirmation button for it', async () => {
    show({ ...JOB, status: 'quoted', scheduled_date: null, technician: null })
    expect(await screen.findByRole('link', { name: 'Schedule this job' })).toHaveAttribute('href', '/jobs/55/edit')
    expect(screen.queryByRole('button', { name: /confirmed/i })).toBeNull()
    expect(screen.getByRole('button', { name: 'Cancel this job' })).toBeInTheDocument()
  })
  it('offers to change a scheduled job, and to record the confirmation, saying it sends nothing', async () => {
    show()
    expect(await screen.findByRole('link', { name: 'Change the technician, date or notes' })).toHaveAttribute('href', '/jobs/55/edit')
    expect(screen.getByText(/This sends nothing to the customer/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'The customer confirmed the visit' })).toBeEnabled()
  })

  it('records the confirmation and tells the person', async () => {
    mockConfirm.mockResolvedValue({ ...JOB, customer_confirmed: true })
    const user = userEvent.setup()
    show()
    await user.click(await screen.findByRole('button', { name: 'The customer confirmed the visit' }))
    expect(mockConfirm).toHaveBeenCalledWith(55)
    await vi.waitFor(() => expect(onDone).toHaveBeenCalledWith('Recorded: the customer confirmed the visit.'))
  })
  it('can take a confirmation back', async () => {
    mockUnconfirm.mockResolvedValue({ ...JOB, customer_confirmed: false })
    const user = userEvent.setup()
    show({ ...JOB, customer_confirmed: true })
    await user.click(await screen.findByRole('button', { name: 'Undo: the customer has not confirmed' }))
    expect(mockUnconfirm).toHaveBeenCalledWith(55)
    expect(mockConfirm).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(onDone).toHaveBeenCalledWith('Recorded: the customer has not confirmed.'))
  })
  it('cannot be pressed twice while saving', async () => {
    mockConfirm.mockImplementation(never)
    const user = userEvent.setup()
    show()
    await user.click(await screen.findByRole('button', { name: 'The customer confirmed the visit' }))
    const saving = await screen.findByRole('button', { name: 'Saving…' })
    expect(saving).toBeDisabled()
    await user.click(saving)
    expect(mockConfirm).toHaveBeenCalledTimes(1)
  })
  it("shows the server's reason, in words, when the confirmation is refused", async () => {
    mockConfirm.mockRejectedValue(new ApiError(409, 'Only a scheduled job can be confirmed.'))
    const user = userEvent.setup()
    show()
    await user.click(await screen.findByRole('button', { name: 'The customer confirmed the visit' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Only a scheduled job can be confirmed.')
    expect(onDone).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'The customer confirmed the visit' })).toBeEnabled() // can try again
  })
  it('shows a plain sentence for a failure that is not from the server', async () => {
    mockConfirm.mockRejectedValue(new Error('boom: secret detail'))
    const user = userEvent.setup()
    show()
    await user.click(await screen.findByRole('button', { name: 'The customer confirmed the visit' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong. Please try again.')
    expect(document.body.textContent).not.toMatch(/secret detail/)
  })
  it('shows nothing of its own when the session ended (the app is taking the person to sign in)', async () => {
    mockConfirm.mockRejectedValue(new ApiError(401, 'Please sign in.'))
    const user = userEvent.setup()
    show()
    await user.click(await screen.findByRole('button', { name: 'The customer confirmed the visit' }))
    await vi.waitFor(() => expect(mockConfirm).toHaveBeenCalled())
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('asks before cancelling, and says what will happen', async () => {
    const user = userEvent.setup()
    show()
    await user.click(await screen.findByRole('button', { name: 'Cancel this job' }))
    expect(screen.getByRole('group', { name: 'Confirm cancelling this job' })).toHaveTextContent('This cannot be undone. Its WhatsApp reminders will be skipped.')
    expect(mockCancel).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Keep the job' }))
    expect(screen.queryByRole('group', { name: 'Confirm cancelling this job' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Cancel this job' })).toBeInTheDocument()
    expect(mockCancel).not.toHaveBeenCalled()
  })
  it('cancels only after the second, clear press', async () => {
    mockCancel.mockResolvedValue({ ...JOB, status: 'cancelled' })
    const user = userEvent.setup()
    show()
    await user.click(await screen.findByRole('button', { name: 'Cancel this job' }))
    await user.click(screen.getByRole('button', { name: 'Yes, cancel this job' }))
    expect(mockCancel).toHaveBeenCalledWith(55)
    await vi.waitFor(() => expect(onDone).toHaveBeenCalledWith('Job cancelled. Its WhatsApp reminders were skipped.'))
  })
  it('cannot be cancelled twice, or backed out of, while it is being cancelled', async () => {
    mockCancel.mockImplementation(never)
    const user = userEvent.setup()
    show()
    await user.click(await screen.findByRole('button', { name: 'Cancel this job' }))
    await user.click(screen.getByRole('button', { name: 'Yes, cancel this job' }))
    const busy = await screen.findByRole('button', { name: 'Cancelling…' })
    expect(busy).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Keep the job' })).toBeDisabled()
    await user.click(busy)
    expect(mockCancel).toHaveBeenCalledTimes(1)
  })
  it('sends one request even for two presses so quick the screen has not changed between them', async () => {
    mockCancel.mockImplementation(never)
    const user = userEvent.setup()
    show()
    await user.click(await screen.findByRole('button', { name: 'Cancel this job' }))
    const yes = screen.getByRole('button', { name: 'Yes, cancel this job' })
    await act(async () => {
      yes.click()
      yes.click() // both before React redraws the button as disabled
    })
    expect(mockCancel).toHaveBeenCalledTimes(1)
  })
  it('does the same for the confirmation button', async () => {
    mockConfirm.mockImplementation(never)
    show()
    const button = await screen.findByRole('button', { name: 'The customer confirmed the visit' })
    await act(async () => {
      button.click()
      button.click()
    })
    expect(mockConfirm).toHaveBeenCalledTimes(1)
  })
  it('can try again after a failure (the lock opens again)', async () => {
    mockCancel.mockRejectedValueOnce(new ApiError(0, 'down')).mockResolvedValue({ ...JOB, status: 'cancelled' })
    const user = userEvent.setup()
    show()
    await user.click(await screen.findByRole('button', { name: 'Cancel this job' }))
    await user.click(screen.getByRole('button', { name: 'Yes, cancel this job' }))
    await screen.findByRole('alert')
    await user.click(screen.getByRole('button', { name: 'Yes, cancel this job' }))
    await vi.waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(mockCancel).toHaveBeenCalledTimes(2)
  })
  it('can try the confirmation again after it failed (the lock opens again)', async () => {
    mockConfirm.mockRejectedValueOnce(new ApiError(0, 'down')).mockResolvedValue({ ...JOB, customer_confirmed: true })
    const user = userEvent.setup()
    show()
    await user.click(await screen.findByRole('button', { name: 'The customer confirmed the visit' }))
    await screen.findByRole('alert')
    await user.click(screen.getByRole('button', { name: 'The customer confirmed the visit' }))
    await vi.waitFor(() => expect(onDone).toHaveBeenCalledWith('Recorded: the customer confirmed the visit.'))
    expect(mockConfirm).toHaveBeenCalledTimes(2)
  })
  it('shows why a cancel was refused, inside the question, and keeps the job as it was', async () => {
    mockCancel.mockRejectedValue(new ApiError(409, 'A finished job cannot be cancelled.'))
    const user = userEvent.setup()
    show()
    await user.click(await screen.findByRole('button', { name: 'Cancel this job' }))
    await user.click(screen.getByRole('button', { name: 'Yes, cancel this job' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('A finished job cannot be cancelled.')
    expect(onDone).not.toHaveBeenCalled()
  })
})
