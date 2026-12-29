import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import GroupViewPage from '../pages/GroupViewPage'
import LoginPage from '../pages/LoginPage'

function renderPage(inviteCode = 'ABC123') {
  return render(
    <MemoryRouter initialEntries={[`/view/${inviteCode}`]}>
      <Routes>
        <Route path="/view/:inviteCode" element={<GroupViewPage />} />
        <Route path="/groups/:groupId" element={<p>Group page</p>} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/join/:inviteCode" element={<p>Back at the invite</p>} />
        <Route path="/" element={<p>Home</p>} />
      </Routes>
    </MemoryRouter>
  )
}

const baseGroup = { id: 1, name: 'Trip to Spain', invite_code: 'ABC123' }
const baseUsers = [
  { id: 1, name: 'Alice' },
  { id: 2, name: 'Bob' },
]

function mockInviteView({ group = baseGroup, groupOk = true, users = [], expenses = [], settlements = [] } = {}) {
  global.fetch = vi.fn().mockResolvedValue({
    ok: groupOk,
    json: () => Promise.resolve({ group, users, expenses, settlements }),
  })
}

beforeEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('GroupViewPage', () => {
  it('shows a loading state initially', () => {
    global.fetch = vi.fn(() => new Promise(() => {})) // never resolves
    renderPage()
    expect(screen.getByText(/loading group/i)).toBeInTheDocument()
  })

  it('shows group name and invite code once loaded', async () => {
    mockInviteView()
    renderPage()
    expect(await screen.findByText('Trip to Spain')).toBeInTheDocument()
    expect(screen.getByText('ABC123')).toBeInTheDocument()
  })

  it('shows an error message when the invite code is invalid', async () => {
    mockInviteView({ groupOk: false })
    renderPage()
    expect(await screen.findByText('Group not found')).toBeInTheDocument()
  })

  it('shows an error message when a network request throws', async () => {
    global.fetch = vi.fn().mockRejectedValue(new Error('network down'))
    renderPage()
    expect(await screen.findByText('network down')).toBeInTheDocument()
  })

  it('shows an empty state when there are no members', async () => {
    mockInviteView({ users: [] })
    renderPage()
    await screen.findByText('Trip to Spain')
    expect(screen.getByText('No members yet.')).toBeInTheDocument()
  })

  it('lists members with their avatar initial', async () => {
    mockInviteView({ users: baseUsers })
    renderPage()
    expect(await screen.findByText('Alice')).toBeInTheDocument()
    expect(screen.getByText('Bob')).toBeInTheDocument()
    // avatar initials
    expect(screen.getByText('A')).toBeInTheDocument()
    expect(screen.getByText('B')).toBeInTheDocument()
  })

  it('shows an empty state when there are no expenses', async () => {
    mockInviteView({ users: baseUsers, expenses: [] })
    renderPage()
    await screen.findByText('Trip to Spain')
    expect(screen.getByText('No expenses yet.')).toBeInTheDocument()
  })

  it('lists expenses with payer name and per-person share', async () => {
    mockInviteView({
      users: baseUsers,
      expenses: [{ id: 10, title: 'Dinner', amount: 100, paid_by: 1, splits: [{ user_id: 1, amount: '50.00' }, { user_id: 2, amount: '50.00' }] }],
    })
    renderPage()

    expect(await screen.findByText(/Dinner/)).toBeInTheDocument()
    expect(screen.getByText(/€100/)).toBeInTheDocument()
    expect(screen.getByText(/paid by Alice/)).toBeInTheDocument()
    expect(screen.getByText(/€50\.00 per person/)).toBeInTheDocument()
  })

  it('shows "unknown" as payer when the paying user cannot be found', async () => {
    mockInviteView({
      users: baseUsers,
      expenses: [{ id: 11, title: 'Taxi', amount: 20, paid_by: 999 }],
    })
    renderPage()

    expect(await screen.findByText(/Taxi/)).toBeInTheDocument()
    expect(screen.getByText(/paid by unknown/)).toBeInTheDocument()
  })

  it('does not claim everyone is settled up when there are no expenses', async () => {
    mockInviteView({ users: baseUsers })
    renderPage()
    expect(await screen.findByText(/nobody owes anything/i)).toBeInTheDocument()
    expect(screen.queryByText(/settled up/i)).not.toBeInTheDocument()
  })

  it('shows "settled up" message when there are expenses and no settlements', async () => {
    mockInviteView({ users: baseUsers, expenses: [{ id: 1, title: 'Taxi', amount: 20, paid_by: 1 }], settlements: [] })
    renderPage()
    expect(await screen.findByText(/everyone is settled up/i)).toBeInTheDocument()
  })

  it('lists settlements with amounts', async () => {
    mockInviteView({
      users: baseUsers,
      settlements: [{ from: 'Bob', to: 'Alice', amount: 45 }],
    })
    renderPage()

    expect(await screen.findByText(/owes/)).toBeInTheDocument()
    expect(screen.getByText(/€45\.00/)).toBeInTheDocument()
  })

  it('shows a "Pay via Revolut" link when a settlement has a revolut_link', async () => {
    mockInviteView({
      users: baseUsers,
      settlements: [{ from: 'Bob', to: 'Alice', amount: 45, revolut_link: 'https://revolut.me/alice' }],
    })
    renderPage()

    const link = await screen.findByRole('link', { name: /pay via revolut/i })
    expect(link).toHaveAttribute('href', 'https://revolut.me/alice')
  })

  it('does not show a "Pay via Revolut" link when there is none', async () => {
    mockInviteView({
      users: baseUsers,
      settlements: [{ from: 'Bob', to: 'Alice', amount: 45 }],
    })
    renderPage()

    await screen.findByText(/owes/)
    expect(screen.queryByRole('link', { name: /pay via revolut/i })).not.toBeInTheDocument()
  })

  it('joins with the token and opens the group', async () => {
    localStorage.setItem('splitit_token', 'fake-token')
    mockInviteView()
    const user = userEvent.setup()
    renderPage()
    const button = await screen.findByRole('button', { name: /join to edit/i })
    global.fetch.mockResolvedValueOnce({ ok: true, status: 200, json: () => Promise.resolve(baseGroup) })
    await user.click(button)

    expect(await screen.findByText('Group page')).toBeInTheDocument()
    const [url, options] = global.fetch.mock.calls.at(-1)
    expect(url).toBe('/api/groups/invite/ABC123/join')
    expect(options.method).toBe('POST')
    expect(options.headers.Authorization).toBe('Bearer fake-token')
  })

  it('stays on the page with a message when the login has expired', async () => {
    localStorage.setItem('splitit_token', 'old-token')
    mockInviteView()
    const user = userEvent.setup()
    renderPage()
    const button = await screen.findByRole('button', { name: /join to edit/i })
    global.fetch.mockResolvedValueOnce({ ok: false, status: 401, json: () => Promise.resolve({}) })
    await user.click(button)

    expect(await screen.findByText(/please log in again/i)).toBeInTheDocument()
    expect(button).toBeEnabled()
  })

  it('returns to the invite after logging in', async () => {
    mockInviteView()
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('link', { name: /log in to join/i }))
    await user.type(screen.getByPlaceholderText('you@example.com'), 'a@test.com')
    await user.type(screen.getByPlaceholderText('••••••••'), 'password1')
    global.fetch.mockResolvedValueOnce({ ok: true, json: () => Promise.resolve({ token: 'new-token' }) })
    await user.click(screen.getByRole('button', { name: /sign in/i }))

    expect(await screen.findByText('Back at the invite')).toBeInTheDocument()
  })
})
