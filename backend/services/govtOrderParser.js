/**
 * Government Order (GO) Parser
 * RFP requirement: Latest GOs from Central and Odisha Govt
 *
 * GOs are special documents:
 * - Have a GO number (e.g. "GO No. 14521/2024-Rev")
 * - Have an effective date
 * - May supersede previous GOs
 * - Must be versioned so latest always wins
 *
 * This parser extracts GO metadata from PDF text
 */

const { logger } = require("../middleware/logger");

// Regex patterns for GO metadata extraction
const GO_PATTERNS = {
  goNumber: [
    /G\.?O\.?\s*(?:No\.?|Number)?\s*[:\-]?\s*([\w\-\/]+\/\d{4})/gi,
    /Government Order\s+(?:No\.?|Number)?\s*[:\-]?\s*([\w\-\/]+)/gi,
    /Circular\s+No\.?\s*[:\-]?\s*([\w\-\/]+\/\d{4})/gi,
  ],
  effectiveDate: [
    /effective(?:\s+from|ly)?\s*[:\-]?\s*(\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{2,4})/gi,
    /w\.?e\.?f\.?\s*[:\-]?\s*(\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{2,4})/gi,
    /with\s+effect\s+from\s*[:\-]?\s*(\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{2,4})/gi,
  ],
  department: [
    /Department\s+of\s+([A-Za-z\s&,]+?)(?:\n|,|\.|Government)/gi,
    /([A-Za-z\s&]+)\s+Department,?\s+Government\s+of\s+Odisha/gi,
  ],
  supersedes: [
    /supersed(?:es?|ing)\s+(?:GO|Government Order|Circular)\s+(?:No\.?\s*)?([\w\-\/]+)/gi,
    /in\s+supersession\s+of\s+(?:GO|Government Order)\s+(?:No\.?\s*)?([\w\-\/]+)/gi,
  ],
  benefitAmount: [
    /(?:Rs\.?|₹|INR)\s*([\d,]+(?:\.\d{2})?)/g,
    /([\d,]+)\s*(?:Rs\.?|₹|INR|rupees)/gi,
  ],
};

/**
 * Extract GO metadata from raw PDF text
 */
function parseGovtOrder(text, filename = "") {
  if (!text || text.length < 100) return null;

  const go = {
    filename,
    goNumber:      extractFirst(text, GO_PATTERNS.goNumber),
    effectiveDate: extractFirst(text, GO_PATTERNS.effectiveDate),
    department:    extractFirst(text, GO_PATTERNS.department)?.trim(),
    supersedes:    extractAll(text, GO_PATTERNS.supersedes),
    benefitAmounts:extractAll(text, GO_PATTERNS.benefitAmount),
    title:         extractTitle(text),
    isGovtOrder:   isGO(text),
    confidence:    0,
  };

  // Calculate confidence score (how sure we are this is a proper GO)
  let score = 0;
  if (go.goNumber)      score += 0.4;
  if (go.effectiveDate) score += 0.2;
  if (go.department)    score += 0.2;
  if (go.isGovtOrder)   score += 0.2;
  go.confidence = score;

  if (score < 0.2) return null; // Not enough GO metadata

  logger.info(`GO parsed: ${go.goNumber || filename} (confidence: ${score.toFixed(1)})`);
  return go;
}

function extractFirst(text, patterns) {
  for (const pattern of patterns) {
    pattern.lastIndex = 0;
    const match = pattern.exec(text);
    if (match?.[1]) return match[1].trim();
  }
  return null;
}

function extractAll(text, patterns) {
  const results = new Set();
  for (const pattern of patterns) {
    pattern.lastIndex = 0;
    let match;
    while ((match = pattern.exec(text)) !== null) {
      if (match[1]) results.add(match[1].trim());
      if (results.size > 10) break;
    }
  }
  return [...results];
}

function extractTitle(text) {
  // First non-empty line after "Government of Odisha" header
  const lines = text.split("\n").map(l => l.trim()).filter(Boolean);
  for (let i = 0; i < Math.min(lines.length, 20); i++) {
    const line = lines[i];
    if (line.length > 15 && line.length < 200 &&
        !line.match(/^(\d|Government of|GOVERNMENT OF|Odisha|Department)/i)) {
      return line;
    }
  }
  return lines[0]?.slice(0, 150) || "";
}

function isGO(text) {
  const indicators = [
    "government of odisha", "government order", "g.o. no", "go no.",
    "by order of governor", "by order", "principal secretary",
    "additional chief secretary", "office memorandum",
  ];
  const lower = text.toLowerCase().slice(0, 2000);
  return indicators.filter(ind => lower.includes(ind)).length >= 2;
}

/**
 * Determine if a new GO supersedes an existing one
 * Returns true if newGO is more recent
 */
function isNewerGO(newGO, existingGO) {
  if (!newGO.effectiveDate || !existingGO.effectiveDate) return true;

  const parseDate = (dateStr) => {
    // Handle formats: DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY
    const parts = dateStr.replace(/[-\.]/g, "/").split("/");
    if (parts.length === 3) {
      const [d, m, y] = parts;
      const year = y.length === 2 ? `20${y}` : y;
      return new Date(`${year}-${m.padStart(2,"0")}-${d.padStart(2,"0")}`);
    }
    return new Date(dateStr);
  };

  return parseDate(newGO.effectiveDate) >= parseDate(existingGO.effectiveDate);
}

module.exports = { parseGovtOrder, isNewerGO };
