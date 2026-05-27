const express = require("express");
const router  = express.Router();
const multer  = require("multer");
const { v4: uuidv4 } = require("uuid");
const { runAgent }            = require("../agents/ragAgent");
const { processQuery, translateAnswer } = require("../services/translation");
const { speechToText, textToSpeech }   = require("../services/voice");
const { updateRating }        = require("../services/reasoningBank");
const { logQuery }            = require("../middleware/logger");

const upload   = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });
const sessions = new Map();

// ── POST /api/chat — text query ────────────────────────────────────────────
router.post("/", async (req, res) => {
  const { message, sessionId, language, includeTTS = false } = req.body;
  if (!message?.trim()) return res.status(400).json({ error: "Message required" });
  if (message.length > 1500) return res.status(400).json({ error: "Message too long" });

  const sid = sessionId || uuidv4();
  if (!sessions.has(sid)) sessions.set(sid, { history: [], createdAt: Date.now() });
  const session = sessions.get(sid);

  try {
    const t0 = Date.now();

    // Auto-detect language if not provided
    const { queryEn, detectedLang } = await processQuery(message.trim());
    const lang = language || detectedLang;

    // Run agent with English query (best retrieval)
    const result = await runAgent(queryEn, session.history.slice(-20), lang);

    // Translate answer back to detected language
    const answerInLang = lang !== "en"
      ? await translateAnswer(result.answer, lang)
      : result.answer;

    session.history.push(
      { role: "user",      content: queryEn },
      { role: "assistant", content: result.answer }
    );

    // Session cleanup
    if (sessions.size > 500) {
      const cutoff = Date.now() - 7200000;
      for (const [k,v] of sessions) if (v.createdAt < cutoff) sessions.delete(k);
    }

    // Audit log
    logQuery({
      sessionId:    sid,
      queryText:    message.trim(),
      queryLang:    lang,
      responseText: result.answer,
      sourcesCited: result.sources?.map(s => s.url),
      confidence:   result.storeStats?.topScore,
      durationMs:   Date.now() - t0,
      channel:      "web",
    });

    // Optional TTS in response
    let audioBase64 = null;
    if (includeTTS && answerInLang) {
      try { audioBase64 = await textToSpeech(answerInLang.slice(0, 1000), lang); }
      catch {}
    }

    res.json({
      sessionId:     sid,
      answer:        answerInLang,
      answerEn:      result.answer,
      thinking:      result.thinking,
      sources:       result.sources,
      steps:         result.steps,
      category:      result.category,
      strategyId:    result.strategyId,
      localRAGUsed:  result.localRAGUsed,
      webSearchUsed: result.webSearchUsed,
      newsUsed:      result.newsUsed,
      storeStats:    result.storeStats,
      fromCache:     result.fromCache,
      detectedLang:  lang,
      duration:      Date.now() - t0,
      audio:         audioBase64,      // base64 MP3 if requested
      timestamp:     result.timestamp,
    });

  } catch (err) {
    console.error("[CHAT]", err.message);
    const userMsg = err.message?.includes("insufficient_quota")
      ? "OpenAI quota exceeded — add billing at platform.openai.com/settings/billing"
      : err.message?.includes("not configured")
      ? err.message
      : "Failed to process query. Please try again.";
    res.status(500).json({ error: userMsg });
  }
});

// ── POST /api/chat/voice — audio query ────────────────────────────────────
router.post("/voice", upload.single("audio"), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "No audio file" });

  const langHint = req.body.lang || "en";
  const sid      = req.body.sessionId || uuidv4();

  try {
    // STT
    const sttResult = await speechToText(
      req.file.buffer.toString("base64"),
      langHint,
      req.body.encoding || "WEBM_OPUS"
    );

    if (!sttResult.text?.trim()) {
      return res.status(400).json({ error: "Could not recognise speech. Please try again." });
    }

    // Process as text query
    const { queryEn, detectedLang } = await processQuery(sttResult.text);
    const result = await runAgent(queryEn, [], detectedLang);
    const answerInLang = detectedLang !== "en"
      ? await translateAnswer(result.answer, detectedLang)
      : result.answer;

    // TTS — voice queries always get audio response
    let audioBase64 = null;
    try { audioBase64 = await textToSpeech(answerInLang.slice(0, 2000), detectedLang); }
    catch {}

    res.json({
      sessionId:    sid,
      transcribed:  sttResult.text,
      queryEn,
      detectedLang,
      answer:       answerInLang,
      audio:        audioBase64,
      sources:      result.sources,
      storeStats:   result.storeStats,
    });

  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── POST /api/chat/feedback — citizen rates an answer ─────────────────────
router.post("/feedback", (req, res) => {
  const { strategyId, rating, sessionId } = req.body;
  // rating: 1 = helpful, -1 = not helpful
  if (strategyId && rating) {
    updateRating(strategyId, rating);
  }
  logQuery({ sessionId, queryText: "feedback", queryLang: "en",
             responseText: "", channel: "web", feedback: rating });
  res.json({ success: true });
});

// ── DELETE /api/chat/:sid ─────────────────────────────────────────────────
router.delete("/:sid", (req, res) => {
  sessions.delete(req.params.sid);
  res.json({ success: true });
});

module.exports = router;
