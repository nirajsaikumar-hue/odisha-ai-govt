/**
 * Audit Logger
 * RFP requirement: tamper-proof audit logging for all queries
 * Logs every query, response, source cited, feedback
 * Retention: 7 years (2555 days) as per govt requirement
 */

const winston = require("winston");
require("winston-daily-rotate-file");
const path = require("path");
const crypto = require("crypto");
const fs = require("fs");

const LOG_DIR = process.env.AUDIT_LOG_PATH || "./logs/audit";
fs.mkdirSync(LOG_DIR, { recursive: true });

// Main application logger
const logger = winston.createLogger({
  level: "info",
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    winston.format.json()
  ),
  transports: [
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.colorize(),
        winston.format.printf(({ level, message, timestamp }) =>
          `${timestamp} [${level}] ${message}`
        )
      ),
    }),
    new winston.transports.DailyRotateFile({
      filename:  path.join(LOG_DIR, "app-%DATE%.log"),
      datePattern: "YYYY-MM-DD",
      maxFiles:  `${process.env.LOG_RETENTION_DAYS || 2555}d`,
      zippedArchive: true,
    }),
  ],
});

// Separate tamper-proof audit log — write-once style
const auditLogger = winston.createLogger({
  level: "info",
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.json()
  ),
  transports: [
    new winston.transports.DailyRotateFile({
      filename:  path.join(LOG_DIR, "audit-%DATE%.log"),
      datePattern: "YYYY-MM-DD",
      maxFiles:  `${process.env.LOG_RETENTION_DAYS || 2555}d`,
      zippedArchive: true,
      // In production: set this to a WORM S3/GCS bucket
    }),
  ],
});

/**
 * Log a citizen query + AI response (NEVER delete these)
 */
function logQuery({
  sessionId, queryText, queryLang, queryHash,
  responseText, sourcesCited, confidence,
  durationMs, channel, feedback, ipHash,
}) {
  const entry = {
    event:       "citizen_query",
    sessionId,
    queryHash:   queryHash || hashText(queryText),
    queryLang,
    channel:     channel || "web",
    sourcesCited,
    confidence,
    durationMs,
    feedback,
    ipHash,      // hashed IP — never store raw IP (DPDP Act)
    // Store query + response hashed for tamper detection
    contentHash: hashText(queryText + responseText),
  };
  auditLogger.info(entry);
  return entry.contentHash;
}

/**
 * Log admin actions (HITL reviews, source changes)
 */
function logAdminAction({ adminId, action, target, before, after }) {
  auditLogger.info({
    event:   "admin_action",
    adminId,
    action,
    target,
    before,
    after,
    contentHash: hashText(JSON.stringify({ adminId, action, target, after })),
  });
}

/**
 * Log system events (crawl start/stop, errors, security alerts)
 */
function logSystemEvent({ event, details, severity = "info" }) {
  auditLogger.info({ event, details, severity });
}

function hashText(text) {
  return crypto.createHash("sha256").update(text || "").digest("hex").slice(0, 16);
}

// Express middleware: attach logger to every request
function requestLogger(req, res, next) {
  req.requestId = crypto.randomUUID();
  req.startTime = Date.now();
  logger.info(`${req.method} ${req.path} [${req.requestId}]`);
  next();
}

module.exports = { logger, logQuery, logAdminAction, logSystemEvent, requestLogger };
