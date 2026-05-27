import { useState, useRef, useCallback } from "react";
import { v4 as uuidv4 } from "uuid";
import axios from "axios";

const api = axios.create({ baseURL: "/api", timeout: 90000 });

const WELCOME = {
  id: "welcome", role: "assistant",
  content: `Namaskar! I am the **GoOdisha AI Assistant** — the official AI platform for Government of Odisha citizen services.\n\nI can help you with:\n- 🌾 **Welfare schemes** (KALIA, BSKY, Mamata, scholarships)\n- 🏡 **Land & revenue** (Bhulekh, mutation, land records)\n- 📄 **Certificates** (income, caste, residence, birth)\n- 🏥 **Health services** (BSKY cashless treatment)\n- 🍚 **Ration & food** (PDS, ration card)\n- 📰 **Latest news & Government Orders**\n\nYou can **type** or **speak** your query in English, ଓଡ଼ିଆ, or हिन्दी.\nI will show you exactly where each answer comes from.`,
  sources: [], thinking: "", timestamp: new Date().toISOString(),
};

export function useChat() {
  const [messages, setMessages]       = useState([WELCOME]);
  const [loading, setLoading]         = useState(false);
  const [agentStatus, setAgentStatus] = useState("");
  const [error, setError]             = useState(null);
  const sessionId = useRef(uuidv4());

  const add = (msg) => setMessages(p => [...p, { id: uuidv4(), ...msg }]);

  const sendMessage = useCallback(async (text, language = "en", includeTTS = false) => {
    if (!text.trim() || loading) return;
    setError(null);
    add({ role: "user", content: text.trim(), timestamp: new Date().toISOString() });
    setLoading(true);
    setAgentStatus("Detecting language...");

    const timers = [
      setTimeout(() => setAgentStatus("Checking ReasoningBank..."),          600),
      setTimeout(() => setAgentStatus("Searching local knowledge store..."), 1500),
      setTimeout(() => setAgentStatus("Checking news & GOs..."),             3000),
      setTimeout(() => setAgentStatus("Synthesising answer..."),             5000),
      setTimeout(() => setAgentStatus("Almost ready..."),                   10000),
    ];

    try {
      const res = await api.post("/chat", {
        message: text.trim(),
        sessionId: sessionId.current,
        language,
        includeTTS,
      });
      timers.forEach(clearTimeout);
      const result = res.data;

      add({
        role:          "assistant",
        content:       result.answer,
        thinking:      result.thinking,
        sources:       result.sources || [],
        steps:         result.steps   || [],
        category:      result.category,
        strategyId:    result.strategyId,
        localRAGUsed:  result.localRAGUsed,
        webSearchUsed: result.webSearchUsed,
        newsUsed:      result.newsUsed,
        storeStats:    result.storeStats,
        fromCache:     result.fromCache,
        detectedLang:  result.detectedLang,
        audio:         result.audio,
        duration:      result.duration,
        timestamp:     result.timestamp,
      });

      const parts = [];
      if (result.localRAGUsed)  parts.push(`📄 ${result.storeStats?.found || 0} local chunks`);
      if (result.webSearchUsed) parts.push("🌐 web search");
      if (result.newsUsed)      parts.push("📰 news");
      if (result.fromCache)     parts.push("⚡ cached");
      if (result.duration)      parts.push(`${(result.duration/1000).toFixed(1)}s`);
      setAgentStatus(parts.join(" · "));
      setTimeout(() => setAgentStatus(""), 6000);

    } catch (err) {
      timers.forEach(clearTimeout);
      const msg = err.response?.data?.error || "Backend error. Make sure the server is running on port 3001.";
      setError(msg);
      add({ role: "assistant", content: `❌ ${msg}`, isError: true, timestamp: new Date().toISOString() });
      setAgentStatus("");
    } finally {
      setLoading(false);
    }
  }, [loading]);

  const sendFeedback = useCallback(async (strategyId, rating) => {
    try {
      await api.post("/chat/feedback", { strategyId, rating, sessionId: sessionId.current });
    } catch {}
  }, []);

  const reset = useCallback(async () => {
    try { await api.delete(`/chat/${sessionId.current}`); } catch {}
    sessionId.current = uuidv4();
    setMessages([WELCOME]);
    setError(null);
    setAgentStatus("");
  }, []);

  return { messages, loading, agentStatus, error, sendMessage, sendFeedback, reset };
}
