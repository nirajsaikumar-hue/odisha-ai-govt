/**
 * Voice Service — Speech-to-Text + Text-to-Speech
 * RFP requirement: Voice input/output in Odia, Hindi, English
 *
 * STT: Google Cloud Speech-to-Text API
 *      Supports: or-IN (Odia), hi-IN (Hindi), en-IN (English)
 *      Setup: console.cloud.google.com → Speech-to-Text API
 *
 * TTS: Google Cloud Text-to-Speech API
 *      Odia: or-IN-Standard-A (or WaveNet when available)
 *      Hindi: hi-IN-Wavenet-A
 *      English: en-IN-Wavenet-A
 *      Setup: console.cloud.google.com → Text-to-Speech API
 */

const axios  = require("axios");
const { logger } = require("../middleware/logger");

const STT_KEY = process.env.GOOGLE_STT_KEY;
const TTS_KEY = process.env.GOOGLE_TTS_KEY;

// Voice configs per language
const TTS_VOICES = {
  "or": { languageCode: "or-IN", name: "or-IN-Standard-A", ssmlGender: "FEMALE" },
  "hi": { languageCode: "hi-IN", name: "hi-IN-Wavenet-A",  ssmlGender: "FEMALE" },
  "en": { languageCode: "en-IN", name: "en-IN-Wavenet-A",  ssmlGender: "FEMALE" },
};

const STT_CONFIGS = {
  "or": { languageCode: "or-IN", alternativeLanguageCodes: ["hi-IN", "en-IN"] },
  "hi": { languageCode: "hi-IN", alternativeLanguageCodes: ["en-IN"] },
  "en": { languageCode: "en-IN", alternativeLanguageCodes: ["hi-IN"] },
};

/**
 * Convert audio bytes to text
 * audioBase64: base64-encoded audio (WebM/OPUS from browser, or MP3 from WhatsApp)
 * hint: language hint from UI ("or"|"hi"|"en")
 */
async function speechToText(audioBase64, langHint = "en", audioEncoding = "WEBM_OPUS") {
  if (!STT_KEY) {
    throw new Error("GOOGLE_STT_KEY not configured. See .env.example.");
  }

  const sttConfig = STT_CONFIGS[langHint] || STT_CONFIGS["en"];
  const payload = {
    config: {
      encoding:        audioEncoding,   // WEBM_OPUS | OGG_OPUS | MP3 | LINEAR16
      sampleRateHertz: 48000,
      languageCode:    sttConfig.languageCode,
      alternativeLanguageCodes: sttConfig.alternativeLanguageCodes,
      model:           "latest_long",
      enableAutomaticPunctuation: true,
      useEnhanced:     true,
    },
    audio: { content: audioBase64 },
  };

  try {
    const res = await axios.post(
      `https://speech.googleapis.com/v1/speech:recognize?key=${STT_KEY}`,
      payload,
      { timeout: 30000 }
    );

    const results = res.data?.results || [];
    if (!results.length) return { text: "", confidence: 0 };

    const best = results[0].alternatives[0];
    return {
      text:       best.transcript || "",
      confidence: best.confidence || 0,
      language:   results[0].languageCode || langHint,
    };
  } catch (err) {
    logger.error(`STT error: ${err.response?.data?.error?.message || err.message}`);
    throw new Error(`Speech recognition failed: ${err.message}`);
  }
}

/**
 * Convert text to speech audio
 * Returns base64-encoded MP3 audio
 */
async function textToSpeech(text, lang = "en") {
  if (!TTS_KEY) {
    throw new Error("GOOGLE_TTS_KEY not configured. See .env.example.");
  }
  if (!text?.trim()) return null;

  const voice = TTS_VOICES[lang] || TTS_VOICES["en"];

  // Limit to 4800 chars (Google TTS limit is 5000 bytes)
  const truncated = text.slice(0, 4800);

  const payload = {
    input:        { text: truncated },
    voice,
    audioConfig:  {
      audioEncoding:   "MP3",
      speakingRate:    0.9,     // slightly slower for clarity
      pitch:           0.0,
      volumeGainDb:    0.0,
      effectsProfileId: ["handset-class-device"], // optimized for mobile/WhatsApp
    },
  };

  try {
    const res = await axios.post(
      `https://texttospeech.googleapis.com/v1/text:synthesize?key=${TTS_KEY}`,
      payload,
      { timeout: 15000 }
    );
    return res.data?.audioContent || null; // base64 MP3
  } catch (err) {
    logger.error(`TTS error: ${err.response?.data?.error?.message || err.message}`);
    return null; // Fail gracefully — citizen still gets text response
  }
}

/**
 * Convert base64 audio to Buffer for sending in HTTP responses
 */
function audioBase64ToBuffer(base64Audio) {
  return Buffer.from(base64Audio, "base64");
}

module.exports = { speechToText, textToSpeech, audioBase64ToBuffer };
