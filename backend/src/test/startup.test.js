// Starts the real server process: it must refuse to run without a private secret
import { describe, it, expect } from 'vitest'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const entry = fileURLToPath(new URL('../index.js', import.meta.url))

describe('startup', () => {
  it.each([
    ['empty', ''],
    ['blank', '   '],
    ['the old public default', 'dev-secret-change-in-production'],
  ])('refuses to start when JWT_SECRET is %s', (_label, secret) => {
    const result = spawnSync(process.execPath, [entry], {
      env: { ...process.env, JWT_SECRET: secret, PORT: '0' },
      encoding: 'utf8',
      timeout: 10_000,
    })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('JWT_SECRET is missing')
    expect(result.stdout).not.toContain('running')
  }, 15_000)
})
