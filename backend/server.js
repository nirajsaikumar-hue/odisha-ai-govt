require("dotenv").config();
const express    = require("express");
const cors       = require("cors");
const helmet     = require("helmet");
const rateLimit  = require("express-rate-limit");
const slowDown   = require("express-slow-down");
const { logger, requestLogger } = require("./middleware/logger");

const chatRoute      = require("./routes/chat");
const voiceRoute     = require("./routes/voice");
const whatsappRoute  = require("./routes/whatsapp");
const adminRoute     = require("./routes/admin");
const { GOVT_SOURCES } = require("./config/sources");

const app  = express();
const PORT = process.env.PORT || 3001;

// ── Security middleware ────────────────────────────────────────────────────
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc:  ["'self'"],
      styleSrc:   ["'self'", "'unsafe-inline'"],
    },
  },
}));

app.use(cors({
  origin:      process.env.FRONTEND_URL || "http://localhost:5173",
  methods:     ["GET", "POST", "DELETE", "PUT"],
  credentials: true,
}));

app.use(express.json({ limit: "5mb" }));
app.use(requestLogger);

// ── Rate limiting ──────────────────────────────────────────────────────────
const limiter = rateLimit({
  windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS) || 60000,
  max:      parseInt(process.env.RATE_LIMIT_MAX) || 30,
  message:  { error: "Too many requests. Please wait a moment." },
  standardHeaders: true,
});

const speedLimiter = slowDown({
  windowMs:         60000,
  delayAfter:       10,
  delayMs:          () => 500,
});

app.use("/api/chat", limiter, speedLimiter);
app.use("/api/voice", limiter);

// ── Routes ─────────────────────────────────────────────────────────────────
app.use("/api/chat",      chatRoute);
app.use("/api/voice",     voiceRoute);
app.use("/api/whatsapp",  whatsappRoute);
app.use("/api/admin",     adminRoute);

app.get("/api/sources", (req, res) =>
  res.json({ sources: GOVT_SOURCES.filter(s => s.active) })
);

app.get("/api/health", async (req, res) => {
  const axios = require("axios");
  let storeHealth = { status: "offline" };
  try {
    const r = await axios.get(`${process.env.STORE_API_URL || "http://localhost:5001"}/health`, { timeout: 2000 });
    storeHealth = r.data;
  } catch {}

  res.json({
    status:          "ok",
    service:         "Odisha Gov AI Platform",
    rfp:             "OCAC-IFITP-PROP-0003-2026-26023",
    version:         "4.0.0",
    llmProvider:     process.env.LLM_PROVIDER || "openai",
    llmConfigured:   !!(process.env.OPENAI_API_KEY || process.env.GOOGLE_PROJECT_ID || process.env.AZURE_OPENAI_KEY),
    voiceConfigured: !!(process.env.GOOGLE_STT_KEY),
    ttsConfigured:   !!(process.env.GOOGLE_TTS_KEY),
    translateConfigured: !!(process.env.GOOGLE_TRANSLATE_KEY),
    whatsappConfigured:  !!(process.env.WHATSAPP_TOKEN),
    knowledgeStore:  storeHealth,
    timestamp:       new Date().toISOString(),
  });
});

// ── 404 + error handlers ───────────────────────────────────────────────────
app.use((req, res) => res.status(404).json({ error: "Not found" }));
app.use((err, req, res, next) => {
  logger.error(`Unhandled error: ${err.message}`);
  res.status(500).json({ error: "Internal server error" });
});

app.listen(PORT, () => {
  logger.info(`\n${"=".repeat(55)}`);
  logger.info(`  Odisha Gov AI Platform v4.0`);
  logger.info(`  RFP: OCAC-IFITP-PROP-0003-2026-26023`);
  logger.info(`${"=".repeat(55)}`);
  logger.info(`  Server       : http://localhost:${PORT}`);
  logger.info(`  Health       : http://localhost:${PORT}/api/health`);
  logger.info(`  LLM          : ${process.env.LLM_PROVIDER || "openai"} [${process.env.LLM_MODEL || "gpt-4o"}]`);
  logger.info(`  OpenAI key   : ${process.env.OPENAI_API_KEY ? "✅" : "❌ missing"}`);
  logger.info(`  STT/TTS      : ${process.env.GOOGLE_STT_KEY ? "✅" : "❌ needs GOOGLE_STT_KEY"}`);
  logger.info(`  Translation  : ${process.env.GOOGLE_TRANSLATE_KEY ? "✅" : "❌ needs GOOGLE_TRANSLATE_KEY"}`);
  logger.info(`  WhatsApp     : ${process.env.WHATSAPP_TOKEN ? "✅" : "❌ needs WHATSAPP_TOKEN"}`);
  logger.info(`  Knowledge store: http://localhost:5001`);
  logger.info(`${"=".repeat(55)}\n`);
});

module.exports = app;
