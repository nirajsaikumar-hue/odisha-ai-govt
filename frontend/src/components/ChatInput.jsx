import React, { useState, useRef, useEffect } from "react";
import { useVoiceRecorder } from "../hooks/useVoiceRecorder";

const s = {
  wrap:     { padding:"10px 14px 12px", borderTop:"1px solid var(--border)", background:"var(--surface)" },
  row:      { display:"flex", gap:8, alignItems:"flex-end" },
  ta:       { flex:1, border:"1px solid var(--border-md)", borderRadius:10, padding:"8px 12px", fontSize:13, background:"var(--bg)", color:"var(--text-1)", resize:"none", minHeight:40, maxHeight:120, lineHeight:1.5, outline:"none", transition:"border-color .15s", fontFamily:"var(--font)" },
  acts:     { display:"flex", gap:6, alignItems:"flex-end", flexShrink:0 },
  lang:     { border:"1px solid var(--border-md)", borderRadius:6, padding:"5px 7px", fontSize:12, background:"var(--bg)", color:"var(--text-2)", height:40, outline:"none", cursor:"pointer" },
  micBtn:   { width:40, height:40, border:"none", borderRadius:10, display:"flex", alignItems:"center", justifyContent:"center", cursor:"pointer", fontSize:18, transition:"all .15s" },
  sendBtn:  { width:40, height:40, background:"#1a6b3a", color:"#fff", border:"none", borderRadius:10, display:"flex", alignItems:"center", justifyContent:"center", cursor:"pointer", transition:"background .15s" },
  hint:     { fontSize:10, color:"var(--text-3)", textAlign:"center", marginTop:5 },
  voiceErr: { fontSize:11, color:"var(--red)", marginTop:4, textAlign:"center" },
  spin:     { width:14, height:14, border:"2px solid rgba(255,255,255,.3)", borderTopColor:"#fff", borderRadius:"50%", animation:"spin .7s linear infinite" },
  recPulse: { background:"#e24b4a", color:"#fff", animation:"pulse 1s infinite" },
};

const PLACEHOLDERS = {
  en: "Type your query or press 🎤 to speak… (Enter to send)",
  or: "ଆପଣଙ୍କ ପ୍ରଶ୍ନ ଟାଇପ୍ କରନ୍ତୁ ବା 🎤 ଦବାନ୍ତୁ...",
  hi: "अपना सवाल टाइप करें या 🎤 दबाएं...",
};

export default function ChatInput({ onSend, loading, language, setLanguage }) {
  const [text, setText]     = useState("");
  const ref                 = useRef();

  useEffect(() => { if (!loading) ref.current?.focus(); }, [loading]);

  const onTranscript = (transcript, detectedLang) => {
    setText(transcript);
    if (detectedLang && detectedLang !== language) setLanguage(detectedLang);
    ref.current?.focus();
  };

  const { recording, processing, error: voiceErr, startRecording, stopRecording } =
    useVoiceRecorder({ onTranscript, language });

  const send = () => {
    if (!text.trim() || loading) return;
    onSend(text.trim(), language);
    setText("");
    if (ref.current) ref.current.style.height = "auto";
  };

  const micStyle = {
    ...s.micBtn,
    ...(recording ? s.recPulse : { background:"var(--bg)", border:"1px solid var(--border-md)", color:"var(--text-2)" }),
    ...(processing ? { opacity:0.5, cursor:"not-allowed" } : {}),
  };

  return (
    <div style={s.wrap}>
      <div style={s.row}>
        <textarea ref={ref} style={s.ta} value={text} rows={1} disabled={loading || processing}
          placeholder={PLACEHOLDERS[language] || PLACEHOLDERS.en}
          onChange={e => { setText(e.target.value); e.target.style.height="auto"; e.target.style.height=Math.min(e.target.scrollHeight,120)+"px"; }}
          onKeyDown={e => { if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();send();} }}
          onFocus={e => e.target.style.borderColor="#1d9e75"}
          onBlur={e  => e.target.style.borderColor="var(--border-md)"}
        />
        <div style={s.acts}>
          <select style={s.lang} value={language} onChange={e=>setLanguage(e.target.value)} disabled={loading}>
            <option value="en">EN</option>
            <option value="or">ଓଡ଼ିଆ</option>
            <option value="hi">हि</option>
          </select>

          {/* Mic button — hold to record */}
          <button
            style={micStyle}
            onMouseDown={startRecording}
            onMouseUp={stopRecording}
            onTouchStart={e=>{e.preventDefault();startRecording();}}
            onTouchEnd={e=>{e.preventDefault();stopRecording();}}
            disabled={processing || loading}
            title={recording ? "Release to stop" : "Hold to speak"}
          >
            {processing ? <div style={{...s.spin,borderTopColor:"#888"}}/> : recording ? "⏹" : "🎤"}
          </button>

          <button style={s.sendBtn} onClick={send} disabled={loading||!text.trim()}
            onMouseEnter={e=>{if(!loading)e.currentTarget.style.background="#155730";}}
            onMouseLeave={e=>e.currentTarget.style.background="#1a6b3a"}>
            {loading ? <div style={s.spin}/> : (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>
              </svg>
            )}
          </button>
        </div>
      </div>
      {voiceErr && <div style={s.voiceErr}>{voiceErr}</div>}
      <div style={s.hint}>
        {recording ? "🔴 Recording… release to send" : "Hold 🎤 to speak · Shift+Enter for new line · Answers from official Odisha govt sources"}
      </div>
    </div>
  );
}
