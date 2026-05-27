/**
 * LLM Provider Abstraction
 * Supports: OpenAI GPT-4o | Google Gemini | Azure OpenAI
 * Switch via LLM_PROVIDER env var
 * Production must use Gemini (MeitY compliant via Google Cloud India)
 */

const { logger } = require("../middleware/logger");

let _client = null;

function getClient() {
  if (_client) return _client;
  const provider = process.env.LLM_PROVIDER || "openai";

  if (provider === "openai") {
    const OpenAI = require("openai");
    _client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    logger.info("LLM provider: OpenAI GPT-4o (dev mode - NOT MeitY compliant)");

  } else if (provider === "gemini") {
    // Google Vertex AI — MeitY compliant (Mumbai region)
    // npm install @google-cloud/aiplatform
    logger.info("LLM provider: Google Gemini via Vertex AI (MeitY compliant)");
    // Placeholder — add @google-cloud/aiplatform SDK when deploying to GCP
    _client = { type: "gemini" };

  } else if (provider === "azure") {
    const OpenAI = require("openai");
    _client = new OpenAI({
      apiKey:  process.env.AZURE_OPENAI_KEY,
      baseURL: `${process.env.AZURE_OPENAI_ENDPOINT}/openai/deployments/${process.env.AZURE_OPENAI_DEPLOYMENT}`,
      defaultQuery: { "api-version": "2024-02-15-preview" },
      defaultHeaders: { "api-key": process.env.AZURE_OPENAI_KEY },
    });
    logger.info("LLM provider: Azure OpenAI Central India (MeitY compliant)");
  }

  return _client;
}

/**
 * Unified chat completion function
 * Same interface regardless of provider
 */
async function chatCompletion({ system, messages, tools, toolChoice, maxTokens = 4000, temperature = 0.1 }) {
  const provider = process.env.LLM_PROVIDER || "openai";
  const client   = getClient();

  if (provider === "openai" || provider === "azure") {
    const msgs = [
      { role: "system", content: system },
      ...messages,
    ];
    const params = {
      model:      process.env.LLM_MODEL || "gpt-4o",
      messages:   msgs,
      max_tokens: maxTokens,
      temperature,
    };
    if (tools?.length)  params.tools = tools;
    if (toolChoice)     params.tool_choice = toolChoice;

    const res = await client.chat.completions.create(params);
    return {
      content:    res.choices[0].message.content || "",
      toolCalls:  res.choices[0].message.tool_calls || [],
      finishReason: res.choices[0].finish_reason,
      raw:        res.choices[0].message,
    };

  } else if (provider === "gemini") {
    // TODO: implement Gemini Vertex AI call when deploying to GCP
    // The interface stays the same — just swap this block
    throw new Error("Gemini provider not yet configured. Set up Google Cloud credentials.");
  }
}

module.exports = { chatCompletion, getClient };
