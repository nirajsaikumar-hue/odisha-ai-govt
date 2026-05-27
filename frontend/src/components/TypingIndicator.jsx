import React from "react";

const s = {
  row:    { display:"flex", gap:10, alignItems:"flex-start", animation:"fadeIn .2s ease" },
  avatar: { width:30, height:30, borderRadius:"50%", background:"#1a6b3a", color:"#fff", display:"flex", alignItems:"center", justifyContent:"center", fontSize:11, fontWeight:600, flexShrink:0 },
  body:   { display:"flex", flexDirection:"column", gap:4 },
  status: { fontSize:11, color:"#1d9e75", fontStyle:"italic" },
  dots:   { display:"flex", alignItems:"center", gap:4, background:"var(--surface)", border:"1px solid var(--border)", borderRadius:12, borderBottomLeftRadius:3, padding:"8px 14px", width:"fit-content" },
  dot:    { width:6, height:6, borderRadius:"50%", background:"var(--text-3)", animation:"bounce 1.2s infinite" },
};

export default function TypingIndicator({ status }) {
  return (
    <div style={s.row}>
      <div style={s.avatar}>G</div>
      <div style={s.body}>
        <div style={s.status}>{status}</div>
        <div style={s.dots}>
          <div style={{ ...s.dot }} />
          <div style={{ ...s.dot, animationDelay:".2s" }} />
          <div style={{ ...s.dot, animationDelay:".4s" }} />
        </div>
      </div>
    </div>
  );
}
