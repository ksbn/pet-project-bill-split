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

export async function addExpense(group_id, paid_by, title, amount, splits = null) {
  const amountCents = positiveCents(amount)
  if (splits !== null) checkSplits(splits, amountCents)

  const client = await pool.connect()
  try {
    await client.query('BEGIN')

    const { rows: users } = await client.query(
      'SELECT id FROM users WHERE group_id = $1',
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

    if (splits && splits.length > 0) {
      for (const split of splits) {
        await client.query(
          'INSERT INTO expense_splits (expense_id, user_id, amount) VALUES ($1, $2, $3)',
          [expense.id, split.user_id, split.amount]
        )
      }
    } else {
      const total = Number(amount)
      const base = Math.floor((total / users.length) * 100) / 100
      const remainder = Math.round((total - base * users.length) * 100)

      for (let i = 0; i < users.length; i++) {
        const share = i === 0
          ? (base + remainder / 100).toFixed(2)
          : base.toFixed(2)

        await client.query(
          'INSERT INTO expense_splits (expense_id, user_id, amount) VALUES ($1, $2, $3)',
          [expense.id, users[i].id, share]
        )
      }
    }

    await client.query('COMMIT')
    return expense
  } catch (err) {
    await client.query('ROLLBACK')
    throw err
  } finally {
    client.release()
  }
}

export async function getExpensesByGroup(group_id) {
  const { rows } = await pool.query(
    'SELECT * FROM expenses WHERE group_id = $1 ORDER BY created_at DESC',
    [group_id]
  )
  return rows
}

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
      'SELECT id FROM users WHERE group_id = $1',
      [group_id]
    )

    if (users.length === 0) throw new InputError('Add at least one member first')

    for (const expense of expenses) {
      // delete existing splits
      await client.query(
        'DELETE FROM expense_splits WHERE expense_id = $1',
        [expense.id]
      )

      // recalculate even split
    const total = Number(expense.amount)
    const base = Math.floor((total / users.length) * 100) / 100
    const remainder = Math.round((total - base * users.length) * 100)

    for (let i = 0; i < users.length; i++) {
      const share = i === 0
        ? (base + remainder / 100).toFixed(2)
        : base.toFixed(2)

      await client.query(
        'INSERT INTO expense_splits (expense_id, user_id, amount) VALUES ($1, $2, $3)',
        [expense.id, users[i].id, share]
      )
    }
  }

    await client.query('COMMIT')
    return { recalculated: expenses.length }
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