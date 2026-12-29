// Uses the real app and database: which expenses and confirmations are accepted
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import request from 'supertest'
import { app } from '../app.js'
import { pool } from '../db/pool.js'

const run = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
let token, accountId, group, otherGroup, alice, bob, outsider

const send = (method, path, body) => {
  const req = request(app)[method](path).set('Authorization', `Bearer ${token}`)
  return body === undefined ? req : req.send(body)
}
const add = (body) => send('post', `/api/groups/${group.id}/expenses`,
  { title: 'Dinner', amount: 10, paid_by: alice.id, ...body })
const saved = async () => (await pool.query(
  `SELECT (SELECT count(*) FROM expenses WHERE group_id = $1) AS expenses,
          (SELECT count(*) FROM settlement_confirmations WHERE group_id = $1) AS confirmations`, [group.id])).rows[0]

beforeAll(async () => {
  const res = await request(app).post('/api/auth/register')
    .send({ name: 'Owner', email: `expenses_${run}@test.com`, password: 'password1' })
  token = res.body.token
  accountId = res.body.account.id
  group = (await send('post', '/api/groups', { name: 'Expenses' })).body
  otherGroup = (await send('post', '/api/groups', { name: 'Other' })).body
  const member = async (g, name) => (await send('post', `/api/groups/${g.id}/users`, { name })).body
  alice = await member(group, 'Alice')
  bob = await member(group, 'Bob')
  outsider = await member(otherGroup, 'Outsider')
  expect(outsider.id).toBeTruthy()
})

afterAll(async () => {
  const ids = [group?.id, otherGroup?.id]
  await pool.query('DELETE FROM expenses WHERE group_id = ANY($1)', [ids])
  await pool.query('DELETE FROM groups WHERE id = ANY($1)', [ids])
  await pool.query('DELETE FROM accounts WHERE id = $1', [accountId])
  await pool.end()
})

describe('adding an expense', () => {
  it.each([
    ['a negative amount', () => ({ amount: -5 }), /more than 0/],
    ['zero', () => ({ amount: 0 }), /more than 0/],
    ['three decimals', () => ({ amount: 1.234 }), /2 decimals/],
    ['text', () => ({ amount: 'ten' }), /more than 0/],
    ['Infinity as text', () => ({ amount: 'Infinity' }), /more than 0/],
    ['an amount too big for the database', () => ({ amount: 100000000 }), /more than 0/],
    ['a list as amount', () => ({ amount: [5] }), /more than 0/],
    ['no amount', () => ({ amount: null }), /required/],
    ['a payer from another group', () => ({ paid_by: outsider.id }), /payer is not in this group/],
    ['a payer that does not exist', () => ({ paid_by: 'abc' }), /payer is not in this group/],
    ['a title that is not text', () => ({ title: { a: 1 } }), /Title/],
    ['a very long title', () => ({ title: 'x'.repeat(201) }), /Title/],
    ['a share for someone from another group',
      () => ({ splits: [{ user_id: alice.id, amount: 5 }, { user_id: outsider.id, amount: 5 }] }), /people in this group/],
    ['a negative share',
      () => ({ splits: [{ user_id: alice.id, amount: 15 }, { user_id: bob.id, amount: -5 }] }), /share must be 0 or more/],
    ['two shares for one person',
      () => ({ splits: [{ user_id: alice.id, amount: 5 }, { user_id: alice.id, amount: 5 }] }), /only one share/],
    ['shares that do not add up', () => ({ splits: [{ user_id: alice.id, amount: 9.98 }] }), /add up/],
    ['splits that are not a list', () => ({ splits: 'all' }), /list/],
    ['an empty share', () => ({ splits: [null] }), /share must be/],
  ])('refuses %s and saves nothing', async (_label, body, message) => {
    const before = await saved()
    const res = await add(body())
    expect(res.status).toBe(400)
    expect(res.body.error).toMatch(message)
    expect(await saved()).toEqual(before)
  })

  it.each([
    ['an even split', () => ({ amount: 10.01 }), ['5.00', '5.01']],
    ['an amount sent as text', () => ({ amount: '10.50' }), ['5.25', '5.25']],
    ['an empty list of splits', () => ({ splits: [] }), ['5.00', '5.00']],
    ['custom shares, including zero',
      () => ({ splits: [{ user_id: alice.id, amount: 0 }, { user_id: bob.id, amount: 10 }] }), ['0.00', '10.00']],
    ['shares one cent short',
      () => ({ splits: [{ user_id: alice.id, amount: 5 }, { user_id: bob.id, amount: 4.99 }] }), ['4.99', '5.00']],
  ])('accepts %s', async (_label, body, shares) => {
    const res = await add(body())
    expect(res.status).toBe(201)
    const { rows } = await pool.query(
      'SELECT amount FROM expense_splits WHERE expense_id = $1 ORDER BY amount', [res.body.id])
    expect(rows.map((r) => r.amount)).toEqual(shares)
  })
})

describe('other expense and settlement requests', () => {
  it.each(['abc', '0', '999999999', '99999999999999'])('answers 404 when deleting the expense %s', async (id) => {
    const res = await send('delete', `/api/groups/${group.id}/expenses/${id}`)
    expect(res.status).toBe(404)
    expect(res.body).toEqual({ error: 'Expense not found' })
  })

  it('explains that an empty group cannot be recalculated', async () => {
    const empty = (await send('post', '/api/groups', { name: 'Empty' })).body
    const res = await send('post', `/api/groups/${empty.id}/expenses/recalculate`)
    await pool.query('DELETE FROM groups WHERE id = $1', [empty.id])
    expect(res.status).toBe(400)
    expect(res.body.error).toBe('Add at least one member first')
  })

  it.each([-5, 'ten', 1.234])('refuses to confirm a payment of %s', async (amount) => {
    const before = await saved()
    const res = await send('post', `/api/groups/${group.id}/settlements/confirm`,
      { from_user_id: bob.id, to_user_id: alice.id, amount })
    expect(res.status).toBe(400)
    expect(await saved()).toEqual(before)
  })

  it('confirms the amount the app itself suggests', async () => {
    const [s] = (await send('get', `/api/groups/${group.id}/settlements`)).body
    const res = await send('post', `/api/groups/${group.id}/settlements/confirm`,
      { from_user_id: s.from_user_id, to_user_id: s.to_user_id, amount: s.amount })
    expect(res.status).toBe(201)
  })
})
