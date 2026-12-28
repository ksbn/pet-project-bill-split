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
app.disable("x-powered-by");

// ── Middleware ──────────────────────────────────────────────────────────────
// The API only returns JSON, so a browser should never run, embed or guess anything here.
// The website has its own headers in frontend/vercel.json.
app.use((_req, res, next) => {
  res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Strict-Transport-Security", "max-age=31536000");
  next();
});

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

// After the headers above, so that errors for unreadable requests carry them too
app.use(express.json());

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

// Last: errors no route handled, such as unreadable JSON. Express would answer with an HTML page.
app.use((err, _req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.status >= 400 && err.status < 500 ? err.status : 500;
  if (status === 500) console.error(err);
  res.status(status).json({ error: status === 500 ? "Something went wrong" : "The request could not be read" });
});
