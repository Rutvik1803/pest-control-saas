import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { fetchMe, type Role } from '@/features/auth/api'
import { RequireAuth } from '@/features/auth/guards'
import { renderApp } from '@/test/renderApp'

import { getJob, type Job } from './api'
import { JobPage } from './JobPage'

vi.mock('./api', async (original) => ({ ...(await original<typeof import('./api')>()), getJob: vi.fn() }))
vi.mock('@/features/auth/api', () => ({ fetchMe: vi.fn(), login: vi.fn(), logout: vi.fn(), changePassword: vi.fn() }))
const mockGet = vi.mocked(getJob)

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
      </Route>
    </Routes>,
    entry,
  )
}

beforeEach(() => {
  mockGet.mockReset()
  mockGet.mockResolvedValue(JOB)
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
