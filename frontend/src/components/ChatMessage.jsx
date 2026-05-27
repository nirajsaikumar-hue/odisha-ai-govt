import React, { useState, useRef } from "react";
import ReactMarkdown from "react-markdown";

const s = {
  row:    { display:"flex", gap:10, alignItems:"flex-start", animation:"fadeIn .2s ease" },
  rowU:   { flexDirection:"row-reverse" },
  av:     { width:30, height:30, borderRadius:"50%", display:"flex", alignItems:"center", justifyContent:"center", fontSize:11, fontWeight:600, flexShrink:0 },
  avB:    { background:"#1a6b3a", color:"#fff" },
  avU:    { background:"#e6f1fb", color:"#185fa5" },
  body:   { display:"flex", flexDirection:"column", gap:5, maxWidth:"calc(100% - 44px)" },
  bodyU:  { alignItems:"flex-end" },
  bubU:   { padding:"9px 13px", borderRadius:12, borderBottomRightRadius:3, fontSize:13, lineHeight:1.6, background:"#1a6b3a", color:"#fff" },
  bubB:   { padding:"10px 14px", borderRadius:12, borderBottomLeftRadius:3, fontSize:13, lineHeight:1.6, background:"var(--surface)", border:"1px solid var(--border)", color:"var(--text-1)" },
  bubE:   { background:"#fcebeb", borderColor:"#e24b4a", color:"#e24b4a" },

  thinkBtn: { display:"flex", alignItems:"center", gap:6, background:"var(--bg)", border:"1px solid var(--border)", borderRadius:7, padding:"5px 10px", fontSize:11, color:"var(--text-3)", cursor:"pointer", width:"fit-content" },
  thinkBox: { background:"var(--bg)", border:"1px solid var(--border)", borderRadius:8, padding:"10px 12px", fontFamily:"var(--mono)", fontSize:11, color:"var(--text-3)", whiteSpace:"pre-wrap", wordBreak:"break-word", maxHeight:180, overflowY:"auto", lineHeight:1.6 },

  navPath:  { display:"flex", alignItems:"flex-start", gap:7, background:"#EEEDFE", border:"1px solid rgba(83,74,183,.2)", borderRadius:6, padding:"6px 10px", fontSize:11, color:"#534AB7" },
  srcRow:   { display:"flex", flexWrap:"wrap", gap:5, marginTop:2 },
  srcPill:  { display:"inline-flex", alignItems:"center", gap:3, background:"#e6f1fb", color:"#185fa5", fontSize:11, padding:"2px 8px", borderRadius:10, border:"1px solid rgba(24,95,165,.2)", textDecoration:"none" },
  badges:   { display:"flex", gap:5, flexWrap:"wrap", alignItems:"center" },
  badge:    { fontSize:10, padding:"2px 7px", borderRadius:8, background:"var(--border)", color:"var(--text-3)" },
  fbRow:    { display:"flex", gap:6, alignItems:"center" },
  fbBtn:    { border:"1px solid var(--border)", background:"none", borderRadius:4, padding:"2px 8px", fontSize:11, color:"var(--text-3)", cursor:"pointer" },
  audioRow: { display:"flex", alignItems:"center", gap:8, background:"var(--green-light)", border:"1px solid rgba(29,158,117,.3)", borderRadius:8, padding:"6px 10px" },
  time:     { fontSize:10, color:"var(--text-3)" },
};

export default function ChatMessage({ message, onFeedback }) {
  const [thinkOpen, setThinkOpen] = useState(false);
  const [feedback, setFeedback]   = useState(null);
  const audioRef = useRef();
  const isUser   = message.role === "user";

  const navPaths = !isUser
    ? (message.sources||[]).filter(s=>s.navPath||s.nav_path).slice(0,3)
    : [];

  const handleFeedback = (val) => {
    setFeedback(val);
    onFeedback?.(message.strategyId, val === "up" ? 1 : -1);
  };

  const playAudio = () => {
    if (!message.audio) return;
    const blob = Uint8Array.from(atob(message.audio), c=>c.charCodeAt(0));
    const url  = URL.createObjectURL(new Blob([blob], { type:"audio/mpeg" }));
    if (audioRef.current) { audioRef.current.src = url; audioRef.current.play(); }
  };

  return (
    <div style={{ ...s.row, ...(isUser?s.rowU:{}) }}>
      <div style={{ ...s.av, ...(isUser?s.avU:s.avB) }}>{isUser?"U":"G"}</div>
      <div style={{ ...s.body, ...(isUser?s.bodyU:{}) }}>

        {/* Agent badges */}
        {!isUser && (message.localRAGUsed||message.webSearchUsed||message.newsUsed||message.fromCache) && (
          <div style={s.badges}>
            {message.localRAGUsed   && <span style={{...s.badge,color:"#1a6b3a",background:"#e1f5ee"}}>📄 {message.storeStats?.found||0} local chunks</span>}
            {message.webSearchUsed  && <span style={{...s.badge,color:"#185fa5",background:"#e6f1fb"}}>🌐 web search</span>}
            {message.newsUsed       && <span style={{...s.badge,color:"#534AB7",background:"#EEEDFE"}}>📰 news</span>}
            {message.fromCache      && <span style={s.badge}>⚡ cached</span>}
            {message.detectedLang && message.detectedLang!=="en" && (
              <span style={{...s.badge,color:"#EF9F27",background:"#faeeda"}}>
                🌐 {message.detectedLang==="or"?"Odia":"Hindi"} translated
              </span>
            )}
            {message.duration && <span style={s.badge}>{(message.duration/1000).toFixed(1)}s</span>}
          </div>
        )}

        {/* Thinking toggle */}
        {!isUser && message.thinking && (
          <button style={s.thinkBtn} onClick={()=>setThinkOpen(o=>!o)}>
            🧠 Agent reasoning {thinkOpen?"▲":"▼"}
          </button>
        )}
        {thinkOpen && <div style={s.thinkBox}>{message.thinking}</div>}

        {/* Audio response player */}
        {!isUser && message.audio && (
          <div style={s.audioRow}>
            <audio ref={audioRef} style={{display:"none"}}/>
            <button onClick={playAudio} style={{background:"#1a6b3a",color:"#fff",border:"none",borderRadius:6,padding:"4px 12px",fontSize:12,cursor:"pointer"}}>
              ▶ Play audio response
            </button>
            <span style={{fontSize:11,color:"var(--text-3)"}}>TTS audio in your language</span>
          </div>
        )}

        {/* Message bubble */}
        <div style={isUser ? s.bubU : {...s.bubB,...(message.isError?s.bubE:{})}}>
          {isUser ? message.content : <div className="md"><ReactMarkdown>{message.content}</ReactMarkdown></div>}
        </div>

        {/* Nav path citations */}
        {navPaths.map((src,i) => (
          <div key={i} style={s.navPath}>
            <span>🧭</span>
            <div>
              <strong style={{display:"block",fontSize:11,marginBottom:2}}>
                {src.docType==="pdf"?"📄 PDF":"🌐 Web"}{src.pageNum?` · Page ${src.pageNum}`:""}
              </strong>
              {src.navPath||src.nav_path}
              {src.url && <a href={src.url} target="_blank" rel="noopener noreferrer" style={{display:"block",fontSize:10,color:"#185fa5",marginTop:2}}>{src.url}</a>}
            </div>
          </div>
        ))}

        {/* Source pills */}
        {!isUser && message.sources?.filter(s=>!s.navPath&&!s.nav_path).length>0 && (
          <div style={s.srcRow}>
            {message.sources.filter(s=>!s.navPath&&!s.nav_path).map((src,i)=>(
              <a key={i} href={src.url} target="_blank" rel="noopener noreferrer" style={s.srcPill}>
                🔗 {src.url?.replace("https://","").split("/")[0]}
              </a>
            ))}
          </div>
        )}

        {/* Feedback */}
        {!isUser && !message.isError && (
          <div style={s.fbRow}>
            <button style={{...s.fbBtn,...(feedback==="up"?{background:"#e1f5ee",color:"#1a6b3a"}:{})}} onClick={()=>handleFeedback("up")}>
              👍 Helpful
            </button>
            <button style={{...s.fbBtn,...(feedback==="down"?{background:"#fcebeb",color:"#e24b4a"}:{})}} onClick={()=>handleFeedback("down")}>
              👎 Not helpful
            </button>
          </div>
        )}

        <div style={s.time}>{new Date(message.timestamp).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"})}</div>
      </div>
    </div>
  );
}
