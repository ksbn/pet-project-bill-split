import { describe, it, expect, vi, beforeEach } from 'vitest'
import request from 'supertest'
import express from 'express'
import jwt from 'jsonwebtoken'

// Set before the auth service is loaded, because it reads the secret on import
vi.hoisted(() => {
  process.env.JWT_SECRET = 'donations-test-secret'
})

vi.mock('../services/donations.js', () => ({
  getDonations: vi.fn(),
  addDonation: vi.fn(),
}))

import { donationRoutes } from '../routes/donations.js'
import { getDonations, addDonation } from '../services/donations.js'

const app = express()
app.use(express.json())
app.use('/api/donations', donationRoutes)

const org = { org_name: 'Test Org', org_url: 'https://example.org', description: 'A test' }
const sign = (secret, options) => jwt.sign({ id: 1, email: 'test@example.org' }, secret, options)
const post = (token) => {
  const req = request(app).post('/api/donations')
  return token ? req.set('Authorization', `Bearer ${token}`) : req
}

describe('Donations routes', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    addDonation.mockResolvedValue({ id: 1, ...org })
  })

  it('GET is public', async () => {
    getDonations.mockResolvedValue([{ id: 1, ...org }])
    const res = await request(app).get('/api/donations')
    expect(res.status).toBe(200)
    expect(res.body).toHaveLength(1)
  })

  it.each([
    ['no token', () => undefined],
    ['a malformed token', () => 'not-a-token'],
    ['a token signed with another secret', () => sign('wrong-secret')],
    ['an expired token', () => sign('donations-test-secret', { expiresIn: -10 })],
  ])('POST with %s returns 401 and saves nothing', async (_label, makeToken) => {
    const res = await post(makeToken()).send(org)
    expect(res.status).toBe(401)
    expect(addDonation).not.toHaveBeenCalled()
  })

  it('POST with a valid token adds the organisation', async () => {
    const res = await post(sign('donations-test-secret')).send(org)
    expect(res.status).toBe(201)
    expect(addDonation).toHaveBeenCalledWith(org.org_name, org.org_url, org.description)
  })

  it('POST with a valid token still requires org_url', async () => {
    const res = await post(sign('donations-test-secret')).send({ org_name: 'Test Org' })
    expect(res.status).toBe(400)
    expect(addDonation).not.toHaveBeenCalled()
  })

  it.each(['http://example.org', 'javascript:alert(1)'])('POST rejects the link %s', async (org_url) => {
    const res = await post(sign('donations-test-secret')).send({ ...org, org_url })
    expect(res.status).toBe(400)
    expect(addDonation).not.toHaveBeenCalled()
  })
})
