import { pool } from '../db/pool.js'
import { InputError } from '../utils/errors.js'
import { revolutLink } from '../utils/links.js'
import { positiveCents } from '../utils/money.js'

// Database amounts to whole cents, so sums stay exact
const cents = (amount) => Math.round(Number(amount) * 100)

export async function getSettlements(group_id, db = pool) {
  const { rows: users } = await db.query(
    'SELECT id, name, revolut_link FROM users WHERE group_id = $1 ORDER BY id',
    [group_id]
  )

  const { rows: expenses } = await db.query(
    'SELECT id, paid_by, amount FROM expenses WHERE group_id = $1',
    [group_id]
  )

  const { rows: splits } = await db.query(
    `SELECT es.user_id, es.amount 
     FROM expense_splits es
     JOIN expenses e ON e.id = es.expense_id
     WHERE e.group_id = $1`,
    [group_id]
  )

  const { rows: payments } = await db.query(
    `SELECT from_user_id, to_user_id, amount FROM settlement_confirmations
     WHERE group_id = $1 AND from_user_id IS NOT NULL AND to_user_id IS NOT NULL`,
    [group_id]
  )

  // Calculate balance for each user, in cents
  // positive = they are owed money, negative = they owe money
  const balances = new Map(users.map((u) => [u.id, 0]))
  const change = (user_id, by) => {
    if (balances.has(user_id)) balances.set(user_id, balances.get(user_id) + by)
  }

  for (const expense of expenses) change(expense.paid_by, cents(expense.amount))
  for (const split of splits) change(split.user_id, -cents(split.amount))
  for (const payment of payments) {
    change(payment.from_user_id, cents(payment.amount))
    change(payment.to_user_id, -cents(payment.amount))
  }

  // One cent is ignored: custom shares may add up to a cent less than the expense
  const debtors = []
  const creditors = []
  for (const user of users) {
    const balance = balances.get(user.id)
    if (balance < -1) debtors.push({ ...user, amount: -balance })
    if (balance > 1) creditors.push({ ...user, amount: balance })
  }

  const settlements = []
  let i = 0, j = 0

  while (i < debtors.length && j < creditors.length) {
    const debtor = debtors[i]
    const creditor = creditors[j]
    const amount = Math.min(debtor.amount, creditor.amount)

    settlements.push({
      from: debtor.name,
      from_user_id: debtor.id,
      to: creditor.name,
      to_user_id: creditor.id,
      amount: (amount / 100).toFixed(2),
      // Checked again here because older rows were saved without a check
      revolut_link: revolutLink(creditor.revolut_link),
    })

    debtor.amount -= amount
    creditor.amount -= amount

    if (debtor.amount <= 1) i++
    if (creditor.amount <= 1) j++
  }

  return settlements
}

// Saves a payment only while exactly that debt is open. Both people may press "Mark as paid",
// or one person twice, and the payment must still count once.
export async function confirmSettlement(group_id, from_user_id, to_user_id, amount) {
  const amountCents = positiveCents(amount)
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    // Other confirmations and new expenses in this group wait until this one is saved
    await client.query('SELECT 1 FROM groups WHERE id = $1 FOR UPDATE', [group_id])

    const open = (await getSettlements(group_id, client)).find(
      (s) => s.from_user_id === from_user_id && s.to_user_id === to_user_id && cents(s.amount) === amountCents
    )
    if (!open) throw new InputError('This debt has changed or is already paid. Please reload the page.', 409)

    const { rows } = await client.query(
      `INSERT INTO settlement_confirmations
         (group_id, from_name, to_name, amount, from_user_id, to_user_id)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [group_id, open.from, open.to, open.amount, from_user_id, to_user_id]
    )
    await client.query('COMMIT')
    return rows[0]
  } catch (err) {
    await client.query('ROLLBACK')
    throw err
  } finally {
    client.release()
  }
}

export async function getConfirmedSettlements(group_id) {
  const { rows } = await pool.query(
    `SELECT * FROM settlement_confirmations WHERE group_id = $1 ORDER BY confirmed_at DESC`,
    [group_id]
  )
  return rows
}

// For a payment marked by mistake: the debt opens again
export async function undoSettlement(group_id, confirmation_id) {
  const { rowCount } = await pool.query(
    'DELETE FROM settlement_confirmations WHERE id = $1 AND group_id = $2',
    [confirmation_id, group_id]
  )
  if (rowCount === 0) throw new InputError('Payment not found', 404)
  return { deleted: true }
}
