// Payments were saved by name only, so two members called "Maria" could not be told apart.
// Older payments get the ids where the name is unique in the group. The others stay null:
// they are listed, but not subtracted from anyone's balance.
export const up = (pgm) => {
  pgm.addColumns('settlement_confirmations', {
    from_user_id: { type: 'integer', references: 'users', onDelete: 'CASCADE' },
    to_user_id: { type: 'integer', references: 'users', onDelete: 'CASCADE' },
  })
  for (const side of ['from', 'to']) {
    pgm.sql(`
      UPDATE settlement_confirmations c SET ${side}_user_id = u.id
      FROM users u
      WHERE u.group_id = c.group_id AND u.name = c.${side}_name
        AND NOT EXISTS (
          SELECT 1 FROM users other
          WHERE other.group_id = u.group_id AND other.name = u.name AND other.id <> u.id
        )`)
  }
}

export const down = (pgm) => {
  pgm.dropColumns('settlement_confirmations', ['from_user_id', 'to_user_id'])
}
