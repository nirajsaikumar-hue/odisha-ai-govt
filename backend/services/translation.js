/**
 * Language Detection + Translation Service
 * RFP: multilingual support — English, Odia, Hindi
 *
 * Uses Google Cloud Translation API
 * Fallback: simple heuristic detection when API not configured
 *
 * Setup: console.cloud.google.com → Translation API → Enable → Get key
 */

const axios = require("axios");
const { logger } = require("../middleware/logger");

const GOOGLE_KEY = process.env.GOOGLE_TRANSLATE_KEY;
const BASE_URL   = "https://translation.googleapis.com/language/translate/v2";

// Language code mapping
const LANG_NAMES = {
  "or": "Odia",
  "hi": "Hindi",
  "en": "English",
  "or-IN": "Odia",
  "hi-IN": "Hindi",
  "en-IN": "English",
};

// Simple heuristic detection (works without API key)
function detectLangHeuristic(text) {
  if (!text) return "en";
  // Odia Unicode range: 0B00–0B7F
  const odiaChars = (text.match(/[\u0B00-\u0B7F]/g) || []).length;
  // Devanagari (Hindi): 0900–097F
  const hindiChars = (text.match(/[\u0900-\u097F]/g) || []).length;
  if (odiaChars > 2) return "or";
  if (hindiChars > 2) return "hi";
  return "en";
}

/**
 * Detect language of input text
 * Returns: "en" | "hi" | "or"
 */
async function detectLanguage(text) {
  if (!text?.trim()) return "en";

  // Try heuristic first (instant, no API cost)
  const heuristic = detectLangHeuristic(text);
  if (heuristic !== "en" || !GOOGLE_KEY) return heuristic;

  // Use Google API for English/Latin script detection
  try {
    const res = await axios.post(
      `${BASE_URL}/detect?key=${GOOGLE_KEY}`,
      { q: text.slice(0, 200) },
      { timeout: 3000 }
    );
    const detected = res.data?.data?.detections?.[0]?.[0]?.language || "en";
    // Normalize: Google returns "or" for Odia
    return ["en", "hi", "or"].includes(detected) ? detected : "en";
  } catch (err) {
    logger.warn(`Language detection API failed: ${err.message} — using heuristic`);
    return heuristic;
  }
}

/**
 * Translate text to target language
 * Used to: translate queries to English for retrieval, translate answers back
 */
async function translateText(text, targetLang, sourceLang = null) {
  if (!text?.trim()) return text;
  if (targetLang === sourceLang || targetLang === "en" && sourceLang === "en") return text;
  if (!GOOGLE_KEY) {
    logger.warn("GOOGLE_TRANSLATE_KEY not set — returning original text");
    return text;
  }

  try {
    const params = { q: text, target: targetLang, format: "text" };
    if (sourceLang) params.source = sourceLang;

    const res = await axios.post(`${BASE_URL}?key=${GOOGLE_KEY}`, params, { timeout: 8000 });
    return res.data?.data?.translations?.[0]?.translatedText || text;
  } catch (err) {
    logger.error(`Translation failed: ${err.message}`);
    return text; // Fail gracefully — return original
  }
}

/**
 * Full pipeline:
 * 1. Detect language of user query
 * 2. Translate to English for retrieval
 * 3. (After answer) translate answer back to user's language
 */
async function processQuery(userQuery) {
  const lang = await detectLanguage(userQuery);
  let queryEn = userQuery;

  if (lang !== "en") {
    queryEn = await translateText(userQuery, "en", lang);
    logger.info(`Translated query from ${LANG_NAMES[lang] || lang} to English`);
  }

  return { originalQuery: userQuery, queryEn, detectedLang: lang };
}

async function translateAnswer(answerEn, targetLang) {
  if (targetLang === "en" || !answerEn) return answerEn;
  return await translateText(answerEn, targetLang, "en");
}

module.exports = { detectLanguage, translateText, processQuery, translateAnswer, LANG_NAMES };
