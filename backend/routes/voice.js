/**
 * Voice API Routes
 * POST /api/voice/stt  — convert audio to text
 * POST /api/voice/tts  — convert text to audio
 */

const express  = require("express");
const router   = express.Router();
const multer   = require("multer");
const { speechToText, textToSpeech, audioBase64ToBuffer } = require("../services/voice");
const { logger } = require("../middleware/logger");

const upload = multer({
  storage: multer.memoryStorage(),
  limits:  { fileSize: 10 * 1024 * 1024 }, // 10MB max
  fileFilter: (req, file, cb) => {
    const allowed = ["audio/webm", "audio/ogg", "audio/mp4", "audio/wav", "audio/mpeg"];
    cb(null, allowed.includes(file.mimetype));
  },
});

// POST /api/voice/stt — Speech to Text
// Body: multipart/form-data with audio file + lang field
router.post("/stt", upload.single("audio"), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "No audio file provided" });

  const lang     = req.body.lang || "en";
  const encoding = req.body.encoding || "WEBM_OPUS";

  try {
    const audioBase64 = req.file.buffer.toString("base64");
    const result = await speechToText(audioBase64, lang, encoding);

    logger.info(`STT: lang=${lang} confidence=${result.confidence?.toFixed(2)} chars=${result.text.length}`);
    res.json({
      text:       result.text,
      confidence: result.confidence,
      language:   result.language,
    });
  } catch (err) {
    logger.error(`STT route error: ${err.message}`);
    if (err.message.includes("not configured")) {
      return res.status(503).json({
        error: "Voice service not configured. Set GOOGLE_STT_KEY in .env",
        setup: "See docs/SETUP.md Step 3 for Google Cloud STT setup"
      });
    }
    res.status(500).json({ error: err.message });
  }
});

// POST /api/voice/tts — Text to Speech
// Body: JSON { text, lang }
router.post("/tts", async (req, res) => {
  const { text, lang = "en" } = req.body;
  if (!text?.trim()) return res.status(400).json({ error: "No text provided" });

  try {
    const audioBase64 = await textToSpeech(text, lang);
    if (!audioBase64) {
      return res.status(503).json({
        error: "TTS service not configured or failed",
        setup: "See docs/SETUP.md Step 3 for Google Cloud TTS setup"
      });
    }

    const audioBuffer = audioBase64ToBuffer(audioBase64);
    res.set({
      "Content-Type":   "audio/mpeg",
      "Content-Length": audioBuffer.length,
      "Cache-Control":  "no-store",
    });
    res.send(audioBuffer);
  } catch (err) {
    logger.error(`TTS route error: ${err.message}`);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
