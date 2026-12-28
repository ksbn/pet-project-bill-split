// A problem the person can fix. Only these messages are shown to them.
export class InputError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}

// Anything unexpected is logged here and answered with a general message,
// so database details never reach the visitor.
export function sendError(res, err, fallback) {
  if (err instanceof InputError) return res.status(err.status).json({ error: err.message })
  console.error(err)
  return res.status(500).json({ error: fallback })
}
