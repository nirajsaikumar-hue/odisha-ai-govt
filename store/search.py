"""
Local Search Engine
===================
Queries the knowledge store built by the crawler.
NO OpenAI calls — 100% local retrieval.

Returns ranked results with nav paths, source attribution, and confidence scores.
The Node.js backend calls this as a subprocess or via Flask API.
"""

import os, json, sqlite3, struct, math
from pathlib import Path
from typing import List, Dict, Optional

BASE_DIR  = Path(__file__).parent.parent
STORE_DIR = BASE_DIR / "store"

try:
    from sentence_transformers import SentenceTransformer
    _model = SentenceTransformer("intfloat/e5-small-v2")
    EMBED_AVAILABLE = True
except ImportError:
    EMBED_AVAILABLE = False


def cosine_similarity(a: bytes, b: bytes) -> float:
    """Compare two embedding blobs."""
    if not a or not b:
        return 0.0
    n = len(a) // 4
    va = struct.unpack(f"{n}f", a)
    vb = struct.unpack(f"{n}f", b)
    dot = sum(x * y for x, y in zip(va, vb))
    na  = math.sqrt(sum(x * x for x in va))
    nb  = math.sqrt(sum(x * x for x in vb))
    return dot / (na * nb + 1e-9)


def embed_query(text: str) -> Optional[bytes]:
    if not EMBED_AVAILABLE:
        return None
    vec = _model.encode(f"query: {text}", normalize_embeddings=True)
    return vec.tobytes()


def keyword_search(query: str, limit: int = 20) -> List[Dict]:
    """Fast keyword search across chunks (no embedding needed)."""
    db = sqlite3.connect(STORE_DIR / "chunks.db")
    words = [w.lower() for w in query.split() if len(w) > 2]
    if not words:
        return []

    # Build LIKE conditions for each word
    conditions = " AND ".join(["lower(content) LIKE ?" for _ in words])
    params = [f"%{w}%" for w in words] + [limit * 3]
    rows = db.execute(
        f"SELECT id, content, source_url, nav_path, doc_type, page_num, date_found, site, embedding "
        f"FROM chunks WHERE {conditions} LIMIT ?",
        params
    ).fetchall()
    db.close()
    return rows


def vector_search(query: str, limit: int = 10) -> List[Dict]:
    """Semantic similarity search using stored embeddings."""
    q_emb = embed_query(query)
    if not q_emb:
        return []

    db = sqlite3.connect(STORE_DIR / "chunks.db")
    rows = db.execute(
        "SELECT id, content, source_url, nav_path, doc_type, page_num, date_found, site, embedding "
        "FROM chunks WHERE embedding IS NOT NULL LIMIT 2000"
    ).fetchall()
    db.close()

    scored = []
    for row in rows:
        emb = row[8]
        score = cosine_similarity(q_emb, emb)
        if score > 0.45:  # threshold
            scored.append((*row[:8], score))

    scored.sort(key=lambda x: x[8], reverse=True)
    return scored[:limit]


def get_nav_path(url: str) -> Optional[str]:
    """Look up the navigation path for a URL from the graph."""
    try:
        db = sqlite3.connect(STORE_DIR / "graph.db")
        row = db.execute("SELECT nav_path FROM pages WHERE url=?", (url,)).fetchone()
        db.close()
        return row[0] if row else None
    except Exception:
        return None


def get_pdf_context(url: str) -> List[Dict]:
    """Get all chunks from a specific PDF URL."""
    db = sqlite3.connect(STORE_DIR / "chunks.db")
    rows = db.execute(
        "SELECT content, page_num, nav_path FROM chunks WHERE source_url=? "
        "AND doc_type='pdf' ORDER BY page_num",
        (url,)
    ).fetchall()
    db.close()
    return [{"content": r[0], "page_num": r[1], "nav_path": r[2]} for r in rows]


def registry_lookup(query: str) -> Optional[Dict]:
    """Check the semi-structured registry for a direct scheme match."""
    registry_path = STORE_DIR / "registry.json"
    if not registry_path.exists():
        return None
    registry = json.loads(registry_path.read_text())
    q_lower = query.lower()
    for name, data in registry.get("schemes", {}).items():
        if any(w in q_lower for w in name.lower().split()):
            return {"scheme": name, **data}
    return None


def search(query: str, k: int = 8) -> Dict:
    """
    Main search function — combines keyword + vector + registry.
    Returns structured results with source attribution and nav paths.
    """
    results = []
    seen_ids = set()

    # 1. Registry lookup (instant, no embedding)
    registry_hit = registry_lookup(query)

    # 2. Keyword search (fast)
    kw_rows = keyword_search(query, limit=30)

    # 3. Vector search (slower but semantic)
    vec_rows = vector_search(query, limit=15)

    # Merge: keyword results first, then vector-only results
    all_rows = []
    for row in kw_rows:
        all_rows.append((*row[:8], 0.7 + (0.3 if row[8] else 0)))  # boost keyword matches
    for row in vec_rows:
        if row[0] not in {r[0] for r in kw_rows}:
            all_rows.append(row)

    # Deduplicate + rank
    for row in sorted(all_rows, key=lambda x: x[8], reverse=True):
        chunk_id = row[0]
        if chunk_id in seen_ids:
            continue
        seen_ids.add(chunk_id)

        source_url = row[2]
        nav_path   = row[3] or get_nav_path(source_url) or source_url
        doc_type   = row[4]
        page_num   = row[5]
        site       = row[7]
        score      = round(float(row[8]), 3)

        results.append({
            "content":    row[1],
            "source_url": source_url,
            "nav_path":   nav_path,
            "doc_type":   doc_type,
            "page_num":   page_num,
            "site":       site,
            "score":      score,
            "citation":   build_citation(source_url, nav_path, doc_type, page_num),
        })

        if len(results) >= k:
            break

    return {
        "query":        query,
        "results":      results,
        "registry_hit": registry_hit,
        "total_found":  len(results),
        "sources_used": list({r["site"] for r in results}),
    }


def build_citation(url: str, nav_path: str, doc_type: str, page_num: Optional[int]) -> str:
    """Build a human-readable citation string."""
    parts = []
    if nav_path:
        parts.append(nav_path)
    if doc_type == "pdf" and page_num:
        parts.append(f"Page {page_num}")
    if url:
        parts.append(url)
    return "  ›  ".join(parts) if parts else url


if __name__ == "__main__":
    import sys
    q = " ".join(sys.argv[1:]) or "KALIA Yojana eligibility"
    result = search(q)
    print(json.dumps(result, indent=2, ensure_ascii=False))
