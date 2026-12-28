import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import request from 'supertest'
import express from 'express'

const login = vi.fn()
const register = vi.fn()
vi.mock('../services/auth.js', () => ({ login, register }))

let app
const tryLogin = (email, ip) => {
  const req = request(app).post('/api/auth/login')
  if (ip) req.set('CF-Connecting-IP', ip)
  return req.send({ email, password: 'guess' })
}
const tryRegister = (n) => request(app).post('/api/auth/register')
  .send({ name: 'A', email: `new${n}@test.com`, password: 'password1' })

beforeEach(async () => {
  vi.resetAllMocks()
  vi.resetModules() // a fresh app starts with empty counters
  vi.spyOn(console, 'error').mockImplementation(() => {})
  login.mockRejectedValue(new Error('Invalid email or password'))
  register.mockResolvedValue({ account: { id: 1 }, token: 't' })
  const { authRoutes } = await import('../routes/auth.js')
  app = express()
  app.use(express.json())
  app.use('/api/auth', authRoutes)
})
afterEach(() => vi.unstubAllEnvs())

describe('login limits', () => {
  it('blocks one account after 10 wrong passwords, even from different addresses', async () => {
    vi.stubEnv('RENDER', 'true')
    for (let i = 0; i < 10; i++) {
      expect((await tryLogin('a@test.com', `203.0.113.${i}`)).status).toBe(401)
    }
    const res = await tryLogin('A@TEST.com', '203.0.113.99')
    expect(res.status).toBe(429)
    expect(res.body.error).toMatch(/too many attempts/i)
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0)
    expect(login).toHaveBeenCalledTimes(10)

    expect((await tryLogin('b@test.com', '203.0.113.99')).status).toBe(401)
  })

  it('blocks one address after 30 wrong passwords, but not other addresses', async () => {
    vi.stubEnv('RENDER', 'true')
    for (let i = 0; i < 30; i++) {
      expect((await tryLogin(`user${i}@test.com`, '203.0.113.1')).status).toBe(401)
    }
    expect((await tryLogin('next@test.com', '203.0.113.1')).status).toBe(429)
    expect((await tryLogin('next@test.com', '203.0.113.2')).status).toBe(401)
  })

  it('ignores a faked address header outside Render', async () => {
    vi.stubEnv('RENDER', '')
    for (let i = 0; i < 30; i++) await tryLogin(`user${i}@test.com`, `203.0.113.${i}`)
    expect((await tryLogin('next@test.com', '203.0.113.200')).status).toBe(429)
  })

  it('holds when guesses arrive at the same time', async () => {
    const results = await Promise.all(Array.from({ length: 25 }, () => tryLogin('a@test.com')))
    expect(results.filter((r) => r.status === 401)).toHaveLength(10)
    expect(results.filter((r) => r.status === 429)).toHaveLength(15)
  })

  it.each([
    ['correct passwords', () => login.mockResolvedValue({ account: { id: 1 }, token: 't' }), 200],
    ['server errors', () => login.mockRejectedValue(new Error('database down')), 500],
  ])('does not count %s', async (_label, arrange, status) => {
    arrange()
    for (let i = 0; i < 35; i++) expect((await tryLogin('a@test.com')).status).toBe(status)
  })
})

describe('registration limit', () => {
  it('blocks one address after 20 new accounts', async () => {
    for (let i = 0; i < 20; i++) expect((await tryRegister(i)).status).toBe(201)
    expect((await tryRegister(21)).status).toBe(429)
  })

  it('does not count invalid forms', async () => {
    for (let i = 0; i < 25; i++) {
      expect((await request(app).post('/api/auth/register').send({})).status).toBe(400)
    }
    expect((await tryRegister(1)).status).toBe(201)
  })
})
