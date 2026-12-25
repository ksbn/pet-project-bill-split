import { Router } from 'express'
import { createGroup, getGroupById, getGroupsForAccount } from '../services/groups.js'
import { requireGroupAccess } from '../middleware/groupAccess.js'

export const groupRoutes = Router()

groupRoutes.post('/', async (req, res) => {
  try {
    const { name } = req.body
    if (!name) return res.status(400).json({ error: 'name is required' })
    if (name.trim().length < 3) return res.status(400).json({ error: 'Group name must be at least 3 characters' })
    if (name.trim().length > 100) return res.status(400).json({ error: 'Group name must be less than 100 characters' })
    const group = await createGroup(name, req.account.id)
    res.status(201).json(group)
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Failed to create group' })
  }
})

groupRoutes.get('/my', async (req, res) => {
  try {
    res.json(await getGroupsForAccount(req.account.id))
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Failed to fetch groups' })
  }
})

groupRoutes.get('/id/:id', requireGroupAccess, async (req, res) => {
  try {
    const group = await getGroupById(Number(req.params.id))
    if (!group) return res.status(404).json({ error: 'Group not found' })
    res.json(group)
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Failed to fetch group' })
  }
})
