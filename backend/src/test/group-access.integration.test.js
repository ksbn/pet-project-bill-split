// Uses the real app and database: who can read and change a group
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import request from 'supertest'
import { app } from '../app.js'
import { pool } from '../db/pool.js'

const run = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
const people = {}
let group, member, expense

const as = (who, method, path, body) => {
  const req = request(app)[method](path)
  if (who) req.set('Authorization', `Bearer ${people[who].token}`)
  return body ? req.send(body) : req
}

const privateRoutes = () => [
  ['get', `/api/groups/id/${group.id}`],
  ['get', `/api/groups/${group.id}/users`],
  ['post', `/api/groups/${group.id}/users`, { name: 'Intruder' }],
  ['get', `/api/groups/${group.id}/expenses`],
  ['post', `/api/groups/${group.id}/expenses`, { title: 'Fake', amount: 5, paid_by: member.id }],
  ['post', `/api/groups/${group.id}/expenses/recalculate`],
  ['delete', `/api/groups/${group.id}/expenses/${expense.id}`],
  ['get', `/api/groups/${group.id}/settlements`],
  ['get', `/api/groups/${group.id}/settlements/confirmed`],
  ['post', `/api/groups/${group.id}/settlements/confirm`, { from_user_id: 1, to_user_id: 2, amount: 1 }],
  ['delete', `/api/groups/${group.id}/settlements/confirmed/1`],
]

const countRows = async () => {
  const { rows } = await pool.query(
    `SELECT (SELECT count(*) FROM users WHERE group_id = $1) AS users,
            (SELECT count(*) FROM expenses WHERE group_id = $1) AS expenses,
            (SELECT count(*) FROM settlement_confirmations WHERE group_id = $1) AS confirmations`,
    [group.id]
  )
  return rows[0]
}

beforeAll(async () => {
  for (const who of ['owner', 'friend', 'stranger']) {
    const res = await request(app).post('/api/auth/register')
      .send({ name: who, email: `${who}_${run}@test.com`, password: 'password1' })
    expect(res.status).toBe(201)
    people[who] = { token: res.body.token, id: res.body.account.id }
  }
  group = (await as('owner', 'post', '/api/groups', { name: 'Access test' })).body
  member = (await as('owner', 'post', `/api/groups/${group.id}/users`,
    { name: 'Alice', email: 'alice@test.com' })).body
  expense = (await as('owner', 'post', `/api/groups/${group.id}/expenses`,
    { title: 'Dinner', amount: 10, paid_by: member.id })).body
  expect(expense.id).toBeTruthy()
})

afterAll(async () => {
  if (group?.id) {
    // Expenses first: their splits would block deleting the group's users
    await pool.query('DELETE FROM expenses WHERE group_id = $1', [group.id])
    await pool.query('DELETE FROM groups WHERE id = $1', [group.id])
  }
  await pool.query('DELETE FROM accounts WHERE id = ANY($1)', [Object.values(people).map((p) => p.id)])
  await pool.end()
})

describe('group access', () => {
  it('blocks every private route without login, and changes nothing', async () => {
    const before = await countRows()
    for (const [method, path, body] of privateRoutes()) {
      expect((await as(null, method, path, body)).status, `${method} ${path}`).toBe(401)
    }
    expect(await countRows()).toEqual(before)
  })

  it('hides the group from other accounts, and changes nothing', async () => {
    const before = await countRows()
    for (const [method, path, body] of privateRoutes()) {
      const res = await as('stranger', method, path, body)
      expect(res.status, `${method} ${path}`).toBe(404)
      expect(res.body).toEqual({ error: 'Group not found' })
    }
    expect(await countRows()).toEqual(before)
  })

  it.each(['abc', '1.5', '-1', '1e3', '99999999999999999999', '2147483647'])(
    'answers 404 for the group id %s', async (id) => {
      expect((await as('owner', 'get', `/api/groups/${id}/users`)).status).toBe(404)
    })

  it('lets the owner read the group', async () => {
    expect((await as('owner', 'get', `/api/groups/id/${group.id}`)).body.id).toBe(group.id)
    expect((await as('owner', 'get', `/api/groups/${group.id}/users`)).body[0].email).toBe('alice@test.com')
  })

  it('shows the invite view without login, without emails or the owner account', async () => {
    const res = await as(null, 'get', `/api/groups/invite/${group.invite_code}`)
    expect(res.status).toBe(200)
    expect(res.body.group).toEqual({ id: group.id, name: 'Access test', invite_code: group.invite_code })
    expect(res.body.users).toEqual([{ id: member.id, name: 'Alice' }])
    expect(res.body.expenses).toHaveLength(1)
    expect(JSON.stringify(res.body)).not.toContain('alice@test.com')
  })

  it('needs a login and a real code to join', async () => {
    expect((await as(null, 'post', `/api/groups/invite/${group.invite_code}/join`)).status).toBe(401)
    expect((await as('friend', 'post', '/api/groups/invite/no-such-code/join')).status).toBe(404)
    expect((await as('friend', 'get', `/api/groups/id/${group.id}`)).status).toBe(404)
    expect((await as(null, 'get', '/api/groups/invite/no-such-code')).status).toBe(404)
  })

  it('gives access after joining, and joining again changes nothing', async () => {
    const path = `/api/groups/invite/${group.invite_code}/join`
    const results = await Promise.all([as('friend', 'post', path), as('friend', 'post', path)])
    expect(results.map((r) => r.status)).toEqual([200, 200])

    const mine = await as('friend', 'get', '/api/groups/my')
    expect(mine.body.map((g) => g.id)).toEqual([group.id])

    // Joining gives access only: the people sharing the bill stay the same
    expect((await as('friend', 'get', `/api/groups/${group.id}/users`)).body).toHaveLength(1)
    const added = await as('friend', 'post', `/api/groups/${group.id}/expenses`,
      { title: 'Taxi', amount: 4, paid_by: member.id })
    expect(added.status).toBe(201)
    expect((await as('friend', 'delete', `/api/groups/${group.id}/expenses/${added.body.id}`)).status).toBe(200)
  })

  it('lists a group once for an owner who also joins, and never for a stranger', async () => {
    await as('owner', 'post', `/api/groups/invite/${group.invite_code}/join`)
    expect((await as('owner', 'get', '/api/groups/my')).body).toHaveLength(1)
    expect((await as('stranger', 'get', '/api/groups/my')).body).toEqual([])
  })

  it('refuses a payment link that is not Revolut, and saves nothing', async () => {
    const before = await countRows()
    const res = await as('owner', 'post', `/api/groups/${group.id}/users`,
      { name: 'Mallory', revolut_link: 'https://revolut.me.evil.example/alice' })
    expect(res.status).toBe(400)
    expect(res.body.error).toContain('https://revolut.me/')
    expect(await countRows()).toEqual(before)
  })

  it('saves a real Revolut link, and treats an empty one as none', async () => {
    const add = (revolut_link) => as('owner', 'post', `/api/groups/${group.id}/users`, { name: 'Carol', revolut_link })
    expect((await add('https://revolut.me/carol')).body.revolut_link).toBe('https://revolut.me/carol')
    expect((await add('')).body.revolut_link).toBeNull()
  })
})
