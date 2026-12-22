import { act, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, Route, Routes } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { fetchMe, type Role } from '@/features/auth/api'
import { RequireAuth } from '@/features/auth/guards'
import { renderApp } from '@/test/renderApp'

import type { Photo } from '@/features/photos/types'

import { createBill, findJobBill, type Bill, type BillSummary } from '@/features/bills/api'
import { deletePhoto, getJob, listJobPhotos, uploadJobPhoto, type Job } from './api'
import { JobPage } from './JobPage'

vi.mock('./api', async (original) => ({ ...(await original<typeof import('./api')>()), getJob: vi.fn(), listJobPhotos: vi.fn(), uploadJobPhoto: vi.fn(), deletePhoto: vi.fn() }))
vi.mock('@/features/bills/api', async (original) => ({ ...(await original<typeof import('@/features/bills/api')>()), findJobBill: vi.fn(), createBill: vi.fn() }))
vi.mock('@/features/photos/shrinkPhoto', () => ({ shrinkPhoto: vi.fn(async (file: File) => file) }))
vi.mock('@/features/auth/api', () => ({ fetchMe: vi.fn(), login: vi.fn(), logout: vi.fn(), changePassword: vi.fn() }))
const mockGet = vi.mocked(getJob)
const mockFind = vi.mocked(findJobBill)
const mockMake = vi.mocked(createBill)
const mockPhotos = vi.mocked(listJobPhotos)
const mockUpload = vi.mocked(uploadJobPhoto)
const mockDelete = vi.mocked(deletePhoto)
const photo = (id: number, over: Partial<Photo> = {}): Photo => ({ id, job_id: 55, created_at: '2026-12-21T10:00:00Z', uploaded_by_name: 'Imran Khan', width: 100, height: 100, size_bytes: 1000, url: `/photos/${id}`, ...over })

const JOB: Job = {
  id: 55, status: 'scheduled', scheduled_date: '2026-12-22', total_amount: '3000.00', customer_confirmed: false, created_at: '2026-12-21T10:00:00Z',
  customer: { id: 7, name: 'Mehul Shah', phone: '9876543210', area: 'Satellite' }, technician: { id: 3, name: 'Imran Khan' },
  items: [{ service_id: 1, service_name: 'Cockroach - drilling', area_sqft: '1200.00', rate_per_sqft: '2.50', amount: '3000.00', warranty_months: 24, warranty_ends_on: null }],
  technician_cut: '150.00', notes: 'Ring the bell twice', completion_notes: null, completed_at: null,
}

function show(role: Role = 'owner', entry: Parameters<typeof renderApp>[1] = '/jobs/55') {
  vi.mocked(fetchMe).mockResolvedValue({ id: 1, name: 'Asha', role, business_id: 3 })
  return renderApp(
    <Routes>
      <Route element={<RequireAuth />}>
        <Route path="/jobs/:id" element={<JobPage />} />
        <Route path="/jobs" element={<h1>Jobs page</h1>} />
        <Route path="/money/bills/:id" element={<h1>Bill page</h1>} />
      </Route>
    </Routes>,
    entry,
  )
}

beforeEach(() => {
  mockGet.mockReset()
  mockGet.mockResolvedValue(JOB)
  for (const mock of [mockPhotos, mockUpload, mockDelete, mockFind, mockMake]) mock.mockReset()
  mockPhotos.mockResolvedValue([])
  mockFind.mockResolvedValue(null)
})

describe('the job page', () => {
  it('shows when, the status, who, the work, the price and the notes', async () => {
    show()
    expect(await screen.findByRole('heading', { level: 1, name: 'Tuesday, 22 December 2026' })).toBeInTheDocument()
    expect(screen.getByText('Scheduled')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Mehul Shah' })).toHaveAttribute('href', '/customers/7')
    expect(screen.getByRole('link', { name: 'Call Mehul Shah on 9876543210' })).toHaveAttribute('href', 'tel:9876543210')
    expect(screen.getByText('Imran Khan')).toBeInTheDocument()
    expect(screen.getByText('Ring the bell twice')).toBeInTheDocument()
    expect(screen.getByText('1,200 sq ft × ₹2.50 · 24 months warranty')).toBeInTheDocument()
    expect(screen.getByText('₹3,000.00', { selector: 'span.text-2xl' })).toBeInTheDocument()
    expect(screen.getByText(/The price is fixed when the job is made/)).toBeInTheDocument()
    expect(screen.getByText('Not yet')).toBeInTheDocument() // the customer has not confirmed
    expect(screen.getByRole('link', { name: 'Jobs' })).toHaveAttribute('href', '/jobs')
    expect(mockGet).toHaveBeenCalledWith(55, expect.any(AbortSignal))
  })

  it('shows the technician pay to the owner only', async () => {
    show('owner')
    expect(await screen.findByText('Technician pay for this job')).toBeInTheDocument()
    expect(screen.getByText('₹150.00')).toBeInTheDocument()
  })
  it('shows staff no pay, even if the figure somehow arrived (the server sends null)', async () => {
    mockGet.mockResolvedValue({ ...JOB, technician_cut: '150.00' })
    show('staff')
    await screen.findByText('Imran Khan')
    expect(screen.queryByText('Technician pay for this job')).toBeNull()
    expect(document.body.textContent).not.toMatch(/150\.00/)
  })
  it('shows staff the job normally when the server sends no pay', async () => {
    mockGet.mockResolvedValue({ ...JOB, technician_cut: null })
    show('staff')
    expect(await screen.findByText('Imran Khan')).toBeInTheDocument()
    expect(screen.queryByText('Technician pay for this job')).toBeNull()
  })

  it('shows a quote with no date and no technician in plain words', async () => {
    mockGet.mockResolvedValue({ ...JOB, status: 'quoted', scheduled_date: null, technician: null, notes: null })
    show()
    expect(await screen.findByRole('heading', { level: 1, name: 'Not scheduled yet' })).toBeInTheDocument()
    expect(screen.getByText('Quote')).toBeInTheDocument()
    expect(screen.getByText('No technician yet')).toBeInTheDocument()
    expect(screen.queryByText('Customer confirmed the visit')).toBeNull()
  })

  it('shows a finished job with the warranty end date and the notes left', async () => {
    mockGet.mockResolvedValue({
      ...JOB, status: 'completed', completion_notes: 'Treated the kitchen', completed_at: '2026-12-22T10:00:00Z',
      items: [{ ...JOB.items[0]!, warranty_ends_on: '2028-12-22' }],
    })
    show()
    expect(await screen.findByText('Done', { selector: 'span' })).toBeInTheDocument()
    expect(screen.getByText('Treated the kitchen')).toBeInTheDocument()
    expect(screen.getByText(/ends 22 Dec 2028/)).toBeInTheDocument()
  })

  it('says "Customer confirmed the visit: Yes" when they did', async () => {
    mockGet.mockResolvedValue({ ...JOB, customer_confirmed: true })
    show()
    expect(await screen.findByText('Customer confirmed the visit')).toBeInTheDocument()
    expect(screen.getByText('Yes')).toBeInTheDocument()
  })

  it('shows "Job scheduled." once after creating, then clears it from the history', async () => {
    show('owner', { pathname: '/jobs/55', state: { created: true } } as never)
    expect(await screen.findByText('Job scheduled.')).toBeInTheDocument()
    await vi.waitFor(() => expect(JSON.parse(screen.getByTestId('where').dataset['state']!)).toBeNull())
    expect(screen.getByText('Job scheduled.')).toBeInTheDocument()
  })
  it('says a new quote was saved, and what to do next', async () => {
    mockGet.mockResolvedValue({ ...JOB, status: 'quoted', scheduled_date: null, technician: null })
    show('owner', { pathname: '/jobs/55', state: { created: true } } as never)
    expect(await screen.findByText('Quote saved. Add a technician and a date to schedule it.')).toBeInTheDocument()
  })

  it('shows "Saved." once after a change, then clears it from the history', async () => {
    show('owner', { pathname: '/jobs/55', state: { saved: true } } as never)
    expect(await screen.findByText('Saved.')).toBeInTheDocument()
    await vi.waitFor(() => expect(JSON.parse(screen.getByTestId('where').dataset['state']!)).toBeNull())
    expect(screen.getByText('Saved.')).toBeInTheDocument()
  })
  it('offers the actions for a job that is not finished, and none for a finished or cancelled one', async () => {
    const view = show()
    expect(await screen.findByRole('region', { name: 'What you can do' })).toBeInTheDocument()
    view.unmount()
    for (const status of ['completed', 'cancelled'] as const) {
      mockGet.mockResolvedValue({ ...JOB, status })
      const again = show()
      await screen.findByText('Imran Khan')
      expect(screen.queryByRole('region', { name: 'What you can do' })).toBeNull()
      expect(screen.queryByRole('link', { name: /Change the technician|Schedule this job/ })).toBeNull()
      again.unmount()
    }
  })

  it('shows hostile notes, names and phones as plain text', async () => {
    mockGet.mockResolvedValue({
      ...JOB, notes: '<img src=x onerror="window.__pwned=1">', customer: { ...JOB.customer, name: '<script>x</script>', phone: 'javascript:alert(1)' },
    })
    show()
    expect(await screen.findByText('<img src=x onerror="window.__pwned=1">')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '<script>x</script>' })).toBeInTheDocument()
    expect(document.querySelector('img, script')).toBeNull()
    expect(screen.queryByRole('link', { name: /^Call/ })).toBeNull()
  })

  it('says "not found" for a job that is missing or not yours, and never asks about a bad address', async () => {
    mockGet.mockImplementation(() => Promise.reject(new ApiError(404, 'Job not found.')))
    show()
    expect(await screen.findByRole('heading', { name: 'Job not found' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to jobs' })).toHaveAttribute('href', '/jobs')
  })
  it.each(['abc', '0', '1e5', '-3'])('does not even look for /jobs/%s', async (raw) => {
    mockGet.mockReset()
    show('owner', `/jobs/${raw}`)
    expect(await screen.findByRole('heading', { name: 'Job not found' })).toBeInTheDocument()
    expect(mockGet).not.toHaveBeenCalled()
  })

  it('says plainly when it cannot load, and can try again', async () => {
    mockGet.mockImplementationOnce(() => Promise.reject(new ApiError(0, "We can't reach the server. Check your internet connection and try again.")))
    const user = userEvent.setup()
    show()
    expect(await screen.findByRole('alert')).toHaveTextContent(/can't reach the server/i)
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Imran Khan')).toBeInTheDocument()
  })

  it('lists several services each with their own amount', async () => {
    mockGet.mockResolvedValue({
      ...JOB, total_amount: '4200.00',
      items: [JOB.items[0]!, { service_id: 2, service_name: 'Termite - gel', area_sqft: '100.00', rate_per_sqft: '12.00', amount: '1200.00', warranty_months: 0, warranty_ends_on: null }],
    })
    show()
    const section = within(await screen.findByRole('region', { name: 'The work and the price' }))
    expect(section.getAllByRole('listitem')).toHaveLength(2)
    expect(section.getByText('100 sq ft × ₹12.00 · no warranty')).toBeInTheDocument()
    expect(section.getByText('₹4,200.00')).toBeInTheDocument()
  })
})

describe("the job's photos (office)", () => {
  it('shows no photo area for a quote (a quote has no visit yet)', async () => {
    mockGet.mockResolvedValue({ ...JOB, status: 'quoted', scheduled_date: null, technician: null })
    show()
    await screen.findByText('Quote')
    expect(screen.queryByRole('heading', { name: 'Photos' })).toBeNull()
    expect(mockPhotos).not.toHaveBeenCalled()
  })

  it('keeps each job\'s photos to itself when the office opens one job and then another', async () => {
    mockGet.mockImplementation(async (id) => ({ ...JOB, id }))
    mockPhotos.mockImplementation(async (id) => (id === 55 ? [photo(7)] : []))
    const user = userEvent.setup()
    vi.mocked(fetchMe).mockResolvedValue({ id: 1, name: 'Asha', role: 'owner', business_id: 3 })
    renderApp(
      <Routes>
        <Route element={<RequireAuth />}>
          <Route
            path="/jobs/:id"
            element={
              <>
                <JobPage />
                <Link to="/jobs/56">other job</Link>
              </>
            }
          />
        </Route>
      </Routes>,
      '/jobs/55',
    )
    expect(await screen.findByRole('img', { name: 'Photo 1' })).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'other job' }))
    expect(await screen.findByText('No photos yet.', { exact: false })).toBeInTheDocument()
    expect(screen.queryByRole('img')).toBeNull()
  })

  it('shows the technician\'s photos, who added each, and says they are private to the team', async () => {
    mockPhotos.mockResolvedValue([photo(7), photo(9, { uploaded_by_name: 'Ravi Shah' })])
    show()
    expect(await screen.findByRole('img', { name: 'Photo 1' })).toHaveAttribute('src', '/api/photos/7')
    expect(screen.getByText('Added by Imran Khan')).toBeInTheDocument()
    expect(screen.getByText('Added by Ravi Shah')).toBeInTheDocument()
    expect(screen.getByText(/not shown on the customer's service report/)).toBeInTheDocument()
    expect(mockPhotos).toHaveBeenCalledWith(55, expect.any(AbortSignal))
  })
  it('opens a photo full size in a new tab, safely', async () => {
    mockPhotos.mockResolvedValue([photo(7)])
    show()
    const link = await screen.findByRole('link', { name: 'Open photo 1 full size' })
    expect(link).toHaveAttribute('href', '/api/photos/7')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  })
  it('shows a photo\'s uploader name as plain text', async () => {
    mockPhotos.mockResolvedValue([photo(7, { uploaded_by_name: '<img src=x onerror="window.__pwned=1">' })])
    show()
    expect(await screen.findByText('Added by <img src=x onerror="window.__pwned=1">')).toBeInTheDocument()
    expect(document.querySelector('img[src="x"]')).toBeNull()
  })

  it('lets the office add a photo for a scheduled job, using the office address', async () => {
    mockUpload.mockResolvedValue(photo(11, { uploaded_by_name: 'Asha Patel' }))
    const user = userEvent.setup()
    show()
    await screen.findByText('No photos yet.', { exact: false })
    const file = new File([new Uint8Array([1, 2, 3])], 'p.jpg', { type: 'image/jpeg' })
    await user.upload(screen.getByTestId('photo-input'), file)
    expect(await screen.findByRole('img', { name: 'Photo 1' })).toHaveAttribute('src', '/api/photos/11')
    expect(mockUpload).toHaveBeenCalledWith(55, file)
  })
  it('keeps a cancelled job\'s photos but offers no way to add more', async () => {
    mockGet.mockResolvedValue({ ...JOB, status: 'cancelled' })
    mockPhotos.mockResolvedValue([photo(7)])
    show()
    expect(await screen.findByRole('img', { name: 'Photo 1' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Add (more )?photos/ })).toBeNull()
    expect(screen.getByText('New photos cannot be added to this job.')).toBeInTheDocument()
  })

  describe('deleting', () => {
    it('asks first, says it is for good, and Keep changes nothing', async () => {
      mockPhotos.mockResolvedValue([photo(7), photo(9)])
      const user = userEvent.setup()
      show()
      await user.click(await screen.findByRole('button', { name: 'Delete photo 2' }))
      expect(screen.getByRole('group', { name: 'Confirm deleting photo 2' })).toHaveTextContent('Delete photo 2 for good? This cannot be undone.')
      expect(mockDelete).not.toHaveBeenCalled()
      await user.click(screen.getByRole('button', { name: 'Keep it' }))
      expect(screen.queryByRole('group', { name: /Confirm deleting/ })).toBeNull()
      expect(screen.getAllByRole('img')).toHaveLength(2)
      expect(mockDelete).not.toHaveBeenCalled()
    })
    it('deletes only the chosen photo, after the second press, and the rest stay', async () => {
      mockPhotos.mockResolvedValue([photo(7), photo(9)])
      mockDelete.mockResolvedValue(undefined)
      const user = userEvent.setup()
      show()
      await user.click(await screen.findByRole('button', { name: 'Delete photo 1' }))
      await user.click(screen.getByRole('button', { name: 'Yes, delete it' }))
      expect(mockDelete).toHaveBeenCalledWith(7)
      await vi.waitFor(() => expect(screen.getAllByRole('img')).toHaveLength(1))
      expect(screen.getByRole('img', { name: 'Photo 1' })).toHaveAttribute('src', '/api/photos/9') // the other one, renumbered
      expect(screen.queryByRole('group', { name: /Confirm deleting/ })).toBeNull()
    })
    it('sends one request even for two presses so quick the screen has not changed between them', async () => {
      mockPhotos.mockResolvedValue([photo(7)])
      mockDelete.mockImplementation(() => new Promise(() => {}))
      const user = userEvent.setup()
      show()
      await user.click(await screen.findByRole('button', { name: 'Delete photo 1' }))
      const yes = screen.getByRole('button', { name: 'Yes, delete it' })
      await act(async () => {
        yes.click()
        yes.click()
      })
      expect(mockDelete).toHaveBeenCalledTimes(1)
    })
    it('shows why it failed, inside the question, and keeps the photo', async () => {
      mockPhotos.mockResolvedValue([photo(7)])
      mockDelete.mockRejectedValue(new ApiError(0, "We can't reach the server. Check your internet connection and try again."))
      const user = userEvent.setup()
      show()
      await user.click(await screen.findByRole('button', { name: 'Delete photo 1' }))
      await user.click(screen.getByRole('button', { name: 'Yes, delete it' }))
      expect(await within(screen.getByRole('group', { name: 'Confirm deleting photo 1' })).findByRole('alert')).toHaveTextContent(/can't reach the server/i)
      expect(screen.getByRole('button', { name: 'Yes, delete it' })).toBeEnabled() // can try again
    })
    it('catches up quietly when someone else already deleted it', async () => {
      mockPhotos.mockResolvedValueOnce([photo(7)]).mockResolvedValue([])
      mockDelete.mockRejectedValue(new ApiError(404, 'Photo not found.'))
      const user = userEvent.setup()
      show()
      await user.click(await screen.findByRole('button', { name: 'Delete photo 1' }))
      await user.click(screen.getByRole('button', { name: 'Yes, delete it' }))
      expect(await screen.findByText('No photos yet.', { exact: false })).toBeInTheDocument()
      expect(screen.queryByRole('alert')).toBeNull()
    })
    it('shows nothing of its own when the session ended', async () => {
      mockPhotos.mockResolvedValue([photo(7)])
      mockDelete.mockRejectedValue(new ApiError(401, 'Please sign in.'))
      const user = userEvent.setup()
      show()
      await user.click(await screen.findByRole('button', { name: 'Delete photo 1' }))
      await user.click(screen.getByRole('button', { name: 'Yes, delete it' }))
      await vi.waitFor(() => expect(mockDelete).toHaveBeenCalled())
      expect(screen.queryByRole('alert')).toBeNull()
    })
    it('is open to staff too', async () => {
      mockPhotos.mockResolvedValue([photo(7)])
      show('staff')
      expect(await screen.findByRole('button', { name: 'Delete photo 1' })).toBeInTheDocument()
    })
  })
})

describe('the service report', () => {
  const finished = { ...JOB, status: 'completed' as const, completion_notes: 'Treated the kitchen', completed_at: '2026-12-21T10:00:00Z' }

  it('offers the report for a finished job: a link that opens in a new tab, with what it contains and does not contain', async () => {
    mockGet.mockResolvedValue(finished)
    show()
    const link = await screen.findByRole('link', { name: /Open the service report/ })
    expect(link).toHaveAttribute('href', '/api/jobs/55/report')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    expect(screen.getByText(/never shows prices, the technician's name or their pay/)).toBeInTheDocument()
    expect(screen.getByText(/To print it or save it as a PDF/)).toBeInTheDocument()
  })
  it('warns that the technician\'s note appears as written, or says there is none', async () => {
    mockGet.mockResolvedValue(finished)
    show()
    expect(await screen.findByText("The technician's note is shown on it exactly as written, so read it first.")).toBeInTheDocument()
  })
  it('says the report has no note when the technician left none', async () => {
    mockGet.mockResolvedValue({ ...finished, completion_notes: null })
    show()
    expect(await screen.findByText('The technician left no note, so the report has none.')).toBeInTheDocument()
  })
  it.each(['quoted', 'scheduled', 'cancelled'] as const)('offers no report for a %s job (the server would refuse: 409)', async (status) => {
    mockGet.mockResolvedValue({ ...JOB, status })
    show()
    await screen.findByRole('heading', { level: 1 })
    expect(screen.queryByRole('link', { name: /service report/ })).toBeNull()
  })
  it('is open to staff too', async () => {
    mockGet.mockResolvedValue(finished)
    show('staff')
    expect(await screen.findByRole('link', { name: /Open the service report/ })).toBeInTheDocument()
  })
})

describe("the job's bill", () => {
  const finished = { ...JOB, status: 'completed' as const, completion_notes: 'Done', completed_at: '2026-12-21T10:00:00Z' }
  const summary = (over: Partial<BillSummary> = {}): BillSummary => ({ id: 9, invoice_number: 'INV-00009', status: 'unpaid', amount: '3000.00', issued_at: '2026-12-21T10:00:00Z', paid_at: null, payment_method: null, job_id: 55, customer_name: 'Mehul Shah', ...over })
  const made = { ...summary(), service_completed_at: null, customer: { id: 7, name: 'Mehul Shah', phone: '9876543210', address: null, area: null }, items: [], business: { name: 'x', phone: null, address: null, upi_id: null, warranty_terms: null } } as Bill

  it.each(['quoted', 'scheduled', 'cancelled'] as const)('offers no bill for a %s job (only a finished job can be billed)', async (status) => {
    mockGet.mockResolvedValue({ ...JOB, status })
    show()
    await screen.findByRole('heading', { level: 1 })
    expect(screen.queryByRole('heading', { name: 'Bill' })).toBeNull()
    expect(mockFind).not.toHaveBeenCalled()
  })

  it('looks for the job\'s own bill, and says so while it looks', async () => {
    mockGet.mockResolvedValue(finished)
    mockFind.mockImplementation(() => new Promise(() => {}))
    show()
    expect(await screen.findByText('Checking for a bill…')).toBeInTheDocument()
    expect(mockFind).toHaveBeenCalledWith(55, expect.any(AbortSignal))
  })
  it('offers to make the bill when there is none, and says what that does', async () => {
    mockGet.mockResolvedValue(finished)
    show()
    expect(await screen.findByText(/has no bill yet. Making the bill gives it the next bill number, and a bill cannot be removed./)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Make the bill' })).toBeEnabled()
  })
  it('makes the bill and goes to it, with the notice that it was made', async () => {
    mockGet.mockResolvedValue(finished)
    mockMake.mockResolvedValue(made)
    const user = userEvent.setup()
    show()
    await user.click(await screen.findByRole('button', { name: 'Make the bill' }))
    expect(mockMake).toHaveBeenCalledWith(55)
    expect(await screen.findByRole('heading', { name: 'Bill page' })).toBeInTheDocument()
    expect(screen.getByTestId('where')).toHaveTextContent('/money/bills/9')
    expect(JSON.parse(screen.getByTestId('where').dataset['state']!)).toEqual({ made: true })
  })
  it('sends one request even for two presses so quick the screen has not changed between them', async () => {
    mockGet.mockResolvedValue(finished)
    mockMake.mockImplementation(() => new Promise(() => {}))
    show()
    const button = await screen.findByRole('button', { name: 'Make the bill' })
    await act(async () => {
      button.click()
      button.click()
    })
    expect(mockMake).toHaveBeenCalledTimes(1)
  })
  it('shows the bill that exists: its number, amount and whether it is paid, and a way in', async () => {
    mockGet.mockResolvedValue(finished)
    mockFind.mockResolvedValue(summary())
    show()
    expect(await screen.findByText('INV-00009')).toBeInTheDocument()
    expect(screen.getByText('Not paid yet')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open the bill' })).toHaveAttribute('href', '/money/bills/9')
    expect(screen.queryByRole('button', { name: 'Make the bill' })).toBeNull() // a job has one bill
  })
  it('shows a paid bill as paid', async () => {
    mockGet.mockResolvedValue(finished)
    mockFind.mockResolvedValue(summary({ status: 'paid', paid_at: '2026-12-21T12:00:00Z', payment_method: 'cash' }))
    show()
    expect(await screen.findByText('Paid', { selector: 'span' })).toBeInTheDocument()
  })
  it('says the job already has a bill when someone made it a moment ago, and catches up to show it', async () => {
    mockGet.mockResolvedValue(finished)
    mockFind.mockResolvedValueOnce(null).mockResolvedValue(summary())
    mockMake.mockRejectedValue(new ApiError(409, 'This job already has an invoice.'))
    const user = userEvent.setup()
    show()
    await user.click(await screen.findByRole('button', { name: 'Make the bill' }))
    expect(await screen.findByRole('link', { name: 'Open the bill' })).toBeInTheDocument()
    expect(mockFind).toHaveBeenCalledTimes(2)
  })
  it('says a plain sentence for any other failure, and nothing for an ended session', async () => {
    mockGet.mockResolvedValue(finished)
    mockMake.mockRejectedValueOnce(new Error('boom: secret')).mockRejectedValue(new ApiError(401, 'Please sign in.'))
    const user = userEvent.setup()
    show()
    await user.click(await screen.findByRole('button', { name: 'Make the bill' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong. Please try again.')
    expect(document.body.textContent).not.toMatch(/secret/)
    await user.click(screen.getByRole('button', { name: 'Make the bill' }))
    await vi.waitFor(() => expect(mockMake).toHaveBeenCalledTimes(2))
    expect(screen.queryByRole('alert')).toBeNull()
  })
  it('says plainly when it cannot look, and can try again', async () => {
    mockGet.mockResolvedValue(finished)
    mockFind.mockRejectedValueOnce(new ApiError(0, "We can't reach the server. Check your internet connection and try again.")).mockResolvedValue(summary())
    const user = userEvent.setup()
    show()
    const region = await screen.findByRole('region', { name: 'Bill' })
    expect(await within(region).findByRole('alert')).toHaveTextContent(/can't reach the server/i)
    await user.click(within(region).getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('INV-00009')).toBeInTheDocument()
  })
  it('is open to staff too', async () => {
    mockGet.mockResolvedValue(finished)
    show('staff')
    expect(await screen.findByRole('button', { name: 'Make the bill' })).toBeInTheDocument()
  })
})
