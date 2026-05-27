import React, { useEffect, useState } from "react";
import { fetchStats } from "../utils/api";

const QUERIES = [
  { label: "KALIA Yojana apply",         q: "How do I apply for KALIA Yojana? What is the benefit amount and eligibility?" },
  { label: "BSKY health scheme",          q: "What is BSKY scheme? Eligibility, diseases covered, cashless limit." },
  { label: "Land record correction",      q: "How to correct land records in Odisha? Steps and documents." },
  { label: "Income certificate",          q: "How to get income certificate in Odisha? Documents and process." },
  { label: "SC/ST scholarship",           q: "How to apply for SC ST scholarship in Odisha? Eligibility and deadline." },
  { label: "Ration card apply",           q: "How to apply for new ration card in Odisha?" },
  { label: "Birth certificate",           q: "How to register and get a birth certificate in Odisha?" },
  { label: "Caste certificate",           q: "How to apply for caste certificate in Odisha? Documents required." },
  { label: "Flood relief compensation",   q: "What are flood relief compensation amounts in Odisha? How to apply?" },
  { label: "PM Awas Yojana Gramin",       q: "How to apply for PMAY Gramin in Odisha? Eligibility and status check." },
  { label: "Mamata scheme",               q: "What is Mamata scheme in Odisha? Who is eligible and what is the benefit?" },
  { label: "Disability welfare (SSEPD)",  q: "What disability welfare schemes are available in Odisha under SSEPD?" },
];

const cs = {
  wrap:   { width:220, flexShrink:0, background:"var(--surface)", borderRight:"1px solid var(--border)", display:"flex", flexDirection:"column", overflow:"hidden" },
  head:   { padding:"13px 12px 10px", borderBottom:"1px solid var(--border)" },
  badge:  { background:"#1a6b3a", color:"#fff", fontSize:11, fontWeight:600, padding:"3px 8px", borderRadius:5, display:"inline-block", marginBottom:4 },
  sub:    { fontSize:10, color:"var(--text-3)", lineHeight:1.4 },
  sec:    { fontSize:10, fontWeight:600, textTransform:"uppercase", letterSpacing:".05em", color:"var(--text-3)", padding:"9px 12px 4px" },
  qlist:  { padding:"0 8px", display:"flex", flexDirection:"column", gap:4, overflowY:"auto", maxHeight:280 },
  qbtn:   { width:"100%", textAlign:"left", border:"1px solid var(--border)", borderRadius:6, padding:"5px 8px", fontSize:11, color:"var(--text-2)", background:"none", cursor:"pointer", lineHeight:1.4 },
  div:    { height:1, background:"var(--border)", margin:"8px 0" },
  stats:  { padding:"0 12px 10px", fontSize:11, color:"var(--text-2)" },
  statRow:{ display:"flex", justifyContent:"space-between", padding:"3px 0", borderBottom:"1px solid var(--border)" },
  foot:   { marginTop:"auto", padding:"10px 12px", borderTop:"1px solid var(--border)", fontSize:10, color:"var(--text-3)", lineHeight:1.4 },
};

export default function Sidebar({ onQuery, loading }) {
  const [stats, setStats] = useState(null);

  useEffect(() => {
    fetchStats().then(setStats).catch(() => setStats({ error: true }));
  }, []);

  return (
    <aside style={cs.wrap}>
      <div style={cs.head}>
        <div style={cs.badge}>GoOdisha AI v3</div>
        <div style={cs.sub}>Knowledge Graph · Local RAG · GPT-4o</div>
      </div>

      <div style={cs.sec}>Quick queries</div>
      <div style={cs.qlist}>
        {QUERIES.map(item => (
          <button key={item.label} style={cs.qbtn}
            onClick={() => !loading && onQuery(item.q)}
            disabled={loading}
            onMouseEnter={e => e.currentTarget.style.background = "var(--green-light)"}
            onMouseLeave={e => e.currentTarget.style.background = "none"}>
            {item.label}
          </button>
        ))}
      </div>

      <div style={cs.div} />

      <div style={cs.sec}>Knowledge store</div>
      <div style={cs.stats}>
        {!stats && <div style={{ color:"var(--text-3)" }}>Loading...</div>}
        {stats?.error && <div style={{ color:"var(--text-3)" }}>Store offline — run<br/><code>python store/api.py</code></div>}
        {stats && !stats.error && (
          <>
            <div style={cs.statRow}><span>Total chunks</span><strong>{stats.total_chunks?.toLocaleString()}</strong></div>
            {stats.by_type && Object.entries(stats.by_type).map(([t, n]) => (
              <div key={t} style={cs.statRow}>
                <span>{t === "pdf" ? "📄 PDF" : t === "html" ? "🌐 HTML" : t}</span>
                <strong>{n.toLocaleString()}</strong>
              </div>
            ))}
            {stats.by_site && (
              <>
                <div style={{ ...cs.sec, padding:"7px 0 3px" }}>Top sites</div>
                {Object.entries(stats.by_site).slice(0, 5).map(([site, n]) => (
                  <div key={site} style={cs.statRow}>
                    <span style={{ fontSize:10 }}>{site.replace(".odisha.gov.in","").replace(".ori.nic.in","")}</span>
                    <strong>{n}</strong>
                  </div>
                ))}
              </>
            )}
          </>
        )}
      </div>

      <div style={cs.foot}>
        Answers sourced from local knowledge graph built from official Odisha govt websites
      </div>
    </aside>
  );
}
