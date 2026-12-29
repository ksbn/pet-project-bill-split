import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import GroupPage from '../pages/GroupPage'
import {
  getGroup,
  getGroupUsers,
  addUserToGroup,
  addExpense,
  getExpenses,
  getSettlements,
  recalculateSplits,
  deleteExpense,
  confirmSettlement,
  getConfirmedSettlements,
  undoSettlement,
  getDonations,
} from '../services/api'
import { getToken } from '../services/token'

vi.mock('../services/api', () => ({
  getGroup: vi.fn(),
  getGroupUsers: vi.fn(),
  addUserToGroup: vi.fn(),
  addExpense: vi.fn(),
  getExpenses: vi.fn(),
  getSettlements: vi.fn(),
  recalculateSplits: vi.fn(),
  deleteExpense: vi.fn(),
  confirmSettlement: vi.fn(),
  getConfirmedSettlements: vi.fn(),
  undoSettlement: vi.fn(),
  getDonations: vi.fn(),
}))

vi.mock('../services/token', () => ({
  getToken: vi.fn(),
}))

const mockNavigate = vi.fn()
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom')
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  }
})

const baseGroup = { id: '1', name: 'Trip to Spain', invite_code: 'ABC123' }
const baseUsers = [
  { id: 1, name: 'Alice', email: 'alice@test.com' },
  { id: 2, name: 'Bob', email: '' },
]

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/groups/1']}>
      <Routes>
        <Route path="/groups/:groupId" element={<GroupPage />} />
      </Routes>
    </MemoryRouter>
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  getToken.mockReturnValue('fake-token')
  getGroup.mockResolvedValue(baseGroup)
  getGroupUsers.mockResolvedValue(baseUsers)
  getExpenses.mockResolvedValue([])
  getSettlements.mockResolvedValue([])
  getConfirmedSettlements.mockResolvedValue([])
  getDonations.mockResolvedValue([])
})

describe('GroupPage — auth guard', () => {
  it('redirects to /login when there is no token', async () => {
    getToken.mockReturnValue(null)
    renderPage()
    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith('/login')
    })
  })
})

describe('GroupPage — loading group data', () => {
  it('shows the group name and invite code once loaded', async () => {
    renderPage()
    expect(await screen.findByText('Trip to Spain')).toBeInTheDocument()
    expect(screen.getByText('ABC123')).toBeInTheDocument()
  })

  it('shows an error message when the group fails to load', async () => {
    getGroup.mockRejectedValue(new Error('not found'))
    renderPage()
    expect(await screen.findByText('Could not load group.')).toBeInTheDocument()
  })

  it('lists members once loaded', async () => {
    renderPage()
    expect(await screen.findByText('Alice', { selector: 'div' })).toBeInTheDocument()
    expect(screen.getByText('Bob', { selector: 'div' })).toBeInTheDocument()
    expect(screen.getByText('alice@test.com')).toBeInTheDocument()
  })
})

describe('GroupPage — add member', () => {
  it('adds a member and clears the form on success', async () => {
    addUserToGroup.mockResolvedValue({ id: 3, name: 'Carol', email: 'carol@test.com' })
    const user = userEvent.setup()
    renderPage()

    await screen.findByText('Trip to Spain')
    await user.type(screen.getByPlaceholderText('e.g. Alice'), 'Carol')
    await user.type(screen.getByPlaceholderText('e.g. alice@example.com'), 'carol@test.com')
    await user.click(screen.getByRole('button', { name: /add member/i }))

    await waitFor(() => {
      expect(addUserToGroup).toHaveBeenCalledWith('1', {
        name: 'Carol',
        email: 'carol@test.com',
        revolut_link: null,
      })
    })
    expect(await screen.findByText('Carol', { selector: 'div' })).toBeInTheDocument()
    expect(screen.getByPlaceholderText('e.g. Alice')).toHaveValue('')
  })

  it('explains and does not call the API for a payment link that is not Revolut', async () => {
    const user = userEvent.setup()
    renderPage()

    await screen.findByText('Trip to Spain')
    await user.type(screen.getByPlaceholderText('e.g. Alice'), 'Carol')
    await user.type(screen.getByPlaceholderText(/revolut\.me/), 'https://evil.example/pay')
    await user.click(screen.getByRole('button', { name: /add member/i }))

    expect(await screen.findByText(/must look like https:\/\/revolut\.me/)).toBeInTheDocument()
    expect(addUserToGroup).not.toHaveBeenCalled()
  })

  it('shows a validation error and does not call the API for an invalid email', async () => {
    const user = userEvent.setup()
    renderPage()

    await screen.findByText('Trip to Spain')
    await user.type(screen.getByPlaceholderText('e.g. Alice'), 'Carol')
    await user.type(screen.getByPlaceholderText('e.g. alice@example.com'), 'notanemail')
    await user.click(screen.getByRole('button', { name: /add member/i }))

    expect(addUserToGroup).not.toHaveBeenCalled()
  })

  it('shows an error if adding the member fails', async () => {
    addUserToGroup.mockRejectedValue(new Error('failed'))
    const user = userEvent.setup()
    renderPage()

    await screen.findByText('Trip to Spain')
    await user.type(screen.getByPlaceholderText('e.g. Alice'), 'Carol')
    await user.click(screen.getByRole('button', { name: /add member/i }))

    expect(await screen.findByText('Could not add user. Please try again.')).toBeInTheDocument()
  })
})

describe('GroupPage — add expense', () => {
  it('adds an expense with an even split and refreshes settlements', async () => {
    addExpense.mockResolvedValue({ id: 10, title: 'Dinner', amount: 90, paid_by: 1 })
    getSettlements.mockResolvedValueOnce([]) // initial load
    getSettlements.mockResolvedValueOnce([{ from: 'Bob', to: 'Alice', amount: 45 }]) // after add
    const user = userEvent.setup()
    renderPage()

    await screen.findByText('Trip to Spain')
    await user.type(screen.getByPlaceholderText('e.g. Dinner'), 'Dinner')
    await user.type(screen.getByPlaceholderText('e.g. 90'), '90')
    await user.selectOptions(screen.getAllByRole('combobox')[0], '1')
    await user.click(screen.getByRole('button', { name: /add expense/i }))

    await waitFor(() => {
      expect(addExpense).toHaveBeenCalledWith('1', {
        title: 'Dinner',
        amount: 90,
        paid_by: 1,
        splits: null,
      })
    })
    expect(await screen.findByText(/Dinner/)).toBeInTheDocument()
  })

  it('requires a title, amount, and payer before submitting', async () => {
    const user = userEvent.setup()
    renderPage()

    await screen.findByText('Trip to Spain')
    await user.click(screen.getByRole('button', { name: /add expense/i }))

    expect(addExpense).not.toHaveBeenCalled()
    expect(await screen.findByText('Title is required')).toBeInTheDocument()
  })

  it('rejects custom splits that do not add up to the total amount', async () => {
    const user = userEvent.setup()
    renderPage()

    await screen.findByText('Trip to Spain')
    await user.type(screen.getByPlaceholderText('e.g. Dinner'), 'Dinner')
    await user.type(screen.getByPlaceholderText('e.g. 90'), '90')
    await user.selectOptions(screen.getAllByRole('combobox')[0], '1')
    await user.click(screen.getByText('Custom'))

    const splitInputs = screen.getAllByPlaceholderText('0')
    await user.type(splitInputs[0], '40')
    await user.type(splitInputs[1], '40')
    await user.click(screen.getByRole('button', { name: /add expense/i }))

    expect(addExpense).not.toHaveBeenCalled()
    expect(await screen.findByText(/current total/i)).toBeInTheDocument()
  })

  it('deletes an expense after confirmation', async () => {
    getExpenses.mockResolvedValue([{ id: 5, title: 'Taxi', amount: 20, paid_by: 1 }])
    deleteExpense.mockResolvedValue({})
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const user = userEvent.setup()
    renderPage()

    expect(await screen.findByText(/Taxi/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /delete/i }))

    await waitFor(() => {
      expect(deleteExpense).toHaveBeenCalledWith('1', 5)
    })
    await waitFor(() => {
      expect(screen.queryByText(/Taxi/)).not.toBeInTheDocument()
    })
  })

  it('does not delete an expense if the user cancels the confirmation', async () => {
    getExpenses.mockResolvedValue([{ id: 5, title: 'Taxi', amount: 20, paid_by: 1 }])
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    const user = userEvent.setup()
    renderPage()

    expect(await screen.findByText(/Taxi/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /delete/i }))

    expect(deleteExpense).not.toHaveBeenCalled()
    expect(screen.getByText(/Taxi/)).toBeInTheDocument()
  })
})

describe('GroupPage — settlements', () => {
  const debt = { from: 'Bob', from_user_id: 2, to: 'Alice', to_user_id: 1, amount: '45.00' }
  const payment = { id: 7, from_name: 'Bob', from_user_id: 2, to_name: 'Alice', to_user_id: 1, amount: '45.00', confirmed_at: '2026-12-29T12:00:00Z' }
  const taxi = { id: 5, title: 'Taxi', amount: '90.00', paid_by: 1, splits: [{ user_id: 1, amount: '45.00' }, { user_id: 2, amount: '45.00' }] }

  it('says everyone is settled up only when there are expenses', async () => {
    getExpenses.mockResolvedValue([taxi])
    renderPage()
    expect(await screen.findByText(/everyone is settled up/i)).toBeInTheDocument()
  })

  it('does not say it for a group without expenses', async () => {
    renderPage()
    expect(await screen.findByText(/nobody owes anything/i)).toBeInTheDocument()
    expect(screen.queryByText(/settled up/i)).not.toBeInTheDocument()
  })

  it('does not say it while the data is loading', async () => {
    getExpenses.mockReturnValue(new Promise(() => {}))
    renderPage()
    expect(await screen.findByText(/loading balances/i)).toBeInTheDocument()
    expect(screen.queryByText(/settled up|nobody owes/i)).not.toBeInTheDocument()
  })

  it('warns when the balances could not be updated after a new expense', async () => {
    addExpense.mockResolvedValue(taxi)
    getSettlements.mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('offline'))
    const user = userEvent.setup()
    renderPage()
    await screen.findByText(/nobody owes anything/i)
    await user.type(screen.getByPlaceholderText('e.g. Dinner'), 'Taxi')
    await user.type(screen.getByPlaceholderText('e.g. 90'), '90')
    await user.selectOptions(screen.getAllByRole('combobox')[0], '1')
    await user.click(screen.getByRole('button', { name: /add expense/i }))

    expect(await screen.findByText(/could not update the balances/i)).toBeInTheDocument()
    expect(screen.queryByText(/settled up/i)).not.toBeInTheDocument()
  })

  it('marks a debt as paid, then lists the payment instead of the debt', async () => {
    getExpenses.mockResolvedValue([taxi])
    getSettlements.mockResolvedValueOnce([debt]).mockResolvedValue([])
    getConfirmedSettlements.mockResolvedValueOnce([]).mockResolvedValue([payment])
    confirmSettlement.mockResolvedValue(payment)
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: /mark as paid/i }))

    expect(confirmSettlement).toHaveBeenCalledWith('1', 2, 1, '45.00')
    expect(await screen.findByText(/Bob paid Alice €45\.00/)).toBeInTheDocument()
    expect(screen.getByText('29/12/2026')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /mark as paid/i })).not.toBeInTheDocument()
  })

  it('explains why a payment was refused and loads the current debts', async () => {
    getSettlements.mockResolvedValue([debt])
    confirmSettlement.mockRejectedValue(new Error('already paid'))
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => {})
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: /mark as paid/i }))

    await waitFor(() => expect(alert).toHaveBeenCalledWith('already paid'))
    await waitFor(() => expect(getSettlements).toHaveBeenCalledTimes(2))
  })

  it('undoes a payment marked by mistake', async () => {
    getConfirmedSettlements.mockResolvedValueOnce([payment]).mockResolvedValue([])
    getSettlements.mockResolvedValueOnce([]).mockResolvedValue([debt])
    undoSettlement.mockResolvedValue({})
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Undo' }))

    expect(undoSettlement).toHaveBeenCalledWith('1', 7)
    expect(await screen.findByRole('button', { name: /mark as paid/i })).toBeInTheDocument()
  })

  it('says when an old payment is not counted', async () => {
    getConfirmedSettlements.mockResolvedValue([{ ...payment, from_user_id: null }])
    renderPage()
    expect(await screen.findByText(/not counted in the balances/i)).toBeInTheDocument()
  })

  it.each([[true, 1], [false, 0]])('asks before recalculating (answer: %s)', async (answer, calls) => {
    recalculateSplits.mockResolvedValue({})
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(answer)
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('Trip to Spain')
    await user.click(screen.getByRole('button', { name: /recalculate splits/i }))

    expect(confirm).toHaveBeenCalledWith(expect.stringMatching(/custom splits stay/i))
    expect(recalculateSplits).toHaveBeenCalledTimes(calls)
  })
})
