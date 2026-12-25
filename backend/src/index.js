import { app } from "./app.js";
import { pool } from "./db/pool.js";

const PORT = Number(process.env.PORT) || 3000;

// ── Start ───────────────────────────────────────────────────────────────────
app.listen(PORT, async () => {
  console.log(`🚀 Backend running on http://localhost:${PORT}`);
  // Check DB connection on startup
  try {
    const client = await pool.connect();
    console.log("🐘 PostgreSQL connected");
    client.release();
  } catch (err) {
    console.error("❌ PostgreSQL connection failed:", err);
  }
});
