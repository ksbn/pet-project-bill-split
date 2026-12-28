import { Router } from 'express'
import { requireAuth } from '../middleware/auth.js'
import { inviteLimit } from '../middleware/rateLimit.js'
import { getGroupByInviteCode, joinGroup } from '../services/groups.js'
import { getUsersByGroup } from '../services/users.js'
import { getExpensesByGroup } from '../services/expenses.js'
import { getSettlements } from '../services/settlements.js'

export const inviteRoutes = Router()

// One shared count for viewing and joining
inviteRoutes.use(inviteLimit)

/* GET /api/groups/invite/:inviteCode: public read-only view for anyone with the link */
inviteRoutes.get('/:inviteCode', async (req, res) => {
  try {
    const group = await getGroupByInviteCode(req.params.inviteCode)
    if (!group) return res.status(404).json({ error: 'Group not found' })

    const [users, expenses, settlements] = await Promise.all([
      getUsersByGroup(group.id),
      getExpensesByGroup(group.id),
      getSettlements(group.id),
    ])
    res.json({
      group: { id: group.id, name: group.name, invite_code: group.invite_code },
      // No emails: a forwarded link must not expose them
      users: users.map(({ id, name }) => ({ id, name })),
      expenses,
      settlements,
    })
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Failed to fetch group' })
  }
})

/* POST /api/groups/invite/:inviteCode/join: gives the logged-in account edit access */
inviteRoutes.post('/:inviteCode/join', requireAuth, async (req, res) => {
  try {
    const group = await joinGroup(req.params.inviteCode, req.account.id)
    if (!group) return res.status(404).json({ error: 'Group not found' })
    res.json(group)
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Failed to join group' })
  }
})
