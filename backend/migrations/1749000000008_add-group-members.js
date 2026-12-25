// Accounts that joined a group with its invite code. The group's creator is in groups.account_id.
// Kept apart from "users" (the people a bill is split between), so joining never changes a split.
export const up = (pgm) => {
  pgm.createTable('group_members', {
    group_id: { type: 'integer', notNull: true, references: 'groups', onDelete: 'CASCADE' },
    account_id: { type: 'integer', notNull: true, references: 'accounts', onDelete: 'CASCADE' },
    joined_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  }, {
    constraints: { primaryKey: ['group_id', 'account_id'] },
  })
  pgm.createIndex('group_members', 'account_id')
}

export const down = (pgm) => {
  pgm.dropTable('group_members')
}
