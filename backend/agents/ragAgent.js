/**
 * RAG Agent v4 — Full Production Pipeline
 * ========================================
 * Query flow:
 *  0. ReasoningBank  → retrieve past successful strategy
 *  1. Local store    → vector + keyword + registry search
 *  2. News archive   → check recent announcements
 *  3. LLM synthesis  → GPT-4o / Gemini reasons over all context
 *  4. Web fallback   → if local confidence < threshold
 *  5. Store strategy → ReasoningBank learns from this query
 */

const NodeCache = require("node-cache");
const axios     = require("axios");
const cheerio   = require("cheerio");
const { chatCompletion }              = require("../services/llmProvider");
const { lookupStrategy, storeStrategy, classifyQuery, hashQuery } = require("../services/reasoningBank");
const { searchNews }                  = require("../services/newsFeed");
const { logQuery }                    = require("../middleware/logger");
const { GOVT_SOURCES, SYSTEM_PROMPT } = require("../config/sources");

const cache     = new NodeCache({ stdTTL: parseInt(process.env.CACHE_TTL) || 3600 });
const STORE_API = process.env.STORE_API_URL || "http://localhost:5001";
const CONF_THR  = parseFloat(process.env.CONFIDENCE_THRESHOLD) || 0.55;

// ── Local store query ──────────────────────────────────────────────────────
async function queryLocalStore(query) {
  try {
    const res = await axios.post(`${STORE_API}/search`, { query, k: 8 }, { timeout: 5000 });
    return res.data;
  } catch {
    return null;
  }
}

// ── Web search fallback ────────────────────────────────────────────────────
async function webSearch(query) {
  try {
    const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query + " odisha government official")}`;
    const res = await axios.get(url, {
      headers: { "User-Agent": "Mozilla/5.0" },
      timeout: 10000,
    });
    const $ = cheerio.load(res.data);
    const results = [];
    $(".result").each((i, el) => {
      if (results.length >= 5) return false;
      const title   = $(el).find(".result__title").text().trim();
      const snippet = $(el).find(".result__snippet").text().trim();
      const rawUrl  = $(el).find(".result__url").text().trim();
      if (title && snippet) results.push({ title, snippet, url: rawUrl });
    });
    return results.map((r, i) => `[${i+1}] ${r.title}\n${r.url}\n${r.snippet}`).join("\n\n");
  } catch (e) {
    return `Web search unavailable: ${e.message}`;
  }
}

// ── Build context from local store results ─────────────────────────────────
function buildLocalContext(storeResult, strategy) {
  if (!storeResult?.results?.length) return null;
  const lines = [];

  if (strategy) {
    lines.push(`=== AGENT STRATEGY (from ReasoningBank) ===`);
    lines.push(`Category: ${strategy.category}`);
    if (strategy.strategy?.hint) lines.push(`Hint: ${strategy.strategy.hint}`);
    lines.push("");
  }

  if (storeResult.registry_hit) {
    const r = storeResult.registry_hit;
    lines.push(`=== SCHEME REGISTRY: ${r.scheme} ===`);
    lines.push(`Department: ${r.department}`);
    if (r.nav_paths?.length) lines.push(`Path: ${r.nav_paths[0]}`);
    if (r.sources?.length)   lines.push(`Sources: ${r.sources.join(", ")}`);
    lines.push(`Content: ${r.sample}`);
    lines.push("");
  }

  lines.push("=== RETRIEVED CHUNKS (local knowledge store) ===");
  storeResult.results.slice(0, 6).forEach((r, i) => {
    lines.push(`\n[${i+1}] Score: ${r.score} | Type: ${r.doc_type?.toUpperCase()}`);
    lines.push(`Citation: ${r.citation}`);
    if (r.page_num) lines.push(`PDF Page: ${r.page_num}`);
    lines.push(`Content: ${r.content}`);
  });

  return lines.join("\n");
}

// ── Main agent ─────────────────────────────────────────────────────────────
async function runAgent(userMessage, conversationHistory = [], language = "en") {
  const t0       = Date.now();
  const cacheKey = `v4:${language}:${userMessage.toLowerCase().trim().slice(0, 80)}`;

  // Cache hit
  const cached = cache.get(cacheKey);
  if (cached && !conversationHistory.length) return { ...cached, fromCache: true };

  const category   = classifyQuery(userMessage);
  const qHash      = hashQuery(userMessage);
  const steps      = [];
  let thinkingLog  = `Query: "${userMessage.slice(0,80)}"\nCategory: ${category}\n`;
  let localCtx     = null;
  let webCtx       = null;
  let storeResult  = null;
  let newsResults  = [];
  let strategy     = null;

  // Step 0: ReasoningBank
  strategy = lookupStrategy(userMessage);
  if (strategy) {
    thinkingLog += `\nReasoningBank: found strategy (rating=${strategy.outcomeRating?.toFixed(2)})\n`;
    steps.push({ type: "reasoning_bank_hit", category, rating: strategy.outcomeRating });
  } else {
    steps.push({ type: "reasoning_bank_miss", category });
  }

  // Step 1: Local store
  storeResult = await queryLocalStore(userMessage);
  if (storeResult?.results?.length) {
    const topScore = storeResult.results[0].score || 0;
    localCtx = buildLocalContext(storeResult, strategy);
    thinkingLog += `\nLocal store: ${storeResult.results.length} chunks, top score ${topScore.toFixed(3)}\n`;
    steps.push({ type: "local_search", results: storeResult.results.length, topScore });

    if (topScore < CONF_THR) {
      thinkingLog += `Low confidence (${topScore} < ${CONF_THR}) → triggering web search\n`;
      webCtx = await webSearch(userMessage);
      steps.push({ type: "web_search", reason: "low_confidence" });
    }
  } else {
    thinkingLog += "\nLocal store: no results → web search fallback\n";
    webCtx = await webSearch(userMessage);
    steps.push({ type: "web_search", reason: "no_local_results" });
  }

  // Step 2: News archive
  newsResults = searchNews(userMessage, 3);
  if (newsResults.length) {
    thinkingLog += `\nNews archive: ${newsResults.length} relevant articles\n`;
    steps.push({ type: "news_search", count: newsResults.length });
  }

  // Step 3: Build full context
  const contextParts = [];
  if (localCtx)          contextParts.push(localCtx);
  if (newsResults.length) contextParts.push(
    "=== RECENT NEWS/ANNOUNCEMENTS ===\n" +
    newsResults.map(n => `${n.title}\n${n.pubDate}\n${n.summary}\n${n.url}`).join("\n\n")
  );
  if (webCtx)            contextParts.push(`=== LIVE WEB SEARCH RESULTS ===\n${webCtx}`);
  if (!contextParts.length) contextParts.push("No local context found. Use your knowledge of Odisha government schemes.");

  const langInstr = {
    or: " RESPOND ENTIRELY IN ODIA (ଓଡ଼ିଆ) SCRIPT.",
    hi: " RESPOND ENTIRELY IN HINDI.",
    en: "",
  }[language] || "";

  const userMsgWithCtx = `${userMessage}\n\n---\n${contextParts.join("\n\n---\n")}`;

  // Step 4: LLM synthesis
  const tools = [
    {
      type: "function",
      function: {
        name: "web_search",
        description: "Search official Odisha government websites for additional info.",
        parameters: {
          type: "object",
          properties: { query: { type: "string" } },
          required: ["query"],
        },
      },
    },
  ];

  const messages    = [...conversationHistory, { role: "user", content: userMsgWithCtx }];
  let loopMessages  = messages;
  let finalText     = "";
  let iterations    = 0;

  while (iterations < 5) {
    iterations++;
    const resp = await chatCompletion({
      system:      SYSTEM_PROMPT + langInstr,
      messages:    loopMessages,
      tools:       webCtx ? undefined : tools,  // no extra search if already searched
      toolChoice:  "auto",
      maxTokens:   4000,
      temperature: 0.1,
    });

    if (resp.finishReason === "stop" || !resp.toolCalls?.length) {
      finalText = resp.content || "";
      break;
    }

    // Handle tool calls
    const toolResults = [];
    for (const tc of resp.toolCalls) {
      let args = {};
      try { args = JSON.parse(tc.function.arguments); } catch {}
      const result = await webSearch(args.query || userMessage);
      thinkingLog += `\nExtra web search: "${args.query}"\n`;
      steps.push({ type: "extra_web_search", query: args.query });
      toolResults.push({ role: "tool", tool_call_id: tc.id, content: result });
    }
    loopMessages = [...loopMessages, resp.raw, ...toolResults];
  }

  if (!finalText) {
    finalText = "I searched official Odisha government sources but could not find specific information. Please visit **odisha.gov.in** or call **1800-345-6770** (toll-free).";
  }

  // Step 5: Store strategy in ReasoningBank
  const strategyId = storeStrategy({
    query:        userMessage,
    queryHash:    qHash,
    category,
    strategy: {
      searchTerms:  storeResult?.results?.slice(0,3).map(r => r.content.slice(0,50)),
      sources:      storeResult?.sources_used,
      hint:         `For ${category} queries: check local store first, ${webCtx ? "web search needed" : "local store sufficient"}`,
    },
    outcomeRating: storeResult?.results?.[0]?.score || 0.5,
  });

  const sources  = extractSources(finalText, thinkingLog, storeResult);
  const duration = Date.now() - t0;

  const result = {
    answer:        finalText,
    thinking:      thinkingLog.trim(),
    sources,
    steps,
    category,
    strategyId,
    localRAGUsed:  !!localCtx,
    webSearchUsed: !!webCtx,
    newsUsed:      newsResults.length > 0,
    storeStats:    storeResult ? { found: storeResult.results.length, topScore: storeResult.results[0]?.score } : null,
    fromCache:     false,
    timestamp:     new Date().toISOString(),
    duration,
  };

  if (!conversationHistory.length) cache.set(cacheKey, result);
  return result;
}

function extractSources(answer, thinking, storeResult) {
  const combined = answer + " " + thinking;
  const found    = new Map();

  GOVT_SOURCES.forEach(s => {
    const domain = s.url.replace("https://", "");
    if (combined.toLowerCase().includes(domain)) {
      found.set(s.url, { url: s.url, name: s.name, department: s.department });
    }
  });

  storeResult?.results?.forEach(r => {
    if (r.source_url && !found.has(r.source_url)) {
      found.set(r.source_url, {
        url:      r.source_url,
        name:     r.nav_path || r.site,
        navPath:  r.nav_path,
        docType:  r.doc_type,
        pageNum:  r.page_num,
      });
    }
  });

  return [...found.values()].slice(0, 8);
}

module.exports = { runAgent };
