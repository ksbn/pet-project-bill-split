// Supabase exposes the public schema through its own API. With row level security on and no
// policies, that API can read and change nothing. The backend is not affected, because it
// connects as the owner of the tables.
// Every new table needs this too: src/test/rls.integration.test.js fails without it.
const TABLES = [
  'accounts',
  'donations',
  'expense_splits',
  'expenses',
  'group_members',
  'groups',
  'pgmigrations',
  'settlement_confirmations',
  'users',
]

export const up = (pgm) => {
  for (const table of TABLES) pgm.sql(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY`)
}

export const down = (pgm) => {
  for (const table of TABLES) pgm.sql(`ALTER TABLE public.${table} DISABLE ROW LEVEL SECURITY`)
}
