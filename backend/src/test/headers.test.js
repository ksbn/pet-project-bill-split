import { describe, it, expect } from 'vitest'
import request from 'supertest'
import { app } from '../app.js'

const expectSafeHeaders = (res) => {
  expect(res.headers['content-security-policy']).toContain("default-src 'none'")
  expect(res.headers['x-content-type-options']).toBe('nosniff')
  expect(res.headers['x-frame-options']).toBe('DENY')
  expect(res.headers['referrer-policy']).toBe('no-referrer')
  expect(res.headers['strict-transport-security']).toMatch(/max-age=\d+/)
  expect(res.headers['x-powered-by']).toBeUndefined()
}

describe('API headers and unhandled errors', () => {
  it.each([
    ['a normal answer', '/api/health', 200],
    ['a refused request', '/api/groups/my', 401],
    ['an unknown address', '/nothing-here', 404],
  ])('sends the headers with %s', async (_label, path, status) => {
    const res = await request(app).get(path)
    expect(res.status).toBe(status)
    expectSafeHeaders(res)
  })

  it.each([
    ['unreadable JSON', '{bad', 400],
    ['a body that is too large', JSON.stringify({ email: 'x'.repeat(200_000) }), 413],
  ])('answers %s without internal details', async (_label, body, status) => {
    const res = await request(app).post('/api/auth/login').set('Content-Type', 'application/json').send(body)
    expect(res.status).toBe(status)
    expect(res.body).toEqual({ error: 'The request could not be read' })
    expect(res.headers['access-control-allow-origin']).toBe('*')
    expectSafeHeaders(res)
  })

  it('still answers the browser check before cross-site requests', async () => {
    const res = await request(app).options('/api/auth/login')
    expect(res.status).toBe(204)
    expect(res.headers['access-control-allow-headers']).toContain('Authorization')
  })
})
