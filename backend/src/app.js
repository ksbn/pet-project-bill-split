import express from "express";
import userRoutes from "./routes/users.js";
import { authRoutes } from './routes/auth.js'
import { groupRoutes } from "./routes/groups.js";
import expenseRoutes from './routes/expenses.js'  
import settlementRoutes from './routes/settlements.js'
import { donationRoutes } from './routes/donations.js'
import { inviteRoutes } from './routes/invites.js'
import { requireAuth } from './middleware/auth.js'
import { requireGroupAccess } from './middleware/groupAccess.js'

// The app without a listening port, so tests can use the real routes
export const app = express();

// ── Middleware ──────────────────────────────────────────────────────────────
app.use(express.json());

app.use((_req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  next();
});

app.options(/.*/, (_req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  res.sendStatus(204);
});

// Never let the browser cache API responses — avoids stale data after DB resets
app.use("/api", (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

// ── Public routes (no auth) ──────────────────────────────────────────────
app.use('/api/auth', authRoutes)
app.use('/api/donations', donationRoutes)

app.use('/api/groups/invite', inviteRoutes) // the invite code is the key; joining needs login

// ── Protected routes (login and group access required) ───────────────────
app.use('/api/groups/:id/users', requireAuth, requireGroupAccess, userRoutes)
app.use('/api/groups/:id/expenses', requireAuth, requireGroupAccess, expenseRoutes)
app.use('/api/groups/:id/settlements', requireAuth, requireGroupAccess, settlementRoutes)
app.use('/api/groups', requireAuth, groupRoutes)

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});
