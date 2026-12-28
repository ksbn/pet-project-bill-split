import { pool } from '../db/pool.js'
import crypto from 'crypto'

export async function createGroup(name, account_id) {
  const invite_code = crypto.randomBytes(8).toString('hex') // long enough that guessing is hopeless
  const { rows } = await pool.query(
    'INSERT INTO groups (name, invite_code, account_id) VALUES ($1, $2, $3) RETURNING *',
    [name, invite_code, account_id]
  )
  return rows[0]
}

export async function getGroupByInviteCode(invite_code) {
  const { rows } = await pool.query(
    'SELECT * FROM groups WHERE invite_code = $1',
    [invite_code]
  )
  return rows[0] ?? null
}

export async function getGroupById(id) {
  const { rows } = await pool.query(
    'SELECT * FROM groups WHERE id = $1',
    [id]
  )
  return rows[0] ?? null
}

// Groups the account created or joined
export async function getGroupsForAccount(account_id) {
  const { rows } = await pool.query(
    `SELECT * FROM groups g
     WHERE g.account_id = $1
        OR EXISTS (SELECT 1 FROM group_members m WHERE m.group_id = g.id AND m.account_id = $1)
     ORDER BY g.created_at DESC`,
    [account_id]
  )
  return rows
}

export async function canAccessGroup(group_id, account_id) {
  const { rows } = await pool.query(
    `SELECT 1 FROM groups g
     WHERE g.id = $1
       AND (g.account_id = $2
        OR EXISTS (SELECT 1 FROM group_members m WHERE m.group_id = g.id AND m.account_id = $2))`,
    [group_id, account_id]
  )
  return rows.length > 0
}

// Joining twice changes nothing
export async function joinGroup(invite_code, account_id) {
  const group = await getGroupByInviteCode(invite_code)
  if (!group) return null
  await pool.query(
    `INSERT INTO group_members (group_id, account_id) VALUES ($1, $2)
     ON CONFLICT DO NOTHING`,
    [group.id, account_id]
  )
  return group
}
