import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { fetchMe, type Role } from '@/features/auth/api'
import { renderApp } from '@/test/renderApp'
import { downloadJson } from '@/lib/download'

import { eraseCustomer, exportCustomer, getCustomer, listCustomerJobs, listWarranties, type Customer, type CustomerExport } from './api'
import { CustomerPage } from './CustomerPage'

vi.mock('./api', async (original) => ({
  ...(await original<typeof import('./api')>()),
  getCustomer: vi.fn(), listWarranties: vi.fn(), listCustomerJobs: vi.fn(), exportCustomer: vi.fn(), eraseCustomer: vi.fn(),
}))
vi.mock('@/lib/download', () => ({ downloadJson: vi.fn() }))
vi.mock('@/features/auth/api', () => ({ fetchMe: vi.fn(), login: vi.fn(), logout: vi.fn(), changePassword: vi.fn() }))
const mockGet = vi.mocked(getCustomer)
const mockExport = vi.mocked(exportCustomer)
const mockErase = vi.mocked(eraseCustomer)
const mockDownload = vi.mocked(downloadJson)

const MEHUL: Customer = { id: 7, name: 'Mehul Shah', phone: '9876543210', area: 'Satellite', address: '12 Shyamal Society', notes: 'Prefers mornings', whatsapp_opt_out: false, created_at: '2026-12-01T10:00:00Z' }
const ERASED: Customer = { id: 7, name: 'Erased customer #7', phone: '', area: null, address: null, notes: null, whatsapp_opt_out: true, created_at: '2026-12-01T10:00:00Z' }
const DATA: CustomerExport = { exported_at: '2026-12-22T10:00:00Z', customer: { id: 7, name: 'Mehul Shah' }, jobs: [], invoices: [], reminders: [], photos: [] }

function show(role: Role = 'owner') {
  vi.mocked(fetchMe).mockResolvedValue({ id: 1, name: 'Asha', role, business_id: 3 })
  return renderApp(
    <Routes>
      <Route path="/customers/:id" element={<CustomerPage />} />
    </Routes>,
    '/customers/7',
  )
}
const section = () => screen.findByRole('region', { name: 'Their personal data' })

beforeEach(() => {
  for (const m of [mockGet, mockExport, mockErase, mockDownload, vi.mocked(listWarranties), vi.mocked(listCustomerJobs)]) m.mockReset()
  mockGet.mockResolvedValue(MEHUL)
  vi.mocked(listWarranties).mockResolvedValue([])
  vi.mocked(listCustomerJobs).mockResolvedValue([])
})

describe('their personal data', () => {
  it('is for the owner: staff never see it', async () => {
    show('staff')
    await screen.findByRole('heading', { level: 1, name: 'Mehul Shah' })
    await waitFor(() => expect(vi.mocked(fetchMe)).toHaveBeenCalled())
    expect(screen.queryByRole('region', { name: 'Their personal data' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Erase/ })).toBeNull()
  })

  it('is not offered for a customer who was already erased', async () => {
    mockGet.mockResolvedValue(ERASED)
    show()
    await screen.findByRole('heading', { level: 1, name: 'Erased customer #7' })
    expect(screen.queryByRole('region', { name: 'Their personal data' })).toBeNull()
  })

  describe('download', () => {
    it('makes a file with a plain name from what the server sends, and says what it holds', async () => {
      mockExport.mockResolvedValue(DATA)
      const user = userEvent.setup()
      show()
      await user.click(within(await section()).getByRole('button', { name: 'Download their data' }))
      await waitFor(() => expect(mockDownload).toHaveBeenCalledWith('customer-7-data.json', DATA))
      expect(mockExport).toHaveBeenCalledWith(7)
      expect(await screen.findByText(/Downloaded customer-7-data\.json\. It holds Mehul Shah/)).toHaveTextContent('keep it safe and give it only to them')
    })

    it('does not show or keep the data on the screen', async () => {
      mockExport.mockResolvedValue({ ...DATA, customer: { id: 7, name: 'Mehul Shah', notes: 'SECRET-NOTE-TEXT' } })
      const user = userEvent.setup()
      show()
      await user.click(within(await section()).getByRole('button', { name: 'Download their data' }))
      await screen.findByText(/^Downloaded/)
      expect(document.body.textContent).not.toContain('SECRET-NOTE-TEXT')
    })

    it('says why in one sentence when it fails, and nothing is downloaded', async () => {
      mockExport.mockRejectedValue(new ApiError(0, "We can't reach the server. Check your internet connection and try again."))
      const user = userEvent.setup()
      show()
      await user.click(within(await section()).getByRole('button', { name: 'Download their data' }))
      expect(await screen.findByRole('alert')).toHaveTextContent(/can't reach the server/i)
      expect(mockDownload).not.toHaveBeenCalled()
      expect(screen.queryByText(/^Downloaded/)).toBeNull()
    })

    it('a quick double tap prepares one file', async () => {
      mockExport.mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve(DATA), 50)))
      show()
      const button = within(await section()).getByRole('button', { name: 'Download their data' })
      await act(async () => {
        button.click() // two taps before the screen has had a chance to redraw and disable the button
        button.click()
      })
      await screen.findByText(/^Downloaded/)
      expect(mockExport).toHaveBeenCalledTimes(1)
    })
  })

  describe('erase', () => {
    const open = async () => {
      const user = userEvent.setup()
      show()
      await user.click(within(await section()).getByRole('button', { name: 'Erase their personal data' }))
      return { user, group: within(screen.getByRole('group', { name: 'Confirm erasing Mehul Shah' })) }
    }

    it('asks first, says exactly what will happen, and needs the word ERASE typed', async () => {
      const { user, group } = await open()
      expect(group.getByText('Erase Mehul Shah’s personal data for good?')).toBeInTheDocument()
      expect(group.getByText(/The name becomes “Erased customer #7”/)).toBeInTheDocument()
      expect(group.getByText(/photos are deleted for good/)).toBeInTheDocument()
      expect(group.getByText(/jobs and bills stay/i)).toBeInTheDocument()
      expect(group.getByText('It cannot be undone.')).toBeInTheDocument()
      expect(group.getByText(/download it first/i)).toBeInTheDocument()
      const erase = group.getByRole('button', { name: 'Erase for good' })
      expect(erase).toBeDisabled()
      for (const wrong of ['erase', 'ERAS', 'ERASE ', ' ERASE', 'Erase']) {
        await user.clear(group.getByLabelText('Type ERASE to confirm'))
        await user.type(group.getByLabelText('Type ERASE to confirm'), wrong)
        expect(erase, wrong).toBeDisabled()
      }
      expect(mockErase).not.toHaveBeenCalled()
      await user.clear(group.getByLabelText('Type ERASE to confirm'))
      await user.type(group.getByLabelText('Type ERASE to confirm'), 'ERASE')
      expect(erase).toBeEnabled()
    })

    it('"Not now" closes the question, forgets what was typed and changes nothing', async () => {
      const { user, group } = await open()
      await user.type(group.getByLabelText('Type ERASE to confirm'), 'ERASE')
      await user.click(group.getByRole('button', { name: 'Not now' }))
      expect(screen.queryByRole('group', { name: /Confirm erasing/ })).toBeNull()
      expect(mockErase).not.toHaveBeenCalled()
      await user.click(screen.getByRole('button', { name: 'Erase their personal data' }))
      expect(screen.getByLabelText('Type ERASE to confirm')).toHaveValue('')
    })

    it('erases, says what was cleared, and the page then shows the customer as erased', async () => {
      mockErase.mockImplementation(async () => {
        mockGet.mockResolvedValue(ERASED) // what the server says from now on
        return { customer_id: 7, jobs_cleared: 2, photos_deleted: 1 }
      })
      const { user, group } = await open()
      await user.type(group.getByLabelText('Type ERASE to confirm'), 'ERASE')
      await user.click(group.getByRole('button', { name: 'Erase for good' }))
      await waitFor(() => expect(mockErase).toHaveBeenCalledWith(7))
      expect(await screen.findByText('Erased for good. 2 jobs cleared, 1 photo deleted.')).toBeInTheDocument()
      expect(await screen.findByRole('heading', { level: 1, name: 'Erased customer #7' })).toBeInTheDocument()
      expect(screen.getByText(/personal details were erased at their request/)).toBeInTheDocument()
      expect(screen.getByText('Erased for good. 2 jobs cleared, 1 photo deleted.')).toBeInTheDocument() // still there after the page changed
      expect(screen.queryByRole('region', { name: 'Their personal data' })).toBeNull()
    })

    it('every list in the app is read again (so the old name is nowhere), but the sign-in is left alone', async () => {
      mockErase.mockResolvedValue({ customer_id: 7, jobs_cleared: 0, photos_deleted: 0 })
      const user = userEvent.setup()
      const { queryClient } = show()
      await user.click(within(await section()).getByRole('button', { name: 'Erase their personal data' }))
      queryClient.setQueryData(['customers', { q: '' }], [])
      queryClient.setQueryData(['jobs', 'list'], [])
      queryClient.setQueryData(['reminders', 'send'], [])
      queryClient.setQueryData(['overview'], {})
      const group = within(screen.getByRole('group', { name: 'Confirm erasing Mehul Shah' }))
      await user.type(group.getByLabelText('Type ERASE to confirm'), 'ERASE')
      const signInReads = vi.mocked(fetchMe).mock.calls.length
      await user.click(group.getByRole('button', { name: 'Erase for good' }))
      await screen.findByText(/^Erased for good\./)
      for (const key of [['customers', { q: '' }], ['jobs', 'list'], ['reminders', 'send'], ['overview']]) expect(queryClient.getQueryState(key)?.isInvalidated, JSON.stringify(key)).toBe(true)
      // The sign-in is left alone: it is not read again (an active query that is marked out of date is read again at once).
      await waitFor(() => expect(mockGet.mock.calls.length).toBeGreaterThan(1)) // the customer WAS read again, so the marking has been acted on
      expect(vi.mocked(fetchMe)).toHaveBeenCalledTimes(signInReads)
    })

    it('shows the server\'s refusal in words and keeps the question open', async () => {
      mockErase.mockRejectedValue(new ApiError(409, 'This customer has already been erased.'))
      const { user, group } = await open()
      await user.type(group.getByLabelText('Type ERASE to confirm'), 'ERASE')
      await user.click(group.getByRole('button', { name: 'Erase for good' }))
      expect(await group.findByRole('alert')).toHaveTextContent('This customer has already been erased.')
    })

    it('a quick double tap erases once', async () => {
      mockErase.mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve({ customer_id: 7, jobs_cleared: 0, photos_deleted: 0 }), 50)))
      const { user, group } = await open()
      await user.type(group.getByLabelText('Type ERASE to confirm'), 'ERASE')
      const button = group.getByRole('button', { name: 'Erase for good' })
      await act(async () => {
        button.click() // two taps before the screen has had a chance to redraw and disable the button
        button.click()
      })
      await screen.findByText(/^Erased for good\./)
      expect(mockErase).toHaveBeenCalledTimes(1)
    })
  })
})
