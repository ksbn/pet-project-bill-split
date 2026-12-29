import { describe, it, expect } from 'vitest'
import config from '../../vercel.json'

const headers = Object.fromEntries(config.headers[0].headers.map((h) => [h.key, h.value]))
const csp = Object.fromEntries(headers['Content-Security-Policy'].split('; ').map((rule) => {
  const [name, ...values] = rule.split(' ')
  return [name, values]
}))

describe('website security headers', () => {
  it('lets the site call the backend that /api points to', () => {
    const api = config.rewrites.find((r) => r.source.startsWith('/api'))
    expect(csp['connect-src']).toContain(new URL(api.destination).origin)
  })

  it('allows only its own scripts and no embedding', () => {
    expect(csp['default-src']).toEqual(["'none'"])
    expect(csp['script-src']).toEqual(["'self'"])
    expect(csp['frame-ancestors']).toEqual(["'none'"])
  })
})
