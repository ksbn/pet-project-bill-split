// Uses the real database: other database users, such as Supabase's public API, must see nothing
import { describe, it, expect, afterAll } from 'vitest'
import { pool } from '../db/pool.js'

afterAll(() => pool.end())

describe('row level security', () => {
  it('is on for every table', async () => {
    const { rows } = await pool.query(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND NOT rowsecurity`
    )
    expect(rows.map((r) => r.tablename), 'enable it in the migration that adds the table').toEqual([])
  })

  it('hides rows from, and refuses writes by, a user with full table rights', async () => {
    const client = await pool.connect()
    try {
      // Everything here is rolled back, including the role
      await client.query('BEGIN')
      await client.query(`INSERT INTO donations (org_name, org_url) VALUES ('Test', 'https://example.org')`)
      await client.query('CREATE ROLE rls_test_api_user')
      await client.query('GRANT USAGE ON SCHEMA public TO rls_test_api_user')
      await client.query('GRANT ALL ON ALL TABLES IN SCHEMA public TO rls_test_api_user')
      await client.query('GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO rls_test_api_user')
      await client.query('SET LOCAL ROLE rls_test_api_user')

      expect((await client.query('SELECT * FROM donations')).rows).toEqual([])
      expect((await client.query('DELETE FROM donations')).rowCount).toBe(0)
      await expect(
        client.query(`INSERT INTO donations (org_name, org_url) VALUES ('Fake', 'https://example.org')`)
      ).rejects.toThrow(/row-level security/)
    } finally {
      await client.query('ROLLBACK')
      client.release()
    }
  })
})
