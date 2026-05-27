/**
 * Admin Dashboard API
 * RFP requirement: HITL review, analytics, source management
 *
 * Protected by ADMIN_API_KEY header
 * In production: replace with proper JWT + RBAC + Aadhaar login
 */

const express = require("express");
const router  = express.Router();
const { getStats: getRBStats, verifyStrategy, updateRating } = require("../services/reasoningBank");
const { ingestNewsFeed }  = require("../services/newsFeed");
const { GOVT_SOURCES }    = require("../config/sources");
const { logAdminAction }  = require("../middleware/logger");
const fs   = require("fs");
const path = require("path");

// Simple API key auth (replace with JWT in production)
function adminAuth(req, res, next) {
  const key = req.headers["x-admin-key"] || req.query.adminKey;
  if (!key || key !== process.env.ADMIN_API_KEY) {
    return res.status(401).json({ error: "Unauthorized. Set X-Admin-Key header." });
  }
  next();
}
router.use(adminAuth);

// GET /api/admin/stats — dashboard overview
router.get("/stats", async (req, res) => {
  try {
    const rbStats   = getRBStats();
    const newsPath  = path.join(__dirname, "../../store/news_archive.json");
    const newsCount = fs.existsSync(newsPath)
      ? JSON.parse(fs.readFileSync(newsPath)).articles?.length || 0
      : 0;

    res.json({
      reasoningBank: rbStats,
      newsArchive:   { total: newsCount },
      sources:       { total: GOVT_SOURCES.length, active: GOVT_SOURCES.filter(s=>s.active).length },
      timestamp:     new Date().toISOString(),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/admin/reasoning-bank — list strategies
router.get("/reasoning-bank", (req, res) => {
  const rbPath = path.join(__dirname, "../../store/reasoning_bank.json");
  if (!fs.existsSync(rbPath)) return res.json({ entries: [] });
  const bank = JSON.parse(fs.readFileSync(rbPath));
  // Sort by rating desc, return top 100
  const entries = (bank.entries || [])
    .sort((a,b) => b.outcomeRating - a.outcomeRating)
    .slice(0, 100);
  res.json({ entries, total: bank.entries?.length || 0 });
});

// POST /api/admin/reasoning-bank/:id/verify — mark strategy as verified
router.post("/reasoning-bank/:id/verify", (req, res) => {
  verifyStrategy(req.params.id);
  logAdminAction({ adminId: "admin", action: "verify_strategy", target: req.params.id });
  res.json({ success: true });
});

// POST /api/admin/reasoning-bank/:id/rate — update rating
router.post("/reasoning-bank/:id/rate", (req, res) => {
  const { rating } = req.body;
  updateRating(req.params.id, rating);
  logAdminAction({ adminId: "admin", action: "rate_strategy", target: req.params.id, after: { rating } });
  res.json({ success: true });
});

// GET /api/admin/sources — list all sources
router.get("/sources", (req, res) => {
  res.json({ sources: GOVT_SOURCES });
});

// POST /api/admin/news/ingest — trigger news ingestion
router.post("/news/ingest", async (req, res) => {
  try {
    const result = await ingestNewsFeed();
    logAdminAction({ adminId: "admin", action: "news_ingest", target: "all", after: result });
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/admin/logs — recent audit logs
router.get("/logs", (req, res) => {
  const logDir = process.env.AUDIT_LOG_PATH || "./logs/audit";
  try {
    const files = fs.readdirSync(logDir)
      .filter(f => f.startsWith("audit-"))
      .sort()
      .reverse()
      .slice(0, 3);

    if (!files.length) return res.json({ logs: [], note: "No audit logs yet" });

    const latest = fs.readFileSync(path.join(logDir, files[0]), "utf8");
    const logs = latest.trim().split("\n")
      .filter(Boolean)
      .map(line => { try { return JSON.parse(line); } catch { return null; } })
      .filter(Boolean)
      .slice(-100); // last 100 entries

    res.json({ logs, file: files[0] });
  } catch (err) {
    res.json({ logs: [], error: err.message });
  }
});

module.exports = router;
