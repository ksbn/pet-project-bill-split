import { pool } from '../db/pool.js'
import { InputError } from '../utils/errors.js'
import { positiveCents, toCents } from '../utils/money.js'

function checkSplits(splits, amountCents) {
  if (!Array.isArray(splits)) throw new InputError('Splits must be a list')
  if (splits.length === 0) return // means an even split
  const seen = new Set()
  let total = 0
  for (const split of splits) {
    const cents = toCents(split?.amount)
    if (cents === null) throw new InputError('Each share must be 0 or more, with at most 2 decimals')
    if (seen.has(split.user_id)) throw new InputError('Each person can have only one share')
    seen.add(split.user_id)
    total += cents
  }
  // One cent of difference is allowed: 100 split in three is 99.99
  if (Math.abs(total - amountCents) > 1) {
    throw new InputError(`Splits must add up to total amount. Got ${total / 100}, expected ${amountCents / 100}`)
  }
}

// Equal shares in cents. Cents that cannot be divided go to the first person.
function evenShares(totalCents, count) {
  const base = Math.floor(totalCents / count)
  return Array.from({ length: count }, (_, i) => (i === 0 ? totalCents - base * (count - 1) : base))
}

// Whether saved shares came from an even split: all equal, except one person who may carry the
// cents left over. Twice the number of people, because older splits sometimes left a cent more each.
function isEvenSplit(shares, totalCents) {
  if (shares.length === 0) return true
  const sorted = [...shares].sort((a, b) => a - b)
  const [base] = sorted
  const largest = sorted.at(-1)
  return sorted.slice(0, -1).every((s) => s === base)
    && largest - base < 2 * sorted.length
    && sorted.reduce((sum, s) => sum + s, 0) === totalCents
}

async function saveSplits(client, expense_id, splits) {
  const saved = []
  for (const { user_id, amount } of splits) {
    const { rows } = await client.query(
      'INSERT INTO expense_splits (expense_id, user_id, amount) VALUES ($1, $2, $3) RETURNING user_id, amount',
      [expense_id, user_id, amount]
    )
    saved.push(...rows)
  }
  return saved
}

const splitEvenly = (users, totalCents) => {
  const shares = evenShares(totalCents, users.length)
  return users.map((u, i) => ({ user_id: u.id, amount: (shares[i] / 100).toFixed(2) }))
}

export async function addExpense(group_id, paid_by, title, amount, splits = null) {
  const amountCents = positiveCents(amount)
  if (splits !== null) checkSplits(splits, amountCents)

  const client = await pool.connect()
  try {
    await client.query('BEGIN')

    const { rows: users } = await client.query(
      'SELECT id FROM users WHERE group_id = $1 ORDER BY id',
      [group_id]
    )
    const members = new Set(users.map((u) => u.id))
    if (!members.has(paid_by)) throw new InputError('The payer is not in this group')
    if (splits?.some((s) => !members.has(s.user_id))) {
      throw new InputError('Shares can only include people in this group')
    }

    // the expense
    const { rows } = await client.query(
      'INSERT INTO expenses (group_id, paid_by, title, amount) VALUES ($1, $2, $3, $4) RETURNING *',
      [group_id, paid_by, title, amount]
    )
    const expense = rows[0]

    const saved = await saveSplits(client, expense.id,
      splits?.length > 0 ? splits : splitEvenly(users, amountCents))

    await client.query('COMMIT')
    return { ...expense, splits: saved }
  } catch (err) {
    await client.query('ROLLBACK')
    throw err
  } finally {
    client.release()
  }
}

export async function getExpensesByGroup(group_id) {
  const { rows } = await pool.query(
    `SELECT e.*, COALESCE(
       (SELECT json_agg(json_build_object('user_id', es.user_id, 'amount', es.amount::text) ORDER BY es.user_id)
        FROM expense_splits es WHERE es.expense_id = e.id), '[]') AS splits
     FROM expenses e WHERE e.group_id = $1 ORDER BY e.created_at DESC`,
    [group_id]
  )
  return rows
}

// Splits even expenses again between everyone now in the group. Custom splits are someone's
// decision, so they stay as they are.
export async function recalculateSplits(group_id) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')

    // get all expenses in the group
    const { rows: expenses } = await client.query(
      'SELECT * FROM expenses WHERE group_id = $1',
      [group_id]
    )

    // get current members
    const { rows: users } = await client.query(
      'SELECT id FROM users WHERE group_id = $1 ORDER BY id',
      [group_id]
    )

    if (users.length === 0) throw new InputError('Add at least one member first')

    let kept = 0
    for (const expense of expenses) {
      const totalCents = Math.round(Number(expense.amount) * 100)
      const { rows: current } = await client.query(
        'SELECT amount FROM expense_splits WHERE expense_id = $1',
        [expense.id]
      )
      if (!isEvenSplit(current.map((s) => Math.round(Number(s.amount) * 100)), totalCents)) {
        kept++
        continue
      }
      await client.query('DELETE FROM expense_splits WHERE expense_id = $1', [expense.id])
      await saveSplits(client, expense.id, splitEvenly(users, totalCents))
    }

    await client.query('COMMIT')
    return { recalculated: expenses.length - kept, kept }
  } catch (err) {
    await client.query('ROLLBACK')
    throw err
  } finally {
    client.release()
  }
}

export async function deleteExpense(expense_id, group_id) {
    // verify expense belongs to this group
    const { rows } = await pool.query(
      'SELECT id FROM expenses WHERE id = $1 AND group_id = $2',
      [expense_id, group_id]
    )
    if (rows.length === 0) throw new InputError('Expense not found', 404)

    // splits deleted automatically via CASCADE
    await pool.query('DELETE FROM expenses WHERE id = $1', [expense_id])
    return { deleted: true }
}