import React, { useEffect, useRef, useState } from "react";
import { useChat } from "../hooks/useChat";
import Sidebar from "../components/Sidebar";
import ChatMessage from "../components/ChatMessage";
import TypingIndicator from "../components/TypingIndicator";
import ChatInput from "../components/ChatInput";

const s = {
  page:   { display:"flex", height:"100vh", overflow:"hidden", backgroundImage: "url(/odisha-gov-bg.png)", backgroundSize: "cover", backgroundPosition: "center", backgroundAttachment: "fixed" },
  pageOverlay: { position:"absolute", top:0, left:0, right:0, bottom:0, backgroundColor: "rgba(0, 0, 0, 0.3)", pointerEvents: "none" },
  main:   { flex:1, display:"flex", flexDirection:"column", minWidth:0, overflow:"hidden", position:"relative", zIndex:10 },
  topbar: { padding:"11px 18px", borderBottom:"1px solid var(--border)", background:"var(--surface)", display:"flex", alignItems:"center", justifyContent:"space-between", flexShrink:0 },
  tbL:    { display:"flex", alignItems:"center", gap:8 },
  dot:    { width:8, height:8, borderRadius:"50%", background:"#1d9e75", flexShrink:0 },
  title:  { fontSize:14, fontWeight:600, color:"var(--text-1)" },
  model:  { fontSize:11, color:"var(--text-3)", background:"var(--border)", padding:"2px 7px", borderRadius:8 },
  reset:  { border:"1px solid var(--border-md)", background:"none", borderRadius:6, padding:"5px 10px", fontSize:12, color:"var(--text-2)", cursor:"pointer" },
  msgs:   { flex:1, overflowY:"auto", padding:"20px 18px", display:"flex", flexDirection:"column", gap:16 },
  status: { padding:"4px 18px", borderTop:"1px solid var(--border)", background:"var(--surface)", fontSize:11, color:"#1d9e75", display:"flex", alignItems:"center", gap:6 },
};

export default function ChatPage() {
  const { messages, loading, agentStatus, error, sendMessage, reset } = useChat();
  const [language, setLanguage] = useState("en");
  const bottomRef = useRef();

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages, loading]);

  const handleSend = (text, lang) => sendMessage(text, lang || language);

  return (
    <div style={s.page}>
      <Sidebar onQuery={q => handleSend(q, language)} loading={loading} />

      <div style={s.main}>
        <header style={s.topbar}>
          <div style={s.tbL}>
            <div style={s.dot} />
            <div style={s.title}>Citizen AI Assistant</div>
            <div style={s.model}>Knowledge Graph · GPT-4o · Local RAG</div>
          </div>
          <button style={s.reset} onClick={reset}>↺ New chat</button>
        </header>

        <div style={s.msgs}>
          {messages.map(m => <ChatMessage key={m.id} message={m} />)}
          {loading && <TypingIndicator status={agentStatus} />}
          <div ref={bottomRef} />
        </div>

        {agentStatus && !loading && (
          <div style={s.status}>✓ {agentStatus}</div>
        )}

        <ChatInput onSend={handleSend} loading={loading} language={language} setLanguage={setLanguage} />
      </div>
    </div>
  );
}
