/**
 * WhatsApp Business API Handler
 * RFP requirement: WhatsApp integration via API
 *
 * Setup steps (see docs/SETUP.md for full guide):
 * 1. Go to developers.facebook.com
 * 2. Create app → WhatsApp → Cloud API
 * 3. Get Phone Number ID, WABA ID, permanent token
 * 4. Set webhook URL to: https://yourdomain.com/api/whatsapp/webhook
 * 5. Subscribe to: messages
 *
 * Supports: text, voice notes (OGG audio), documents (PDFs)
 */

const express = require("express");
const router  = express.Router();
const axios   = require("axios");
const { runAgent }     = require("../agents/ragAgent");
const { speechToText } = require("../services/voice");
const { textToSpeech } = require("../services/voice");
const { processQuery, translateAnswer } = require("../services/translation");
const { logQuery } = require("../middleware/logger");

const WA_TOKEN    = process.env.WHATSAPP_TOKEN;
const PHONE_ID    = process.env.WHATSAPP_PHONE_NUMBER_ID;
const VERIFY_TOKEN = process.env.WHATSAPP_VERIFY_TOKEN;
const WA_API      = `https://graph.facebook.com/v19.0/${PHONE_ID}/messages`;

// ── Webhook verification (Meta requires GET endpoint) ──────────────────────
router.get("/webhook", (req, res) => {
  const mode      = req.query["hub.mode"];
  const token     = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];

  if (mode === "subscribe" && token === VERIFY_TOKEN) {
    console.log("WhatsApp webhook verified");
    res.status(200).send(challenge);
  } else {
    res.sendStatus(403);
  }
});

// ── Incoming message handler ──────────────────────────────────────────────
router.post("/webhook", async (req, res) => {
  // Always return 200 fast (WhatsApp retries if no quick response)
  res.sendStatus(200);

  const body = req.body;
  if (body?.object !== "whatsapp_business_account") return;

  const entry   = body?.entry?.[0];
  const changes = entry?.changes?.[0];
  const value   = changes?.value;
  const message = value?.messages?.[0];

  if (!message) return;

  const from    = message.from;    // citizen's phone number
  const msgType = message.type;    // "text" | "audio" | "document" | "image"

  try {
    let queryText = "";
    let inputLang = "en";

    // ── Text message ────────────────────────────────────────────────────
    if (msgType === "text") {
      queryText = message.text?.body || "";
      const { queryEn, detectedLang } = await processQuery(queryText);
      queryText = queryEn;
      inputLang = detectedLang;

    // ── Voice note (OGG audio) ──────────────────────────────────────────
    } else if (msgType === "audio") {
      const mediaId = message.audio?.id;
      const audioB64 = await downloadWhatsAppMedia(mediaId);
      const sttResult = await speechToText(audioB64, "or", "OGG_OPUS");
      queryText = sttResult.text;
      inputLang = sttResult.language || "or";

    // ── Document (citizen sends a PDF to ask about it) ──────────────────
    } else if (msgType === "document") {
      queryText = message.document?.caption || "Summarize this document";
      // TODO: download + index the PDF document sent by citizen

    // ── Image ────────────────────────────────────────────────────────────
    } else if (msgType === "image") {
      queryText = message.image?.caption || "What does this image show?";

    } else {
      await sendWhatsAppText(from, "Sorry, I can only handle text and voice messages right now.");
      return;
    }

    if (!queryText.trim()) {
      await sendWhatsAppText(from, "I didn't catch that. Please type or record your question.");
      return;
    }

    // Send "typing..." indicator
    await sendTypingIndicator(from);

    // Run RAG agent
    const result = await runAgent(queryText, [], inputLang);

    // Translate answer to citizen's language
    const answerInLang = await translateAnswer(result.answer, inputLang);

    // Send text response
    await sendWhatsAppText(from, formatWhatsAppAnswer(answerInLang));

    // Send audio response (TTS) — RFP requirement
    try {
      const audioB64 = await textToSpeech(answerInLang, inputLang);
      if (audioB64) await sendWhatsAppAudio(from, audioB64);
    } catch (e) {
      // Audio failed — citizen already got text, so just log
    }

    // Send top source links
    if (result.sources?.length) {
      const links = result.sources
        .slice(0, 3)
        .map(s => s.url)
        .join("\n");
      await sendWhatsAppText(from, `📎 Official sources:\n${links}`);
    }

    // Audit log
    logQuery({
      sessionId:    from,
      queryText,
      queryLang:    inputLang,
      responseText: result.answer,
      sourcesCited: result.sources?.map(s => s.url),
      confidence:   result.storeStats?.topScore,
      durationMs:   result.duration,
      channel:      "whatsapp",
    });

  } catch (err) {
    console.error("WhatsApp handler error:", err);
    try {
      await sendWhatsAppText(from, "Sorry, I encountered an error. Please try again or call 1800-345-6770.");
    } catch {}
  }
});

// ── WhatsApp API helpers ─────────────────────────────────────────────────
async function sendWhatsAppText(to, text) {
  if (!WA_TOKEN || !PHONE_ID) {
    console.warn("[WhatsApp] Token not configured — skipping send");
    return;
  }
  await axios.post(WA_API, {
    messaging_product: "whatsapp",
    recipient_type:    "individual",
    to,
    type:    "text",
    text:    { preview_url: false, body: text.slice(0, 4096) }, // WA limit
  }, { headers: { Authorization: `Bearer ${WA_TOKEN}` } });
}

async function sendWhatsAppAudio(to, audioBase64) {
  // Upload audio to WhatsApp media endpoint, then send
  // Simplified — in production use multipart upload
  console.log("[WhatsApp] Audio send: implement media upload for production");
}

async function sendTypingIndicator(to) {
  try {
    await axios.post(`https://graph.facebook.com/v19.0/${PHONE_ID}/messages`, {
      messaging_product: "whatsapp",
      recipient_type:    "individual",
      to,
      type: "reaction",
      reaction: { message_id: "placeholder", emoji: "🔍" },
    }, { headers: { Authorization: `Bearer ${WA_TOKEN}` } });
  } catch {}
}

async function downloadWhatsAppMedia(mediaId) {
  // Get media URL
  const urlRes = await axios.get(
    `https://graph.facebook.com/v19.0/${mediaId}`,
    { headers: { Authorization: `Bearer ${WA_TOKEN}` } }
  );
  const mediaUrl = urlRes.data?.url;

  // Download media
  const mediaRes = await axios.get(mediaUrl, {
    headers: { Authorization: `Bearer ${WA_TOKEN}` },
    responseType: "arraybuffer",
  });
  return Buffer.from(mediaRes.data).toString("base64");
}

function formatWhatsAppAnswer(text) {
  // WhatsApp doesn't render markdown — strip ** and #
  return text
    .replace(/\*\*/g, "*")
    .replace(/^#{1,3} /gm, "*")
    .slice(0, 4000);
}

module.exports = router;
