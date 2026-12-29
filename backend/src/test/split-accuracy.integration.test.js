// Uses the real app and database: shares, recalculation and payments must match what people owe
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest'
import request from 'supertest'
import { app } from '../app.js'
import { pool } from '../db/pool.js'
import { up as linkPayments, down as unlinkPayments } from '../../migrations/1749000000010_link-payments-to-members.js'

const run = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
const groups = []
let token, accountId, group, alice, bob

const send = (method, path, body) => {
  const req = request(app)[method](`/api/groups${path}`).set('Authorization', `Bearer ${token}`)
  return body === undefined ? req : req.send(body)
}
const member = async (name) => (await send('post', `/${group.id}/users`, { name })).body
const add = async (body) => {
  const res = await send('post', `/${group.id}/expenses`, { title: 'Dinner', amount: 90, paid_by: alice.id, ...body })
  expect(res.status).toBe(201)
  return res.body
}
const expenses = async () => (await send('get', `/${group.id}/expenses`)).body
const debts = async () => (await send('get', `/${group.id}/settlements`)).body
const payments = async () => (await send('get', `/${group.id}/settlements/confirmed`)).body
const pay = (debt) => send('post', `/${group.id}/settlements/confirm`,
  { from_user_id: debt.from_user_id, to_user_id: debt.to_user_id, amount: debt.amount })
const recalculate = () => send('post', `/${group.id}/expenses/recalculate`)
const custom = () => [{ user_id: alice.id, amount: 60 }, { user_id: bob.id, amount: 30 }]

beforeAll(async () => {
  const res = await request(app).post('/api/auth/register')
    .send({ name: 'Owner', email: `accuracy_${run}@test.com`, password: 'password1' })
  token = res.body.token
  accountId = res.body.account.id
})

beforeEach(async () => {
  group = (await send('post', '', { name: 'Accuracy' })).body
  groups.push(group.id)
  alice = await member('Alice')
  bob = await member('Bob')
})

afterAll(async () => {
  await pool.query('DELETE FROM expenses WHERE group_id = ANY($1)', [groups])
  await pool.query('DELETE FROM groups WHERE id = ANY($1)', [groups])
  await pool.query('DELETE FROM accounts WHERE id = $1', [accountId])
  await pool.end()
})

describe('shares', () => {
  it('returns the saved shares when adding, listing and viewing the invite', async () => {
    const created = await add({ splits: custom() })
    const shares = [{ user_id: alice.id, amount: '60.00' }, { user_id: bob.id, amount: '30.00' }]
    expect(created.splits).toEqual(shares)
    expect((await expenses())[0].splits).toEqual(shares)
    const invite = await request(app).get(`/api/groups/invite/${group.invite_code}`)
    expect(invite.body.expenses[0].splits).toEqual(shares)
  })
})

describe('recalculating', () => {
  it('includes a new member in even expenses and keeps custom ones', async () => {
    await add({ title: 'Custom', splits: custom() })
    await add({ title: 'Even', amount: 100 })
    await member('Carla')
    expect((await recalculate()).body).toEqual({ recalculated: 1, kept: 1 })

    const shares = Object.fromEntries((await expenses()).map((e) => [e.title, e.splits.map((s) => s.amount)]))
    expect(shares).toEqual({ Custom: ['60.00', '30.00'], Even: ['33.34', '33.33', '33.33'] })
  })

  it.each(['0.01', '0.57', '1.15', '1.16', '4.35', '100.01'])('treats an even split of %s as even', async (amount) => {
    await add({ amount })
    await member('Carla')
    expect((await recalculate()).body).toEqual({ recalculated: 1, kept: 0 })
    expect((await recalculate()).body).toEqual({ recalculated: 1, kept: 0 })
    const [{ splits }] = await expenses()
    expect(splits).toHaveLength(3)
    expect(splits.reduce((sum, s) => sum + Math.round(s.amount * 100), 0)).toBe(Math.round(amount * 100))
  })
})

describe('payments', () => {
  it('closes the debt, and a later expense adds only the new part', async () => {
    await add()
    const [debt] = await debts()
    expect(debt).toMatchObject({ from: 'Bob', to: 'Alice', amount: '45.00' })
    expect((await pay(debt)).status).toBe(201)
    expect(await debts()).toEqual([])

    await add({ amount: 20 })
    expect(await debts()).toMatchObject([{ from: 'Bob', to: 'Alice', amount: '10.00' }])
    const invite = await request(app).get(`/api/groups/invite/${group.invite_code}`)
    expect(invite.body.settlements).toMatchObject([{ amount: '10.00' }])
  })

  it('counts a payment once when it is confirmed several times at the same moment', async () => {
    await add()
    const [debt] = await debts()
    const statuses = (await Promise.all([pay(debt), pay(debt), pay(debt)])).map((r) => r.status)
    expect(statuses.sort()).toEqual([201, 409, 409])
    expect(await debts()).toEqual([])
    expect(await payments()).toHaveLength(1)
  })

  it('refuses an amount that is no longer owed, and old requests with names', async () => {
    await add()
    const [debt] = await debts()
    await add({ amount: 20 })
    expect((await pay(debt)).status).toBe(409)
    const old = await send('post', `/${group.id}/settlements/confirm`, { from_name: 'Bob', to_name: 'Alice', amount: 55 })
    expect(old.status).toBe(400)
    expect(await payments()).toEqual([])
  })

  it('opens the debt again after an undo, and only within the same group', async () => {
    await add()
    await pay((await debts())[0])
    const [payment] = await payments()
    const mine = group.id
    const other = (await send('post', '', { name: 'Other' })).body
    groups.push(other.id)
    expect((await send('delete', `/${other.id}/settlements/confirmed/${payment.id}`)).status).toBe(404)
    expect((await send('delete', `/${mine}/settlements/confirmed/abc`)).status).toBe(404)
    expect((await send('delete', `/${mine}/settlements/confirmed/${payment.id}`)).status).toBe(200)
    expect(await debts()).toMatchObject([{ amount: '45.00' }])
  })

  it('tells two members with the same name apart', async () => {
    const twin = await member('Bob')
    await add()
    const debt = (await debts()).find((d) => d.from_user_id === twin.id)
    expect((await pay(debt)).status).toBe(201)
    expect((await debts()).map((d) => d.from_user_id)).toEqual([bob.id])
  })
})

describe('the migration that links older payments to members', () => {
  it('links unique names, and leaves unclear ones empty', async () => {
    await member('Bob')
    const client = await pool.connect()
    try {
      // Everything here is rolled back, including the column changes
      await client.query('BEGIN')
      const migrate = async (step) => {
        const statements = []
        const sql = (table, change) => statements.push(`ALTER TABLE ${table} ${change}`)
        step({
          addColumns: (t, cols) => sql(t, Object.keys(cols).map((c) => `ADD COLUMN ${c} integer`).join(', ')),
          dropColumns: (t, cols) => sql(t, cols.map((c) => `DROP COLUMN ${c}`).join(', ')),
          sql: (text) => statements.push(text),
        })
        for (const text of statements) await client.query(text)
      }
      await migrate(unlinkPayments)
      await client.query(`INSERT INTO settlement_confirmations (group_id, from_name, to_name, amount)
        VALUES ($1, 'Bob', 'Alice', 5)`, [group.id])
      await migrate(linkPayments)
      const { rows } = await client.query(
        'SELECT from_user_id, to_user_id FROM settlement_confirmations WHERE group_id = $1', [group.id])
      expect(rows).toEqual([{ from_user_id: null, to_user_id: alice.id }])
    } finally {
      await client.query('ROLLBACK')
      client.release()
    }
  })
})
