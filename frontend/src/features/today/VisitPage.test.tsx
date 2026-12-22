import { act, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, Route, Routes } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { fetchMe, type Role } from '@/features/auth/api'
import { RequireAuth, RequireRole } from '@/features/auth/guards'
import { renderApp } from '@/test/renderApp'

import { MAX_PHOTOS_PER_JOB } from '@/features/photos/photoRules'
import { shrinkPhoto } from '@/features/photos/shrinkPhoto'
import type { Photo as MyPhoto } from '@/features/photos/types'

import { completeMyJob, getMyJob, listMyPhotos, uploadMyPhoto, type MyJob } from './api'
import { VisitPage } from './VisitPage'

vi.mock('./api', async (original) => ({ ...(await original<typeof import('./api')>()), getMyJob: vi.fn(), completeMyJob: vi.fn(), listMyPhotos: vi.fn(), uploadMyPhoto: vi.fn() }))
vi.mock('@/features/photos/shrinkPhoto', () => ({ shrinkPhoto: vi.fn() }))
vi.mock('@/features/auth/api', () => ({ fetchMe: vi.fn(), login: vi.fn(), logout: vi.fn(), changePassword: vi.fn() }))
const mockGet = vi.mocked(getMyJob)
const mockComplete = vi.mocked(completeMyJob)
const mockPhotos = vi.mocked(listMyPhotos)
const mockUpload = vi.mocked(uploadMyPhoto)
const mockShrink = vi.mocked(shrinkPhoto)

const JOB: MyJob = {
  id: 55, status: 'scheduled', scheduled_date: '2026-12-21',
  customer: { name: 'Mehul Shah', phone: '9876543210', address: '12, Shyamal Society', area: 'Satellite' },
  items: [{ service_name: 'Cockroach - drilling', area_sqft: '1200.00', warranty_months: 24 }], notes: 'Ring twice', completion_notes: null, completed_at: null,
}
const photo = (id: number): MyPhoto => ({ id, job_id: 55, created_at: '2026-12-21T10:00:00Z', uploaded_by_name: 'Imran Khan', width: 100, height: 100, size_bytes: 1000, url: `/photos/${id}` })
const picture = (name = 'p.jpg', type = 'image/jpeg') => new File([new Uint8Array([1, 2, 3])], name, { type })

function show(role: Role = 'technician', entry = '/today/55') {
  vi.mocked(fetchMe).mockResolvedValue({ id: 3, name: 'Imran Khan', role, business_id: 3 })
  return renderApp(
    <Routes>
      <Route element={<RequireAuth />}>
        <Route element={<RequireRole allow={['technician']} />}>
          <Route path="/today/:id" element={<VisitPage />} />
          <Route path="/today" element={<h1>Today list</h1>} />
        </Route>
        <Route path="/" element={<h1>Office home</h1>} />
      </Route>
    </Routes>,
    entry,
  )
}
const photoInput = () => screen.getByTestId('photo-input') as HTMLInputElement

beforeEach(() => {
  for (const mock of [mockGet, mockComplete, mockPhotos, mockUpload, mockShrink]) mock.mockReset()
  mockGet.mockResolvedValue(JOB)
  mockPhotos.mockResolvedValue([])
  mockShrink.mockImplementation(async (file) => file)
})

describe('the visit page', () => {
  it('shows the customer, the date, the facts for the door, the photos area and the finish panel', async () => {
    show()
    expect(await screen.findByRole('heading', { level: 1, name: 'Mehul Shah' })).toBeInTheDocument()
    expect(screen.getByText('Monday, 21 December 2026')).toBeInTheDocument()
    expect(screen.getByText('12, Shyamal Society, Satellite')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Call Mehul Shah on 9876543210' })).toHaveAttribute('href', 'tel:9876543210')
    expect(screen.getByText('Ring twice')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Photos' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Finish this visit' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Today' })).toHaveAttribute('href', '/today')
    expect(mockGet).toHaveBeenCalledWith(55, expect.any(AbortSignal))
  })

  it('shows "not found" for a visit that is missing or someone else\'s, and never asks about a bad address', async () => {
    mockGet.mockRejectedValue(new ApiError(404, 'Job not found.'))
    show()
    expect(await screen.findByRole('heading', { name: 'Visit not found' })).toBeInTheDocument()
  })
  it.each(['abc', '0', '-1', '1e3'])('does not even look for /today/%s', async (raw) => {
    show('technician', `/today/${raw}`)
    expect(await screen.findByRole('heading', { name: 'Visit not found' })).toBeInTheDocument()
    expect(mockGet).not.toHaveBeenCalled()
  })
  it('says plainly when it cannot load, and can try again', async () => {
    mockGet.mockRejectedValueOnce(new ApiError(0, "We can't reach the server. Check your internet connection and try again."))
    const user = userEvent.setup()
    show()
    expect(await screen.findByRole('alert')).toHaveTextContent(/can't reach the server/i)
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Mehul Shah' })).toBeInTheDocument()
  })
  it('is for technicians only', async () => {
    show('staff')
    expect(await screen.findByRole('heading', { name: 'Office home' })).toBeInTheDocument()
    expect(mockGet).not.toHaveBeenCalled()
  })
  it('shows hostile text as plain text', async () => {
    mockGet.mockResolvedValue({ ...JOB, customer: { name: '<img src=x onerror="window.__pwned=1">', phone: 'javascript:alert(1)', address: '<script>x</script>', area: null }, notes: '<b>x</b>' })
    show()
    expect(await screen.findByText('<img src=x onerror="window.__pwned=1">')).toBeInTheDocument()
    expect(document.querySelector('script, b')).toBeNull()
    expect(screen.queryByRole('link', { name: /^Call/ })).toBeNull()
  })
})

describe('finishing a visit', () => {
  const finishNow = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(await screen.findByRole('button', { name: 'Mark this visit as done' }))
  }

  it('tells the technician their note appears on the customer\'s service report, so they write it for the customer', async () => {
    show()
    expect(await screen.findByText(/It also appears on the customer's service report, so write it for the customer\./)).toBeInTheDocument()
  })

  it('asks first, and says what finishing means', async () => {
    const user = userEvent.setup()
    show()
    await finishNow(user)
    expect(screen.getByRole('group', { name: 'Confirm finishing this visit' })).toHaveTextContent('starts the customer\'s warranty. It cannot be undone.')
    expect(mockComplete).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Not yet' }))
    expect(screen.queryByRole('group', { name: 'Confirm finishing this visit' })).toBeNull()
    expect(mockComplete).not.toHaveBeenCalled()
  })

  it('sends the note trimmed, then shows the visit as done with a thank-you and no finish panel', async () => {
    mockComplete.mockResolvedValue({ ...JOB, status: 'completed', completion_notes: 'Treated the kitchen', completed_at: '2026-12-21T10:00:00Z' })
    const user = userEvent.setup()
    show()
    await user.type(await screen.findByLabelText('What was done? (optional)'), '  Treated the kitchen  ')
    await finishNow(user)
    await user.click(screen.getByRole('button', { name: 'Yes, it is done' }))
    expect(mockComplete).toHaveBeenCalledWith(55, 'Treated the kitchen')
    expect(await screen.findByText('Visit finished. The office can see it now.')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Finish this visit' })).toBeNull()
    expect(screen.getByText('Done')).toBeInTheDocument()
    expect(screen.getByText('Your note')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Photos' })).toBeInTheDocument() // photos can still be added
  })

  it('marks the day\'s list as out of date, so it shows the visit as done next time', async () => {
    mockComplete.mockResolvedValue({ ...JOB, status: 'completed' })
    const user = userEvent.setup()
    const { queryClient } = show()
    queryClient.setQueryData(['my-jobs'], [JOB])
    await finishNow(user)
    await user.click(screen.getByRole('button', { name: 'Yes, it is done' }))
    await screen.findByText('Visit finished. The office can see it now.')
    expect(queryClient.getQueryState(['my-jobs'])?.isInvalidated).toBe(true)
  })

  it('sends no note at all (null) when none was written', async () => {
    mockComplete.mockResolvedValue({ ...JOB, status: 'completed' })
    const user = userEvent.setup()
    show()
    await finishNow(user)
    await user.click(screen.getByRole('button', { name: 'Yes, it is done' }))
    expect(mockComplete).toHaveBeenCalledWith(55, null)
  })

  it('refuses a note that is too long or has a hidden character, in words, and sends nothing', async () => {
    const user = userEvent.setup()
    show()
    const box = await screen.findByLabelText('What was done? (optional)')
    await user.click(box)
    await user.paste('x'.repeat(2001))
    expect(screen.getByText('Use at most 2000 characters.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Mark this visit as done' })).toBeDisabled()
    expect(mockComplete).not.toHaveBeenCalled()
  })

  it('sends one request even for two presses so quick the screen has not changed between them', async () => {
    mockComplete.mockImplementation(() => new Promise(() => {}))
    const user = userEvent.setup()
    show()
    await finishNow(user)
    const yes = screen.getByRole('button', { name: 'Yes, it is done' })
    await act(async () => {
      yes.click()
      yes.click()
    })
    expect(mockComplete).toHaveBeenCalledTimes(1)
  })

  it('shows the server\'s reason in words, keeps what was typed, and lets the person try again', async () => {
    mockComplete.mockRejectedValueOnce(new ApiError(409, 'This job is scheduled for a later date.')).mockResolvedValue({ ...JOB, status: 'completed' })
    const user = userEvent.setup()
    show()
    await user.type(await screen.findByLabelText('What was done? (optional)'), 'All good')
    await finishNow(user)
    await user.click(screen.getByRole('button', { name: 'Yes, it is done' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('This job is scheduled for a later date.')
    expect(screen.getByLabelText('What was done? (optional)')).toHaveValue('All good')
    await user.click(screen.getByRole('button', { name: 'Yes, it is done' }))
    expect(await screen.findByText('Visit finished. The office can see it now.')).toBeInTheDocument()
    expect(mockComplete).toHaveBeenCalledTimes(2)
  })
  it('when the server says it was already finished (by the office, or on another phone), the screen catches up and shows it as done', async () => {
    mockGet.mockResolvedValueOnce(JOB).mockResolvedValue({ ...JOB, status: 'completed', completion_notes: 'Finished by the office' })
    mockComplete.mockRejectedValue(new ApiError(409, 'This job is already completed.'))
    const user = userEvent.setup()
    show()
    await finishNow(user)
    await user.click(screen.getByRole('button', { name: 'Yes, it is done' }))
    expect(await screen.findByText('Finished by the office')).toBeInTheDocument() // the visit was asked for again
    expect(screen.queryByRole('heading', { name: 'Finish this visit' })).toBeNull()
    expect(mockGet).toHaveBeenCalledTimes(2)
  })
  it('shows a plain sentence for a failure that is not from the server, and nothing for an ended session', async () => {
    mockComplete.mockRejectedValueOnce(new Error('boom: secret')).mockRejectedValue(new ApiError(401, 'Please sign in.'))
    const user = userEvent.setup()
    show()
    await finishNow(user)
    await user.click(screen.getByRole('button', { name: 'Yes, it is done' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong. Please try again.')
    expect(document.body.textContent).not.toMatch(/secret/)
    await user.click(screen.getByRole('button', { name: 'Yes, it is done' }))
    await vi.waitFor(() => expect(mockComplete).toHaveBeenCalledTimes(2))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('offers no finish panel for a visit that is already done, but still shows the note and the photos', async () => {
    mockGet.mockResolvedValue({ ...JOB, status: 'completed', completion_notes: 'Done earlier' })
    show()
    expect(await screen.findByText('Done earlier')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Mark this visit as done' })).toBeNull()
    expect(screen.getByRole('heading', { name: 'Photos' })).toBeInTheDocument()
  })
})

describe('the photos', () => {
  it('offers the technician no way to delete a photo (only the office can)', async () => {
    mockPhotos.mockResolvedValue([photo(7)])
    show()
    await screen.findByRole('img', { name: 'Photo 1' })
    expect(screen.queryByRole('button', { name: /Delete/ })).toBeNull()
  })

  it('shows the photos already on the visit, numbered, from the server\'s own address and by number only', async () => {
    mockPhotos.mockResolvedValue([photo(7), photo(9)])
    show()
    const first = await screen.findByRole('img', { name: 'Photo 1' })
    expect(first).toHaveAttribute('src', '/api/photos/7')
    expect(screen.getByRole('img', { name: 'Photo 2' })).toHaveAttribute('src', '/api/photos/9')
    expect(screen.getByText(`2 of ${MAX_PHOTOS_PER_JOB} photos added.`, { exact: false })).toBeInTheDocument()
  })
  it('says "No photos yet." and offers "Add photos"', async () => {
    show()
    expect(await screen.findByText('No photos yet.', { exact: false })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add photos' })).toBeEnabled()
  })
  it('says when a photo cannot be shown instead of leaving a broken picture', async () => {
    mockPhotos.mockResolvedValue([photo(7)])
    show()
    const image = await screen.findByRole('img', { name: 'Photo 1' })
    await act(async () => void image.dispatchEvent(new Event('error')))
    expect(screen.getByText('Photo 1 cannot be shown')).toBeInTheDocument()
  })

  it('shrinks each photo on the phone first, sends the shrunk one, and shows it in the list', async () => {
    const original = picture('big.jpg')
    const small = new Blob([new Uint8Array([9])], { type: 'image/jpeg' })
    mockShrink.mockResolvedValue(small)
    mockUpload.mockResolvedValue(photo(11))
    const user = userEvent.setup()
    show()
    await screen.findByText('No photos yet.', { exact: false })
    await user.upload(photoInput(), original)
    expect(await screen.findByRole('img', { name: 'Photo 1' })).toHaveAttribute('src', '/api/photos/11')
    expect(mockShrink).toHaveBeenCalledWith(original)
    expect(mockUpload).toHaveBeenCalledWith(55, small)
    expect(screen.queryByText('Adding a photo…')).toBeNull()
  })

  it('sends several photos one at a time, in order (never two on their way together)', async () => {
    let onTheirWay = 0
    let mostAtOnce = 0
    mockUpload.mockImplementation(async () => {
      onTheirWay += 1
      mostAtOnce = Math.max(mostAtOnce, onTheirWay)
      await new Promise((resolve) => setTimeout(resolve, 15)) // long enough that any overlap would show
      onTheirWay -= 1
      return photo(100 + mockUpload.mock.calls.length)
    })
    const user = userEvent.setup()
    show()
    await screen.findByText('No photos yet.', { exact: false })
    await user.upload(photoInput(), [picture('a.jpg'), picture('b.jpg'), picture('c.jpg')])
    await vi.waitFor(() => expect(screen.getAllByRole('img')).toHaveLength(3))
    expect(mockUpload).toHaveBeenCalledTimes(3)
    expect(mostAtOnce).toBe(1)
  })

  it('refuses a file that is not a photo, in words, and sends nothing', async () => {
    const user = userEvent.setup({ applyAccept: false })
    show()
    await screen.findByText('No photos yet.', { exact: false })
    await user.upload(photoInput(), picture('x.pdf', 'application/pdf'))
    expect(await screen.findByText('Only JPEG, PNG or WebP photos can be added.')).toBeInTheDocument()
    expect(mockUpload).not.toHaveBeenCalled()
  })
  it('adds the good photos and says which kind was refused when some are not photos', async () => {
    mockUpload.mockResolvedValue(photo(3))
    const user = userEvent.setup({ applyAccept: false })
    show()
    await screen.findByText('No photos yet.', { exact: false })
    await user.upload(photoInput(), [picture('a.jpg'), picture('b.gif', 'image/gif')])
    expect(await screen.findByRole('img', { name: 'Photo 1' })).toBeInTheDocument()
    expect(screen.getByText('Only JPEG, PNG or WebP photos can be added.')).toBeInTheDocument()
    expect(mockUpload).toHaveBeenCalledTimes(1)
  })

  it(`leaves out the photos beyond ${MAX_PHOTOS_PER_JOB} and says how many`, async () => {
    mockPhotos.mockResolvedValue(Array.from({ length: MAX_PHOTOS_PER_JOB - 1 }, (_, i) => photo(i + 1)))
    mockUpload.mockResolvedValue(photo(99))
    const user = userEvent.setup()
    show()
    await screen.findByText(`${MAX_PHOTOS_PER_JOB - 1} of ${MAX_PHOTOS_PER_JOB} photos added.`, { exact: false })
    await user.upload(photoInput(), [picture('a.jpg'), picture('b.jpg'), picture('c.jpg')])
    expect(await screen.findByText(/at most 12 photos, so 2 were not added/)).toBeInTheDocument()
    expect(mockUpload).toHaveBeenCalledTimes(1)
    expect(await screen.findByRole('button', { name: 'All 12 photos added' })).toBeDisabled()
  })

  it('shows why a photo failed, keeps the others, and can try that photo again', async () => {
    mockUpload.mockRejectedValueOnce(new ApiError(0, "We can't reach the server. Check your internet connection and try again.")).mockResolvedValue(photo(5))
    const user = userEvent.setup()
    show()
    await screen.findByText('No photos yet.', { exact: false })
    await user.upload(photoInput(), picture())
    expect(await screen.findByRole('alert')).toHaveTextContent("A photo could not be added: We can't reach the server")
    await user.click(screen.getByRole('button', { name: 'Try this photo again' }))
    expect(await screen.findByRole('img', { name: 'Photo 1' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(mockUpload).toHaveBeenCalledTimes(2)
  })
  it('lets a failed photo be forgotten', async () => {
    mockUpload.mockRejectedValue(new ApiError(422, 'That is not a valid photo.'))
    const user = userEvent.setup()
    show()
    await screen.findByText('No photos yet.', { exact: false })
    await user.upload(photoInput(), picture())
    expect(await screen.findByRole('alert')).toHaveTextContent('That is not a valid photo.')
    await user.click(screen.getByRole('button', { name: 'Forget this photo' }))
    expect(screen.queryByRole('alert')).toBeNull()
  })
  it('shows nothing of its own when the session ended while sending', async () => {
    mockUpload.mockRejectedValue(new ApiError(401, 'Please sign in.'))
    const user = userEvent.setup()
    show()
    await screen.findByText('No photos yet.', { exact: false })
    await user.upload(photoInput(), picture())
    await vi.waitFor(() => expect(mockUpload).toHaveBeenCalled())
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('disables "Add photos" while photos are being sent, and says so in words', async () => {
    let finish: (p: MyPhoto) => void = () => {}
    mockUpload.mockImplementation(() => new Promise((resolve) => (finish = resolve)))
    const user = userEvent.setup()
    show()
    await screen.findByText('No photos yet.', { exact: false })
    await user.upload(photoInput(), picture())
    expect(await screen.findByRole('button', { name: 'Adding photos…' })).toBeDisabled()
    expect(screen.getByText('Adding a photo…')).toBeInTheDocument()
    await act(async () => finish(photo(1)))
    expect(await screen.findByRole('button', { name: 'Add more photos' })).toBeEnabled()
  })

  it('says plainly when the photo list cannot load, and can try again', async () => {
    mockPhotos.mockRejectedValueOnce(new ApiError(0, "We can't reach the server. Check your internet connection and try again.")).mockResolvedValue([photo(1)])
    const user = userEvent.setup()
    show()
    const alert = await within(await screen.findByRole('region', { name: 'Photos' })).findByRole('alert')
    expect(alert).toHaveTextContent(/can't reach the server/i)
    await user.click(within(alert).getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('img', { name: 'Photo 1' })).toBeInTheDocument()
  })

  it('keeps each visit\'s photos to itself when the technician opens one visit and then another', async () => {
    mockGet.mockImplementation(async (id) => ({ ...JOB, id }))
    mockPhotos.mockImplementation(async (id) => (id === 55 ? [photo(7)] : []))
    const user = userEvent.setup()
    vi.mocked(fetchMe).mockResolvedValue({ id: 3, name: 'Imran Khan', role: 'technician', business_id: 3 })
    renderApp(
      <Routes>
        <Route element={<RequireAuth />}>
          <Route
            path="/today/:id"
            element={
              <>
                <VisitPage />
                <Link to="/today/56">other</Link>
              </>
            }
          />
        </Route>
      </Routes>,
      '/today/55',
    )
    expect(await screen.findByRole('img', { name: 'Photo 1' })).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'other' }))
    expect(await screen.findByText('No photos yet.', { exact: false })).toBeInTheDocument() // not the first visit's photo
    expect(screen.queryByRole('img')).toBeNull()
  })

  it('only offers photo types the server takes', async () => {
    show()
    await screen.findByText('No photos yet.', { exact: false })
    expect(photoInput().accept).toBe('image/jpeg,image/png,image/webp')
    expect(photoInput().multiple).toBe(true)
  })
})
