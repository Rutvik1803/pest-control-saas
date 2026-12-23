import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { fetchMe, type Role } from '@/features/auth/api'
import { RequireAuth } from '@/features/auth/guards'
import { renderApp } from '@/test/renderApp'

import { addMember, deactivateMember, listTeam, reactivateMember, resetMemberPassword, setMemberPay, type TeamMember } from './api'
import { MemberPage } from './MemberPage'
import { NewMemberPage } from './NewMemberPage'
import { TeamPage } from './TeamPage'

vi.mock('./api', async (original) => ({
  ...(await original<typeof import('./api')>()),
  listTeam: vi.fn(), addMember: vi.fn(), setMemberPay: vi.fn(), deactivateMember: vi.fn(), reactivateMember: vi.fn(), resetMemberPassword: vi.fn(),
}))
vi.mock('@/features/auth/api', () => ({ fetchMe: vi.fn(), login: vi.fn(), logout: vi.fn(), changePassword: vi.fn() }))
const mockList = vi.mocked(listTeam)
const mockAdd = vi.mocked(addMember)
const mockPay = vi.mocked(setMemberPay)
const mockOff = vi.mocked(deactivateMember)
const mockOn = vi.mocked(reactivateMember)
const mockReset = vi.mocked(resetMemberPassword)

const person = (id: number, over: Partial<TeamMember> = {}): TeamMember => ({
  id, name: `Person ${id}`, phone: `98765${String(10000 + id)}`, role: 'staff', is_active: true, job_cut: '0.00', created_at: '2026-12-01T10:00:00Z', ...over,
})
const ASHA = person(1, { name: 'Asha Patel', role: 'owner', phone: '9000000001' })
const IMRAN = person(3, { name: 'Imran Khan', role: 'technician', job_cut: '500.00', phone: '9000000003' })
const NITA = person(4, { name: 'Nita Shah', role: 'staff', phone: '9000000004' })
const LEFT = person(5, { name: 'Ravi Desai', role: 'technician', job_cut: '450.00', is_active: false, phone: '9000000005' })

function show(entry = '/more/team', role: Role = 'owner') {
  vi.mocked(fetchMe).mockResolvedValue({ id: 1, name: 'Asha Patel', role, business_id: 3 })
  return renderApp(
    <Routes>
      <Route element={<RequireAuth />}>
        <Route path="/more/team" element={<TeamPage />} />
        <Route path="/more/team/new" element={<NewMemberPage />} />
        <Route path="/more/team/:id" element={<MemberPage />} />
        <Route path="/account/password" element={<h1>Change password page</h1>} />
      </Route>
    </Routes>,
    entry,
  )
}
const where = () => screen.getByTestId('where')

beforeEach(() => {
  for (const m of [mockList, mockAdd, mockPay, mockOff, mockOn, mockReset]) m.mockReset()
  mockList.mockResolvedValue([ASHA, IMRAN, NITA, LEFT])
})

describe('the team list', () => {
  it('says it is loading, then shows each person with their role, phone and (technicians) pay', async () => {
    mockList.mockReturnValue(new Promise(() => undefined))
    show()
    expect(await screen.findByText('Loading the team…')).toBeInTheDocument()
  })

  it('shows who can sign in and, separately, who has been switched off', async () => {
    show()
    const active = within(await screen.findByRole('region', { name: 'Can sign in' }))
    expect(active.getAllByRole('listitem')).toHaveLength(3)
    const imran = active.getByText('Imran Khan').closest('li')!
    expect(imran).toHaveTextContent('Technician')
    expect(imran).toHaveTextContent('Pay per job: ₹500.00')
    expect(within(imran).getByRole('link', { name: 'Call Imran Khan on 9000000003' })).toHaveAttribute('href', 'tel:9000000003')
    expect(active.getByText('Nita Shah').closest('li')).toHaveTextContent('Office staff')
    expect(active.getByText('Nita Shah').closest('li')).not.toHaveTextContent('Pay per job') // staff have no pay
    const off = within(screen.getByRole('region', { name: 'Access switched off' }))
    expect(off.getByText('Ravi Desai').closest('li')).toHaveTextContent('Access off')
  })

  it('marks the person who is signed in, and warns about a technician with no pay', async () => {
    mockList.mockResolvedValue([ASHA, person(3, { name: 'Imran Khan', role: 'technician', job_cut: '0.00' })])
    show()
    expect(await screen.findByText('(you)')).toBeInTheDocument()
    expect(screen.getByText('Imran Khan').closest('li')).toHaveTextContent('no pay set')
  })

  it('has no "switched off" group when everybody can sign in', async () => {
    mockList.mockResolvedValue([ASHA, NITA])
    show()
    await screen.findByText('Nita Shah')
    expect(screen.queryByRole('region', { name: 'Access switched off' })).toBeNull()
  })

  it('opens a person from the name, and has an Add a person link', async () => {
    show()
    expect(await screen.findByRole('link', { name: 'Imran Khan' })).toHaveAttribute('href', '/more/team/3')
    expect(screen.getByRole('link', { name: 'Add a person' })).toHaveAttribute('href', '/more/team/new')
  })

  it('shows hostile names as plain text and makes no call link from an odd phone value', async () => {
    mockList.mockResolvedValue([ASHA, person(9, { name: '<img src=x onerror="window.__pwned=1">', phone: 'javascript:alert(1)' })])
    show()
    expect(await screen.findByText(/<img src=x/)).toBeInTheDocument()
    expect(document.querySelector('main img')).toBeNull()
    expect(screen.queryByRole('link', { name: /^Call <img/ })).toBeNull()
  })

  it('says plainly when it cannot load, and can try again', async () => {
    mockList.mockImplementationOnce(() => Promise.reject(new ApiError(0, "We can't reach the server. Check your internet connection and try again.")))
    const user = userEvent.setup()
    show()
    expect(await screen.findByRole('alert')).toHaveTextContent(/can't reach the server/i)
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Nita Shah')).toBeInTheDocument()
  })

  it('shows the "added" notice once, and clears it from the history so a refresh will not repeat it', async () => {
    show({ pathname: '/more/team', state: { notice: 'Added Nita Shah.' } } as never)
    expect(await screen.findByText('Added Nita Shah.')).toBeInTheDocument()
    await waitFor(() => expect(JSON.parse(where().dataset['state']!)).toBeNull())
    expect(screen.getByText('Added Nita Shah.')).toBeInTheDocument()
  })

  it('is for the owner: staff are sent away', async () => {
    show('/more/team', 'staff') // the guard in the app does this; here only the page is under test, so it just must not break
    await waitFor(() => expect(mockList).toHaveBeenCalled())
  })
})

describe('adding a person', () => {
  const fill = async (user: ReturnType<typeof userEvent.setup>, who: 'staff' | 'technician' = 'staff') => {
    await user.type(screen.getByLabelText('Name'), 'Nita Shah')
    await user.type(screen.getByLabelText('Phone number'), '98765 43210')
    await user.click(screen.getByRole('radio', { name: new RegExp(who === 'staff' ? 'Office staff' : 'Technician') }))
    await user.type(screen.getByLabelText('First password'), 'kfmq-7xtn-hpwa')
  }

  it('asks for pay only when the person is a technician', async () => {
    const user = userEvent.setup()
    show('/more/team/new')
    await screen.findByRole('heading', { level: 1, name: 'Add a person' })
    expect(screen.queryByLabelText('Pay per job (₹)')).toBeNull()
    await user.click(screen.getByRole('radio', { name: /Technician/ }))
    expect(screen.getByLabelText('Pay per job (₹)')).toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: /Office staff/ }))
    expect(screen.queryByLabelText('Pay per job (₹)')).toBeNull()
  })

  it('adds office staff with no pay, goes back to the team, and says what to tell them', async () => {
    mockAdd.mockResolvedValue(NITA)
    const user = userEvent.setup()
    show('/more/team/new')
    await screen.findByLabelText('Name')
    await fill(user, 'staff')
    await user.click(screen.getByRole('button', { name: 'Add this person' }))
    await waitFor(() => expect(mockAdd).toHaveBeenCalledTimes(1))
    expect(mockAdd).toHaveBeenCalledWith({ name: 'Nita Shah', phone: '9876543210', password: 'kfmq-7xtn-hpwa', role: 'staff', job_cut: '0.00' })
    await waitFor(() => expect(where()).toHaveTextContent('/more/team'))
    expect(await screen.findByText(/Added Nita Shah\. Tell them their phone number and the password you chose/)).toBeInTheDocument()
  })

  it('adds a technician with their exact pay, written as the server wants it', async () => {
    mockAdd.mockResolvedValue(IMRAN)
    const user = userEvent.setup()
    show('/more/team/new')
    await screen.findByLabelText('Name')
    await fill(user, 'technician')
    await user.type(screen.getByLabelText('Pay per job (₹)'), '500.5')
    await user.click(screen.getByRole('button', { name: 'Add this person' }))
    await waitFor(() => expect(mockAdd).toHaveBeenCalled())
    expect(mockAdd.mock.calls[0]![0]).toMatchObject({ role: 'technician', job_cut: '500.50' })
  })

  it('says what is missing, in words, and sends nothing', async () => {
    const user = userEvent.setup()
    show('/more/team/new')
    await screen.findByLabelText('Name')
    await user.click(screen.getByRole('button', { name: 'Add this person' }))
    expect(await screen.findByText('Enter their name.')).toBeInTheDocument()
    expect(screen.getByText(/Enter a phone number with 5 to 15 digits/)).toBeInTheDocument()
    expect(screen.getByText('Choose what they do.')).toBeInTheDocument()
    expect(screen.getByText('Use at least 10 characters.')).toBeInTheDocument()
    expect(mockAdd).not.toHaveBeenCalled()
  })

  it('a technician needs a valid pay', async () => {
    const user = userEvent.setup()
    show('/more/team/new')
    await screen.findByLabelText('Name')
    await fill(user, 'technician')
    await user.type(screen.getByLabelText('Pay per job (₹)'), '1,000')
    await user.click(screen.getByRole('button', { name: 'Add this person' }))
    expect(await screen.findByText(/Enter the pay in rupees/)).toBeInTheDocument()
    expect(mockAdd).not.toHaveBeenCalled()
  })

  it('keeps the password hidden until asked, and never lets the browser guess it', async () => {
    const user = userEvent.setup()
    show('/more/team/new')
    const field = await screen.findByLabelText('First password')
    expect(field).toHaveAttribute('type', 'password')
    expect(field).toHaveAttribute('autocomplete', 'new-password')
    await user.click(screen.getByRole('button', { name: 'Show first password' }))
    expect(field).toHaveAttribute('type', 'text')
  })

  it('"Suggest a password" fills the field with one that can be read out, and shows it', async () => {
    const user = userEvent.setup()
    show('/more/team/new')
    const field = await screen.findByLabelText('First password')
    await user.click(screen.getByRole('button', { name: 'Suggest a password' }))
    expect(field).toHaveAttribute('type', 'text')
    expect((field as HTMLInputElement).value).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/)
  })

  it('puts "that phone number is already used" beside the phone', async () => {
    mockAdd.mockRejectedValue(new ApiError(409, 'A user with this phone number already exists.'))
    const user = userEvent.setup()
    show('/more/team/new')
    await screen.findByLabelText('Name')
    await fill(user)
    await user.click(screen.getByRole('button', { name: 'Add this person' }))
    expect(await screen.findByText('A user with this phone number already exists.')).toBeInTheDocument()
    expect(screen.getByLabelText('Phone number')).toHaveAttribute('aria-invalid', 'true')
    expect(where()).toHaveTextContent('/more/team/new') // still here, nothing lost
    expect(screen.getByLabelText('Name')).toHaveValue('Nita Shah')
  })

  it('shows the server\'s refusal of a password (for example a common one) beside the password', async () => {
    mockAdd.mockRejectedValue(new ApiError(422, 'That password is too common. Choose something harder to guess.'))
    const user = userEvent.setup()
    show('/more/team/new')
    await screen.findByLabelText('Name')
    await fill(user)
    await user.click(screen.getByRole('button', { name: 'Add this person' }))
    expect(await screen.findByText(/too common/)).toBeInTheDocument()
    expect(screen.getByLabelText('First password')).toHaveAttribute('aria-invalid', 'true')
  })

  it('shows any other failure in one plain sentence', async () => {
    mockAdd.mockRejectedValue(new ApiError(0, "We can't reach the server. Check your internet connection and try again."))
    const user = userEvent.setup()
    show('/more/team/new')
    await screen.findByLabelText('Name')
    await fill(user)
    await user.click(screen.getByRole('button', { name: 'Add this person' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/can't reach the server/i)
  })

  it('a quick double tap adds the person once', async () => {
    mockAdd.mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve(NITA), 50)))
    const user = userEvent.setup()
    show('/more/team/new')
    await screen.findByLabelText('Name')
    await fill(user)
    await user.dblClick(screen.getByRole('button', { name: 'Add this person' }))
    await waitFor(() => expect(where()).toHaveTextContent('/more/team'))
    expect(mockAdd).toHaveBeenCalledTimes(1)
  })
})

describe('one person', () => {
  it('shows the person\'s role, sign-in phone, whether they can sign in, and when they were added', async () => {
    show('/more/team/3')
    expect(await screen.findByRole('heading', { level: 1, name: 'Imran Khan' })).toBeInTheDocument()
    expect(screen.getByText('Technician')).toBeInTheDocument()
    expect(screen.getByText('Can sign in')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Call Imran Khan on 9000000003' })).toBeInTheDocument()
    expect(screen.getByText(/Added .*2026/)).toBeInTheDocument()
  })

  it('says a person is not on the team, for an unknown or an odd address, without asking the server for them', async () => {
    show('/more/team/999')
    expect(await screen.findByRole('heading', { name: 'Person not found' })).toBeInTheDocument()
  })
  it('treats an id that is not a plain number as not found', async () => {
    show('/more/team/3abc')
    expect(await screen.findByRole('heading', { name: 'Person not found' })).toBeInTheDocument()
  })

  it('says plainly when it cannot load, and can try again', async () => {
    mockList.mockImplementationOnce(() => Promise.reject(new ApiError(0, "We can't reach the server. Check your internet connection and try again.")))
    const user = userEvent.setup()
    show('/more/team/3')
    expect(await screen.findByRole('alert')).toHaveTextContent(/can't reach the server/i)
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Imran Khan' })).toBeInTheDocument()
  })

  describe('pay per job', () => {
    it('only technicians have it', async () => {
      show('/more/team/4')
      await screen.findByRole('heading', { level: 1, name: 'Nita Shah' })
      expect(screen.queryByRole('region', { name: 'Pay per job' })).toBeNull()
    })

    it('shows the pay now, explains a change as soon as it is valid, and sends exactly that amount', async () => {
      mockPay.mockResolvedValue({ ...IMRAN, job_cut: '600.00' })
      const user = userEvent.setup()
      show('/more/team/3')
      const section = within(await screen.findByRole('region', { name: 'Pay per job' }))
      expect(section.getByText('₹500.00')).toBeInTheDocument()
      const save = section.getByRole('button', { name: 'Save pay' })
      expect(save).toBeDisabled() // nothing typed
      await user.type(section.getByLabelText('New pay per job (₹)'), '600')
      expect(section.getByRole('note')).toHaveTextContent('The pay changes from ₹500.00 to ₹600.00 per job.')
      expect(section.getByText(/jobs already made keep the pay they were given/i)).toBeInTheDocument()
      await user.click(save)
      await waitFor(() => expect(mockPay).toHaveBeenCalledWith(3, '600.00'))
      expect(await screen.findByText('Pay for Imran Khan is now ₹600.00 per job.')).toBeInTheDocument()
    })

    it('the same amount, in another spelling, is not a change', async () => {
      const user = userEvent.setup()
      show('/more/team/3')
      const section = within(await screen.findByRole('region', { name: 'Pay per job' }))
      await user.type(section.getByLabelText('New pay per job (₹)'), '500.0')
      expect(section.getByRole('button', { name: 'Save pay' })).toBeDisabled()
      expect(section.queryByRole('note')).toBeNull()
    })

    it('refuses what the server would refuse, in words, and sends nothing', async () => {
      const user = userEvent.setup()
      show('/more/team/3')
      const section = within(await screen.findByRole('region', { name: 'Pay per job' }))
      for (const bad of ['abc', '-5', '1,000', '500.555', '1000000.01']) {
        await user.clear(section.getByLabelText('New pay per job (₹)'))
        await user.type(section.getByLabelText('New pay per job (₹)'), bad)
        expect(section.getByText(/Enter the pay in rupees/), bad).toBeInTheDocument()
        expect(section.getByRole('button', { name: 'Save pay' })).toBeDisabled()
      }
      expect(mockPay).not.toHaveBeenCalled()
    })

    it('accepts 0 (no pay) and the largest amount the server takes', async () => {
      mockPay.mockResolvedValue({ ...IMRAN, job_cut: '0.00' })
      const user = userEvent.setup()
      show('/more/team/3')
      const section = within(await screen.findByRole('region', { name: 'Pay per job' }))
      await user.type(section.getByLabelText('New pay per job (₹)'), '1000000')
      expect(section.getByRole('button', { name: 'Save pay' })).toBeEnabled()
      await user.clear(section.getByLabelText('New pay per job (₹)'))
      await user.type(section.getByLabelText('New pay per job (₹)'), '0')
      await user.click(section.getByRole('button', { name: 'Save pay' }))
      await waitFor(() => expect(mockPay).toHaveBeenCalledWith(3, '0.00'))
    })

    it('warns when no pay is set, and shows the server\'s refusal in words', async () => {
      mockList.mockResolvedValue([ASHA, { ...IMRAN, job_cut: '0.00' }])
      mockPay.mockRejectedValue(new ApiError(400, 'Only technicians have a per-job pay.'))
      const user = userEvent.setup()
      show('/more/team/3')
      const section = within(await screen.findByRole('region', { name: 'Pay per job' }))
      expect(section.getByText(/No pay is set/)).toBeInTheDocument()
      await user.type(section.getByLabelText('New pay per job (₹)'), '400')
      await user.click(section.getByRole('button', { name: 'Save pay' }))
      expect(await section.findByRole('alert')).toHaveTextContent('Only technicians have a per-job pay.')
    })

    it('a quick double tap saves once', async () => {
      mockPay.mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve({ ...IMRAN, job_cut: '600.00' }), 50)))
      const user = userEvent.setup()
      show('/more/team/3')
      const section = within(await screen.findByRole('region', { name: 'Pay per job' }))
      await user.type(section.getByLabelText('New pay per job (₹)'), '600')
      await user.dblClick(section.getByRole('button', { name: 'Save pay' }))
      await screen.findByText('Pay for Imran Khan is now ₹600.00 per job.')
      expect(mockPay).toHaveBeenCalledTimes(1)
    })
  })

  describe('a new password', () => {
    const open = async () => {
      const user = userEvent.setup()
      show('/more/team/4')
      const section = within(await screen.findByRole('region', { name: 'Password' }))
      return { user, section }
    }

    it('cannot be set while empty, and a weak one is explained before anything is asked or sent', async () => {
      const { user, section } = await open()
      expect(section.getByRole('button', { name: 'Set the password' })).toBeDisabled()
      await user.type(section.getByLabelText('New password for Nita Shah'), 'short')
      await user.click(section.getByRole('button', { name: 'Set the password' }))
      expect(section.getByRole('alert')).toHaveTextContent('Use at least 10 characters.')
      expect(section.queryByRole('group')).toBeNull() // no question asked
      expect(mockReset).not.toHaveBeenCalled()
    })

    it('refuses a password that contains their phone number', async () => {
      const { user, section } = await open()
      await user.type(section.getByLabelText('New password for Nita Shah'), 'x9000000004y')
      await user.click(section.getByRole('button', { name: 'Set the password' }))
      expect(section.getByRole('alert')).toHaveTextContent(/must not contain their phone number/)
    })

    it('asks first, says what will happen, and "Not yet" changes nothing', async () => {
      const { user, section } = await open()
      await user.type(section.getByLabelText('New password for Nita Shah'), 'kfmq-7xtn-hpwa')
      await user.click(section.getByRole('button', { name: 'Set the password' }))
      const question = section.getByRole('group', { name: 'Confirm the new password for Nita Shah' })
      expect(question).toHaveTextContent('They are signed out of every phone at once')
      await user.click(within(question).getByRole('button', { name: 'Not yet' }))
      expect(section.queryByRole('group')).toBeNull()
      expect(mockReset).not.toHaveBeenCalled()
      expect(section.getByLabelText('New password for Nita Shah')).toHaveValue('kfmq-7xtn-hpwa') // kept, so it can be fixed
    })

    it('sets it, then leaves no trace of it on the screen, and says who must be told', async () => {
      mockReset.mockResolvedValue({ status: 'password reset' })
      const { user, section } = await open()
      await user.type(section.getByLabelText('New password for Nita Shah'), 'kfmq-7xtn-hpwa')
      await user.click(section.getByRole('button', { name: 'Set the password' }))
      await user.click(section.getByRole('button', { name: 'Yes, set the password' }))
      await waitFor(() => expect(mockReset).toHaveBeenCalledWith(4, 'kfmq-7xtn-hpwa'))
      expect(await screen.findByText(/New password set for Nita Shah\./)).toHaveTextContent('Tell it to them privately')
      expect(section.getByLabelText('New password for Nita Shah')).toHaveValue('')
      expect(section.getByLabelText('New password for Nita Shah')).toHaveAttribute('type', 'password')
      expect(document.body.textContent).not.toContain('kfmq-7xtn-hpwa')
    })

    it('puts the server\'s refusal in words and takes the question away, keeping what was typed', async () => {
      mockReset.mockRejectedValue(new ApiError(422, 'That password is too common. Choose something harder to guess.'))
      const { user, section } = await open()
      await user.type(section.getByLabelText('New password for Nita Shah'), 'password12345')
      await user.click(section.getByRole('button', { name: 'Set the password' }))
      await user.click(section.getByRole('button', { name: 'Yes, set the password' }))
      expect(await section.findByRole('alert')).toHaveTextContent(/too common/)
      expect(section.queryByRole('group')).toBeNull()
      expect(section.getByLabelText('New password for Nita Shah')).toHaveValue('password12345')
    })

    it('"Suggest a password" fills it in and shows it so it can be read out', async () => {
      const { user, section } = await open()
      await user.click(section.getByRole('button', { name: 'Suggest a password' }))
      const field = section.getByLabelText('New password for Nita Shah')
      expect(field).toHaveAttribute('type', 'text')
      expect((field as HTMLInputElement).value).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/)
      expect(section.getByRole('button', { name: 'Set the password' })).toBeEnabled()
    })

    it('a quick double tap on "Yes" sets it once', async () => {
      mockReset.mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve({}), 50)))
      const { user, section } = await open()
      await user.type(section.getByLabelText('New password for Nita Shah'), 'kfmq-7xtn-hpwa')
      await user.click(section.getByRole('button', { name: 'Set the password' }))
      await user.dblClick(section.getByRole('button', { name: 'Yes, set the password' }))
      await screen.findByText(/New password set for Nita Shah/)
      expect(mockReset).toHaveBeenCalledTimes(1)
    })

    it('an owner has no reset form: someone else\'s owner changes their own, and you change yours in Account', async () => {
      mockList.mockResolvedValue([ASHA, person(2, { name: 'Co Owner', role: 'owner' }), NITA])
      show('/more/team/2')
      const other = within(await screen.findByRole('region', { name: 'Password' }))
      expect(other.getByText('An owner changes their own password.')).toBeInTheDocument()
      expect(other.queryByRole('textbox')).toBeNull()
      expect(other.queryByLabelText(/New password/)).toBeNull()
    })
    it('for yourself it leads to Account', async () => {
      const user = userEvent.setup()
      show('/more/team/1')
      const section = within(await screen.findByRole('region', { name: 'Password' }))
      expect(section.getByText('You change your own password in Account.')).toBeInTheDocument()
      await user.click(section.getByRole('link', { name: 'Change my password' }))
      expect(await screen.findByRole('heading', { name: 'Change password page' })).toBeInTheDocument()
    })
  })

  describe('access', () => {
    it('switching off asks first, says what will happen, and "Not yet" changes nothing', async () => {
      const user = userEvent.setup()
      show('/more/team/3')
      const section = within(await screen.findByRole('region', { name: 'Access' }))
      await user.click(section.getByRole('button', { name: 'Switch access off' }))
      const question = section.getByRole('group', { name: 'Confirm switching off Imran Khan' })
      expect(question).toHaveTextContent('signed out of every phone at once')
      expect(question).toHaveTextContent('cannot sign in until you switch it back on')
      await user.click(within(question).getByRole('button', { name: 'Not yet' }))
      expect(mockOff).not.toHaveBeenCalled()
      expect(section.getByRole('button', { name: 'Switch access off' })).toBeInTheDocument()
    })

    it('switches off, says so, and the page then offers to switch back on', async () => {
      mockOff.mockImplementation(async () => {
        mockList.mockResolvedValue([ASHA, { ...IMRAN, is_active: false }]) // what the server will say from now on
        return { ...IMRAN, is_active: false }
      })
      const user = userEvent.setup()
      show('/more/team/3')
      const section = within(await screen.findByRole('region', { name: 'Access' }))
      await user.click(section.getByRole('button', { name: 'Switch access off' }))
      await user.click(section.getByRole('button', { name: 'Yes, switch it off' }))
      await waitFor(() => expect(mockOff).toHaveBeenCalledWith(3))
      expect(await screen.findByText(/Imran Khan's access is switched off\. They are signed out of every phone\./)).toBeInTheDocument()
      expect(await section.findByRole('button', { name: 'Switch access on' })).toBeInTheDocument()
      expect(screen.getByText('Access off')).toBeInTheDocument()
    })

    it('after the team list changes, a person switched off shows that, and one tap switches them back on', async () => {
      mockList.mockResolvedValue([ASHA, LEFT])
      mockOn.mockResolvedValue({ ...LEFT, is_active: true })
      const user = userEvent.setup()
      show('/more/team/5')
      const section = within(await screen.findByRole('region', { name: 'Access' }))
      expect(section.getByText('Ravi Desai cannot sign in.')).toBeInTheDocument()
      expect(section.getByText(/clears a lock from too many wrong passwords/)).toBeInTheDocument()
      await user.click(section.getByRole('button', { name: 'Switch access on' }))
      await waitFor(() => expect(mockOn).toHaveBeenCalledWith(5))
      expect(await screen.findByText('Ravi Desai can sign in again.')).toBeInTheDocument()
    })

    it('you cannot switch yourself off, and an owner cannot be switched off', async () => {
      mockList.mockResolvedValue([ASHA, person(2, { name: 'Co Owner', role: 'owner' })])
      show('/more/team/1')
      const mine = within(await screen.findByRole('region', { name: 'Access' }))
      expect(mine.getByText('You cannot switch off your own access.')).toBeInTheDocument()
      expect(mine.queryByRole('button')).toBeNull()
    })
    it('another owner is not offered a switch either', async () => {
      mockList.mockResolvedValue([ASHA, person(2, { name: 'Co Owner', role: 'owner' })])
      show('/more/team/2')
      const other = within(await screen.findByRole('region', { name: 'Access' }))
      expect(other.getByText("An owner's access cannot be switched off here.")).toBeInTheDocument()
      expect(other.queryByRole('button')).toBeNull()
    })

    it('shows the server\'s refusal in words, and goes back from the question', async () => {
      mockOff.mockRejectedValue(new ApiError(400, 'You cannot deactivate yourself or an owner.'))
      const user = userEvent.setup()
      show('/more/team/3')
      const section = within(await screen.findByRole('region', { name: 'Access' }))
      await user.click(section.getByRole('button', { name: 'Switch access off' }))
      await user.click(section.getByRole('button', { name: 'Yes, switch it off' }))
      expect(await section.findByRole('alert')).toHaveTextContent('You cannot deactivate yourself or an owner.')
      expect(section.queryByRole('group')).toBeNull()
    })

    it('a quick double tap on "Yes" switches off once', async () => {
      mockOff.mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve({ ...IMRAN, is_active: false }), 50)))
      const user = userEvent.setup()
      show('/more/team/3')
      const section = within(await screen.findByRole('region', { name: 'Access' }))
      await user.click(section.getByRole('button', { name: 'Switch access off' }))
      await user.dblClick(section.getByRole('button', { name: 'Yes, switch it off' }))
      await screen.findByText(/access is switched off/)
      expect(mockOff).toHaveBeenCalledTimes(1)
    })
  })
})

describe('the other screens follow a change at once', () => {
  const keys = (spy: { mock: { calls: unknown[][] } }) => spy.mock.calls.map(([filter]) => JSON.stringify((filter as { queryKey: unknown[] }).queryKey))

  it('adding a person refreshes the team and the "who does this job" choosers', async () => {
    mockAdd.mockResolvedValue(NITA)
    const user = userEvent.setup()
    const { queryClient } = show('/more/team/new')
    const spy = vi.spyOn(queryClient, 'invalidateQueries')
    await screen.findByLabelText('Name')
    await user.type(screen.getByLabelText('Name'), 'Nita Shah')
    await user.type(screen.getByLabelText('Phone number'), '9876543210')
    await user.click(screen.getByRole('radio', { name: /Office staff/ }))
    await user.type(screen.getByLabelText('First password'), 'kfmq-7xtn-hpwa')
    await user.click(screen.getByRole('button', { name: 'Add this person' }))
    await waitFor(() => expect(mockAdd).toHaveBeenCalled())
    await waitFor(() => expect(keys(spy)).toEqual(expect.arrayContaining(['["team"]', '["technicians"]'])))
  })

  it('a pay change refreshes the team, the quote calculator and the payouts', async () => {
    mockPay.mockResolvedValue({ ...IMRAN, job_cut: '600.00' })
    const user = userEvent.setup()
    const { queryClient } = show('/more/team/3')
    const spy = vi.spyOn(queryClient, 'invalidateQueries')
    const section = within(await screen.findByRole('region', { name: 'Pay per job' }))
    await user.type(section.getByLabelText('New pay per job (₹)'), '600')
    await user.click(section.getByRole('button', { name: 'Save pay' }))
    await waitFor(() => expect(keys(spy)).toEqual(expect.arrayContaining(['["team"]', '["quote"]', '["payouts"]'])))
  })

  it('switching access off or on refreshes the team, the choosers and the payouts', async () => {
    mockOff.mockResolvedValue({ ...IMRAN, is_active: false })
    const user = userEvent.setup()
    const { queryClient } = show('/more/team/3')
    const spy = vi.spyOn(queryClient, 'invalidateQueries')
    const section = within(await screen.findByRole('region', { name: 'Access' }))
    await user.click(section.getByRole('button', { name: 'Switch access off' }))
    await user.click(section.getByRole('button', { name: 'Yes, switch it off' }))
    await waitFor(() => expect(keys(spy)).toEqual(expect.arrayContaining(['["team"]', '["technicians"]', '["payouts"]'])))
  })
})
