import { canAccessGroup } from '../services/groups.js'

const MAX_ID = 2147483647 // largest PostgreSQL integer

// Runs after requireAuth. Answers 404 for both "no such group" and "not your group",
// so nobody can find out which group ids exist.
export async function requireGroupAccess(req, res, next) {
  const { id } = req.params
  const valid = /^\d+$/.test(id) && Number(id) <= MAX_ID
  try {
    if (!valid || !(await canAccessGroup(Number(id), req.account.id))) {
      return res.status(404).json({ error: 'Group not found' })
    }
  } catch (err) {
    console.error(err)
    return res.status(500).json({ error: 'Failed to check group access' })
  }
  next()
}
