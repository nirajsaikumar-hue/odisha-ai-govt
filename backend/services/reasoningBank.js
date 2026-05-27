/**
 * ReasoningBank
 * Stores successful query strategies so the agent learns over time.
 * RFP requirement: system should improve continuously.
 *
 * Every successful query → strategy stored
 * Similar future query → strategy retrieved before retrieval starts
 * Admin HITL correction → stored as high-weight lesson
 * Result: system gets smarter without retraining
 */

const NodeCache = require("node-cache");
const crypto    = require("crypto");
const fs        = require("fs");
const path      = require("path");
const { logger } = require("../middleware/logger");

// File-based store (SQLite/PostgreSQL in production)
const STORE_PATH = path.join(__dirname, "../../store/reasoning_bank.json");
const cache      = new NodeCache({ stdTTL: 3600 });

// Load/save helpers
function loadBank() {
  try {
    if (fs.existsSync(STORE_PATH)) {
      return JSON.parse(fs.readFileSync(STORE_PATH, "utf8"));
    }
  } catch {}
  return { entries: [], version: 1 };
}

function saveBank(bank) {
  try {
    fs.mkdirSync(path.dirname(STORE_PATH), { recursive: true });
    fs.writeFileSync(STORE_PATH, JSON.stringify(bank, null, 2));
  } catch (e) {
    logger.error(`ReasoningBank save error: ${e.message}`);
  }
}

// Query categories for routing
const CATEGORIES = {
  "kalia|farmer|agriculture|crop|seed":              "agriculture_scheme",
  "bsky|health|hospital|disease|medical|treatment":  "health_scheme",
  "land|bhulekh|mutation|ror|plot|khata|survey":     "land_revenue",
  "income certificate|caste certificate|residence":  "certificates",
  "scholarship|sc|st|obc|tribal|welfare":            "welfare_scheme",
  "ration|pds|food|antyodaya":                       "food_welfare",
  "flood|cyclone|disaster|relief|compensation":      "disaster_relief",
  "birth|death|marriage certificate":                "civil_registration",
  "pmay|housing|awas|patta":                         "housing",
  "pension|widow|disability|ssepd":                  "social_protection",
};

function classifyQuery(query) {
  const q = query.toLowerCase();
  for (const [pattern, category] of Object.entries(CATEGORIES)) {
    if (pattern.split("|").some(kw => q.includes(kw))) return category;
  }
  return "general";
}

function hashQuery(query) {
  return crypto
    .createHash("md5")
    .update(query.toLowerCase().replace(/\s+/g, " ").trim())
    .digest("hex")
    .slice(0, 12);
}

/**
 * Look up a successful strategy for this query
 * Returns the best matching strategy or null
 */
function lookupStrategy(query) {
  const category = classifyQuery(query);
  const cacheKey = `rb:${category}`;
  const cached   = cache.get(cacheKey);
  if (cached) return cached;

  const bank = loadBank();
  const candidates = bank.entries.filter(e =>
    e.category === category &&
    e.outcomeRating >= 0.7 &&
    e.useCount > 0
  );

  if (!candidates.length) return null;

  // Return highest-rated strategy for this category
  candidates.sort((a, b) => (b.outcomeRating * b.useCount) - (a.outcomeRating * a.useCount));
  const best = candidates[0];

  cache.set(cacheKey, best, 600); // cache 10 min
  logger.info(`ReasoningBank hit: category=${category} strategy=${best.id} rating=${best.outcomeRating}`);
  return best;
}

/**
 * Store a new strategy after a successful query
 * Called after agent completes a query
 */
function storeStrategy({ query, queryHash, category, strategy, outcomeRating = 0.5, adminVerified = false }) {
  const bank = loadBank();

  // Check if similar entry exists — update it instead
  const existing = bank.entries.find(e => e.queryHash === queryHash);
  if (existing) {
    existing.useCount += 1;
    existing.lastUsed  = new Date().toISOString();
    // Weighted average of ratings
    existing.outcomeRating = (existing.outcomeRating * 0.8) + (outcomeRating * 0.2);
    saveBank(bank);
    return existing.id;
  }

  const entry = {
    id:           crypto.randomUUID(),
    queryHash:    queryHash || hashQuery(query),
    queryExample: query.slice(0, 100),
    category:     category || classifyQuery(query),
    strategy,
    outcomeRating,
    adminVerified,
    useCount:     1,
    createdAt:    new Date().toISOString(),
    lastUsed:     new Date().toISOString(),
  };

  bank.entries.push(entry);

  // Keep max 5000 entries (prune lowest rated)
  if (bank.entries.length > 5000) {
    bank.entries.sort((a, b) => b.outcomeRating - a.outcomeRating);
    bank.entries = bank.entries.slice(0, 4000);
  }

  saveBank(bank);
  cache.del(`rb:${entry.category}`);
  logger.info(`ReasoningBank: stored strategy for category=${entry.category}`);
  return entry.id;
}

/**
 * Update rating from citizen feedback (thumbs up/down)
 * Called when citizen rates an answer
 */
function updateRating(strategyId, rating) {
  const bank = loadBank();
  const entry = bank.entries.find(e => e.id === strategyId);
  if (!entry) return;

  // rating: 1 = helpful, -1 = not helpful
  const delta = rating === 1 ? 0.1 : -0.15;
  entry.outcomeRating = Math.max(0, Math.min(1, entry.outcomeRating + delta));
  saveBank(bank);
  cache.del(`rb:${entry.category}`);
  logger.info(`ReasoningBank: rating updated for ${strategyId} → ${entry.outcomeRating.toFixed(2)}`);
}

/**
 * Admin marks a strategy as verified (high trust)
 */
function verifyStrategy(strategyId) {
  const bank = loadBank();
  const entry = bank.entries.find(e => e.id === strategyId);
  if (!entry) return;
  entry.adminVerified = true;
  entry.outcomeRating = Math.max(entry.outcomeRating, 0.9);
  saveBank(bank);
  cache.del(`rb:${entry.category}`);
}

function getStats() {
  const bank = loadBank();
  const byCategory = {};
  bank.entries.forEach(e => {
    byCategory[e.category] = (byCategory[e.category] || 0) + 1;
  });
  return {
    totalStrategies: bank.entries.length,
    byCategory,
    avgRating: bank.entries.length
      ? (bank.entries.reduce((s, e) => s + e.outcomeRating, 0) / bank.entries.length).toFixed(2)
      : 0,
    adminVerified: bank.entries.filter(e => e.adminVerified).length,
  };
}

module.exports = { lookupStrategy, storeStrategy, updateRating, verifyStrategy, getStats, classifyQuery, hashQuery };
