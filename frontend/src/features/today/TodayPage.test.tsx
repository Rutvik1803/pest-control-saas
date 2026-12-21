import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { fetchMe, type Role } from '@/features/auth/api'
import { RequireAuth, RequireRole } from '@/features/auth/guards'
import { renderApp } from '@/test/renderApp'

import { listMyJobs, type MyJob } from './api'
import { TodayPage } from './TodayPage'

vi.mock('./api', () => ({ listMyJobs: vi.fn() }))
vi.mock('@/features/auth/api', () => ({ fetchMe: vi.fn(), login: vi.fn(), logout: vi.fn(), changePassword: vi.fn() }))
const mockList = vi.mocked(listMyJobs)

const visit = (id: number, over: Partial<MyJob> = {}): MyJob => ({
  id, status: 'scheduled', scheduled_date: '2026-12-21',
  customer: { name: `Customer ${id}`, phone: '9876543210', address: '12, Shyamal Society', area: 'Satellite' },
  items: [{ service_name: 'Cockroach - drilling', area_sqft: '1200.00', warranty_months: 24 }], notes: null, completion_notes: null, completed_at: null, ...over,
})

function show(role: Role = 'technician') {
  vi.mocked(fetchMe).mockResolvedValue({ id: 3, name: 'Imran Khan', role, business_id: 3 })
  return renderApp(
    <Routes>
      <Route element={<RequireAuth />}>
        <Route element={<RequireRole allow={['technician']} />}>
          <Route path="/today" element={<TodayPage />} />
        </Route>
        <Route path="/" element={<h1>Office home</h1>} />
      </Route>
    </Routes>,
    '/today',
  )
}

beforeEach(() => {
  mockList.mockReset()
  mockList.mockResolvedValue([])
})

describe("the technician's day", () => {
  it("shows the day's date, a summary in words, and each visit with where, who to call, the work and the notes", async () => {
    mockList.mockResolvedValue([visit(1, { notes: 'Ring the bell twice' })])
    show()
    expect(await screen.findByText('1 visit to do.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Today' })).toBeInTheDocument()
    expect(screen.getByText('Monday, 21 December 2026')).toBeInTheDocument()
    const card = within(screen.getByRole('article'))
    expect(card.getByRole('heading', { level: 2, name: 'Customer 1' })).toBeInTheDocument()
    expect(card.getByText('To do')).toBeInTheDocument()
    expect(card.getByText('12, Shyamal Society, Satellite')).toBeInTheDocument()
    expect(card.getByRole('link', { name: 'Call Customer 1 on 9876543210' })).toHaveAttribute('href', 'tel:9876543210')
    expect(card.getByText('Cockroach - drilling · 1,200 sq ft')).toBeInTheDocument()
    expect(card.getByText('Ring the bell twice')).toBeInTheDocument()
    expect(mockList).toHaveBeenCalledWith(expect.any(AbortSignal))
  })

  it('lets the technician open each visit: "Finish" for one to do, "Open" for one that is done', async () => {
    mockList.mockResolvedValue([visit(1), visit(2, { status: 'completed' })])
    show()
    expect(await screen.findByRole('link', { name: 'Finish this visit: Customer 1' })).toHaveAttribute('href', '/today/1')
    expect(screen.getByRole('link', { name: 'Open this visit: Customer 2' })).toHaveAttribute('href', '/today/2')
  })

  it('puts the visits to do first and the finished ones after, and counts both', async () => {
    mockList.mockResolvedValue([visit(1, { status: 'completed', completion_notes: 'Treated the kitchen' }), visit(2), visit(3)])
    show()
    const cards = await screen.findAllByRole('article')
    expect(cards.map((c) => within(c).getByRole('heading', { level: 2 }).textContent)).toEqual(['Customer 2', 'Customer 3', 'Customer 1'])
    expect(screen.getByRole('status')).toHaveTextContent('2 visits to do, 1 done.')
    expect(within(cards[2]!).getByText('Done')).toBeInTheDocument()
    expect(within(cards[2]!).getByText('Your note')).toBeInTheDocument()
    expect(within(cards[2]!).getByText('Treated the kitchen')).toBeInTheDocument()
    expect(within(cards[0]!).queryByText('Your note')).toBeNull()
  })

  it('says everything is done when it is', async () => {
    mockList.mockResolvedValue([visit(1, { status: 'completed' }), visit(2, { status: 'completed' })])
    show()
    expect(await screen.findByText('All done: 2 visits finished.')).toBeInTheDocument()
  })

  it('says so, in words, when there is nothing today', async () => {
    show()
    expect(await screen.findByText('No visits for you today.')).toBeInTheDocument()
    expect(screen.queryByRole('article')).toBeNull()
    expect(screen.queryByText(/Monday/)).toBeNull() // no visit, so no date taken from one
  })

  it('copes with a customer who has no address, no area, a bad number and no notes', async () => {
    mockList.mockResolvedValue([visit(1, { customer: { name: 'Nita Patel', phone: 'not a number', address: null, area: null }, items: [] })])
    show()
    const card = within(await screen.findByRole('article'))
    expect(card.queryByText(/Address/)).toBeNull()
    expect(card.queryByRole('link', { name: /^Call/ })).toBeNull() // never a broken call link
    expect(card.queryByText('The work')).toBeNull()
    expect(card.queryByText('Notes from the office')).toBeNull()
  })
  it('shows only the area when there is no address, and only the address when there is no area', async () => {
    mockList.mockResolvedValue([
      visit(1, { customer: { name: 'A', phone: '9876543210', address: null, area: 'Bopal' } }),
      visit(2, { customer: { name: 'B', phone: '9876543210', address: '4 Lake View', area: null } }),
    ])
    show()
    expect(await screen.findByText('Bopal')).toBeInTheDocument()
    expect(screen.getByText('4 Lake View')).toBeInTheDocument()
  })

  it('shows names, addresses and notes as plain text, whatever they contain', async () => {
    mockList.mockResolvedValue([
      visit(1, { customer: { name: '<img src=x onerror="window.__pwned=1">', phone: 'javascript:alert(1)', address: '<script>x</script>', area: null }, notes: '<b>bold</b>' }),
    ])
    show()
    expect(await screen.findByText('<img src=x onerror="window.__pwned=1">')).toBeInTheDocument()
    expect(screen.getByText('<b>bold</b>')).toBeInTheDocument()
    expect(document.querySelector('img, script, b')).toBeNull()
    expect(screen.queryByRole('link', { name: /^Call/ })).toBeNull()
  })

  it('never shows a price or pay, even if the server sent one by mistake', async () => {
    mockList.mockResolvedValue([{ ...visit(1), total_amount: '3000.00', technician_cut: '150.00', items: [{ service_name: 'Cockroach - drilling', area_sqft: '1200.00', warranty_months: 24, rate_per_sqft: '2.50', amount: '3000.00' }] } as unknown as MyJob])
    show()
    await screen.findByRole('article')
    expect(document.body.textContent).not.toMatch(/3,000|3000|150\.00|2\.50|₹/)
  })

  it('has a Refresh button that asks again', async () => {
    const user = userEvent.setup()
    show()
    await screen.findByText('No visits for you today.')
    mockList.mockResolvedValue([visit(1)])
    await user.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(await screen.findByRole('article')).toBeInTheDocument()
    expect(mockList).toHaveBeenCalledTimes(2)
  })

  it('says plainly when it cannot load, and can try again', async () => {
    mockList.mockRejectedValueOnce(new ApiError(0, "We can't reach the server. Check your internet connection and try again."))
    const user = userEvent.setup()
    show()
    expect(await screen.findByRole('alert')).toHaveTextContent(/can't reach the server/i)
    mockList.mockResolvedValue([visit(1)])
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('article')).toBeInTheDocument()
  })
  it('keeps the last list, and says so, when a refresh fails', async () => {
    mockList.mockResolvedValueOnce([visit(1)])
    const user = userEvent.setup()
    show()
    await screen.findByRole('article')
    mockList.mockRejectedValue(new ApiError(0, "We can't reach the server. Check your internet connection and try again."))
    await user.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not refresh. This is the last list we have.')
    expect(screen.getByRole('article')).toBeInTheDocument()
  })

  it('is for technicians only: the office is sent to its own home, and nothing is requested', async () => {
    show('owner')
    expect(await screen.findByRole('heading', { name: 'Office home' })).toBeInTheDocument()
    expect(mockList).not.toHaveBeenCalled()
  })
})
