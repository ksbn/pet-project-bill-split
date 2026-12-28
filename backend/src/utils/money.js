import { InputError } from './errors.js'

const MAX_CENTS = 9_999_999_999 // the database column holds up to 99999999.99

// Cents avoid rounding surprises such as 0.1 + 0.2. Returns null for anything that is not
// a plain amount of zero or more with at most 2 decimals.
export function toCents(value) {
  if (typeof value !== 'number' && typeof value !== 'string') return null
  if (!/^\d+(\.\d{1,2})?$/.test(String(value))) return null
  const cents = Math.round(Number(value) * 100)
  return cents <= MAX_CENTS ? cents : null
}

export function positiveCents(value) {
  const cents = toCents(value)
  if (!cents) throw new InputError('Amount must be more than 0, with at most 2 decimals')
  return cents
}
