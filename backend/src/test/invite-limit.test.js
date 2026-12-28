import { describe, it, expect, vi, beforeEach } from 'vitest'
import request from 'supertest'
import express from 'express'
import jwt from 'jsonwebtoken'

const group = { id: 1, name: 'Trip', invite_code: 'real' }
const find = async (code) => {
  if (code === 'broken') throw new Error('database down')
  return code === 'real' ? group : null
}
vi.mock('../services/groups.js', () => ({ getGroupByInviteCode: find, joinGroup: find }))
vi.mock('../services/users.js', () => ({ getUsersByGroup: async () => [] }))
vi.mock('../services/expenses.js', () => ({ getExpensesByGroup: async () => [] }))
vi.mock('../services/settlements.js', () => ({ getSettlements: async () => [] }))

let app
const view = (code) => request(app).get(`/invite/${code}`)
const join = (code) => request(app).post(`/invite/${code}/join`)
  .set('Authorization', `Bearer ${jwt.sign({ id: 1 }, process.env.JWT_SECRET)}`)

beforeEach(async () => {
  vi.resetModules() // a fresh app starts with empty counters
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const { inviteRoutes } = await import('../routes/invites.js')
  app = express()
  app.use('/invite', inviteRoutes)
})

describe('invite code limit', () => {
  it('blocks after 30 wrong codes, counting views and joins together', async () => {
    for (let i = 0; i < 15; i++) {
      expect((await view(`guess${i}`)).status).toBe(404)
      expect((await join(`guess${i}`)).status).toBe(404)
    }
    expect((await view('one-more')).status).toBe(429)
    expect((await join('real')).status).toBe(429)
  })

  it('never counts real invites or server errors', async () => {
    for (let i = 0; i < 35; i++) expect((await view('real')).status).toBe(200)
    for (let i = 0; i < 35; i++) expect((await view('broken')).status).toBe(500)
    expect((await view('real')).status).toBe(200)
  })
})
