import { rateLimit, ipKeyGenerator } from 'express-rate-limit'

const MINUTE = 60 * 1000

// Counts are kept in memory: they reset on restart and are not shared between instances.

// On Render every request arrives through Cloudflare, which sets CF-Connecting-IP and rejects
// requests that bring their own. Anywhere else a visitor could fake it, so it is ignored.
function clientIp(req) {
  const ip = (process.env.RENDER && req.get('cf-connecting-ip')) || req.ip
  return ipKeyGenerator(ip)
}

const shared = {
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many attempts. Please try again later.' },
}

// Only wrong passwords count. A server error must not lock people out.
const wrongPasswordsOnly = {
  ...shared,
  windowMs: 15 * MINUTE,
  skipSuccessfulRequests: true,
  requestWasSuccessful: (_req, res) => res.statusCode !== 401,
}

export const loginLimits = [
  // One visitor trying many accounts
  rateLimit({ ...wrongPasswordsOnly, limit: 30, keyGenerator: clientIp }),
  // Many visitors trying one account
  rateLimit({
    ...wrongPasswordsOnly,
    limit: 10,
    keyGenerator: (req) => String(req.body?.email).toLowerCase().slice(0, 254),
  }),
]

// Counts new accounts and "already registered" answers, not typing mistakes
export const registerLimit = rateLimit({
  ...shared,
  windowMs: 60 * MINUTE,
  limit: 20,
  keyGenerator: clientIp,
  skipFailedRequests: true,
  requestWasSuccessful: (_req, res) => [201, 409].includes(res.statusCode),
})

// Only unknown codes count, so opening real invites is never limited
export const inviteLimit = rateLimit({
  ...shared,
  windowMs: 15 * MINUTE,
  limit: 30,
  keyGenerator: clientIp,
  skipSuccessfulRequests: true,
  requestWasSuccessful: (_req, res) => res.statusCode !== 404,
})
