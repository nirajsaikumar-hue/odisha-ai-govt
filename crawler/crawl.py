"""
Odisha Gov AI v3 — Web Crawler + Ingestion Pipeline
=====================================================
Crawls official Odisha government websites, downloads PDFs,
OCRs images, and builds a semi-structured knowledge store.

Run:  python crawler/crawl.py
      python crawler/crawl.py --site kalia.odisha.gov.in
      python crawler/crawl.py --force   (re-crawl everything)

Output:
  store/chunks.db          SQLite: text chunks + metadata + embeddings
  store/graph.db           SQLite: navigation graph + source relationships
  store/registry.json      Semi-structured scheme/service registry
  store/documents/         Downloaded PDFs and images
"""

import os, sys, re, json, time, hashlib, sqlite3, argparse, logging
from pathlib import Path
from datetime import datetime
from urllib.parse import urljoin, urlparse
from collections import deque

import requests
from bs4 import BeautifulSoup

try:
    import fitz  # PyMuPDF - better than pypdf for text extraction
    PDF_ENGINE = "pymupdf"
except ImportError:
    try:
        from pypdf import PdfReader
        PDF_ENGINE = "pypdf"
    except ImportError:
        PDF_ENGINE = None

try:
    import pytesseract
    from PIL import Image
    OCR_AVAILABLE = True
except ImportError:
    OCR_AVAILABLE = False

try:
    from sentence_transformers import SentenceTransformer
    EMBED_MODEL = SentenceTransformer("intfloat/e5-small-v2")
    EMBED_AVAILABLE = True
except ImportError:
    EMBED_AVAILABLE = False

logging.basicConfig(level=logging.INFO, format="%(asctime)s [CRAWLER] %(message)s")
log = logging.getLogger(__name__)

BASE_DIR   = Path(__file__).parent.parent
STORE_DIR  = BASE_DIR / "store"
DOCS_DIR   = STORE_DIR / "documents"
STORE_DIR.mkdir(exist_ok=True)
DOCS_DIR.mkdir(exist_ok=True)

CHUNK_SIZE    = 600   # chars per chunk
CHUNK_OVERLAP = 80
MAX_PAGES_PER_SITE = 200
REQUEST_DELAY = 1.2   # seconds between requests (be polite)
HEADERS = {
    "User-Agent": "OdishaGovAI-Bot/1.0 (+https://odisha.gov.in)",
    "Accept": "text/html,application/xhtml+xml,application/pdf",
}

# Official Odisha govt sites to crawl
SEED_URLS = [
    "https://odisha.gov.in",
    "https://kalia.odisha.gov.in",
    "https://services.odisha.gov.in",
    "https://edistrict.odisha.gov.in",
    "https://bhulekh.ori.nic.in",
    "https://welfare.odisha.gov.in",
    "https://bsky.odisha.gov.in",
    "https://health.odisha.gov.in",
    "https://agri.odisha.gov.in",
    "https://revenue.odisha.gov.in",
    "https://wcdodisha.gov.in",
    "https://foododisha.in",
    "https://labour.odisha.gov.in",
    "https://obcwelfare.odisha.gov.in",
]

ALLOWED_DOMAINS = {urlparse(u).netloc for u in SEED_URLS}


# ── Database setup ────────────────────────────────────────────────────────────
def init_db():
    chunks_db = sqlite3.connect(STORE_DIR / "chunks.db")
    chunks_db.execute("""
        CREATE TABLE IF NOT EXISTS chunks (
            id          TEXT PRIMARY KEY,
            content     TEXT NOT NULL,
            source_url  TEXT,
            nav_path    TEXT,
            doc_type    TEXT,
            page_num    INTEGER,
            date_found  TEXT,
            site        TEXT,
            embedding   BLOB,
            word_count  INTEGER
        )
    """)
    chunks_db.execute("CREATE INDEX IF NOT EXISTS idx_site ON chunks(site)")
    chunks_db.execute("CREATE INDEX IF NOT EXISTS idx_type ON chunks(doc_type)")
    chunks_db.commit()

    graph_db = sqlite3.connect(STORE_DIR / "graph.db")
    graph_db.execute("""
        CREATE TABLE IF NOT EXISTS pages (
            url         TEXT PRIMARY KEY,
            title       TEXT,
            nav_path    TEXT,
            parent_url  TEXT,
            site        TEXT,
            page_type   TEXT,
            crawled_at  TEXT,
            pdf_links   TEXT,
            status      INTEGER DEFAULT 200
        )
    """)
    graph_db.execute("""
        CREATE TABLE IF NOT EXISTS links (
            from_url    TEXT,
            to_url      TEXT,
            link_text   TEXT,
            link_type   TEXT,
            PRIMARY KEY (from_url, to_url)
        )
    """)
    graph_db.commit()

    return chunks_db, graph_db


# ── Text chunking ─────────────────────────────────────────────────────────────
def chunk_text(text, source_url, nav_path, doc_type, page_num=None, site=""):
    """Split text into overlapping chunks with metadata."""
    text = re.sub(r'\s+', ' ', text).strip()
    if len(text) < 50:
        return []

    chunks = []
    start = 0
    while start < len(text):
        end = min(start + CHUNK_SIZE, len(text))
        # Try to break at sentence boundary
        if end < len(text):
            for sep in ['. ', '। ', '\n', ' ']:
                idx = text.rfind(sep, start + CHUNK_SIZE // 2, end)
                if idx != -1:
                    end = idx + len(sep)
                    break

        chunk = text[start:end].strip()
        if len(chunk) > 40:
            chunk_id = hashlib.md5(f"{source_url}:{start}:{chunk[:50]}".encode()).hexdigest()
            chunks.append({
                "id":         chunk_id,
                "content":    chunk,
                "source_url": source_url,
                "nav_path":   nav_path,
                "doc_type":   doc_type,
                "page_num":   page_num,
                "date_found": datetime.now().isoformat(),
                "site":       site,
                "word_count": len(chunk.split()),
            })
        start = max(end - CHUNK_OVERLAP, start + 1)
        if start >= len(text):
            break

    return chunks


def embed_chunk(text):
    """Get embedding vector for a chunk."""
    if not EMBED_AVAILABLE:
        return None
    vec = EMBED_MODEL.encode(f"passage: {text}", normalize_embeddings=True)
    return vec.tobytes()


def save_chunks(chunks_db, chunks):
    for c in chunks:
        embedding = embed_chunk(c["content"]) if EMBED_AVAILABLE else None
        try:
            chunks_db.execute(
                "INSERT OR REPLACE INTO chunks VALUES (?,?,?,?,?,?,?,?,?,?)",
                (c["id"], c["content"], c["source_url"], c["nav_path"],
                 c["doc_type"], c["page_num"], c["date_found"],
                 c["site"], embedding, c["word_count"])
            )
        except Exception as e:
            log.error(f"Chunk save error: {e}")
    chunks_db.commit()
    return len(chunks)


# ── PDF extraction ────────────────────────────────────────────────────────────
def extract_pdf(path):
    """Extract text from PDF, page by page."""
    pages = []
    if PDF_ENGINE == "pymupdf":
        try:
            doc = fitz.open(path)
            for i, page in enumerate(doc):
                text = page.get_text()
                if text.strip():
                    pages.append((i + 1, text))
            doc.close()
        except Exception as e:
            log.error(f"PyMuPDF error: {e}")
    elif PDF_ENGINE == "pypdf":
        try:
            reader = PdfReader(path)
            for i, page in enumerate(reader.pages):
                text = page.extract_text() or ""
                if text.strip():
                    pages.append((i + 1, text))
        except Exception as e:
            log.error(f"pypdf error: {e}")
    return pages


# ── Image OCR ─────────────────────────────────────────────────────────────────
def extract_image(path):
    if not OCR_AVAILABLE:
        return ""
    try:
        img = Image.open(path)
        return pytesseract.image_to_string(img, lang="eng+ori")
    except Exception as e:
        log.error(f"OCR error: {e}")
        return ""


# ── Nav path builder ──────────────────────────────────────────────────────────
def build_nav_path(url, parent_url, link_text, site_root):
    """Build human-readable navigation path like 'Home › Citizen › KALIA Yojana'."""
    domain = urlparse(site_root).netloc
    path = urlparse(url).path.strip("/")
    segments = [s.replace("-", " ").replace("_", " ").title() for s in path.split("/") if s]
    base = domain.replace("www.", "").replace(".gov.in", "").replace(".ori.nic.in", "")
    nav = [base.upper()] + segments
    if link_text and link_text not in nav:
        nav.append(link_text.strip())
    return " › ".join(nav[:6])  # max 6 levels


# ── Page crawler ─────────────────────────────────────────────────────────────
def crawl_site(seed_url, chunks_db, graph_db, force=False):
    site = urlparse(seed_url).netloc
    log.info(f"Crawling site: {site}")

    visited = set()
    queue   = deque([(seed_url, None, "Home", 0)])
    total_chunks = 0
    page_count   = 0

    # Check already-crawled pages
    if not force:
        rows = graph_db.execute("SELECT url FROM pages WHERE site=?", (site,)).fetchall()
        visited = {r[0] for r in rows}

    while queue and page_count < MAX_PAGES_PER_SITE:
        url, parent_url, link_text, depth = queue.popleft()
        if url in visited:
            continue
        visited.add(url)

        try:
            time.sleep(REQUEST_DELAY)
            resp = requests.get(url, headers=HEADERS, timeout=15, allow_redirects=True)
            if resp.status_code != 200:
                continue

            content_type = resp.headers.get("content-type", "")

            # ── PDF download + extraction ──────────────────────────
            if "pdf" in content_type or url.lower().endswith(".pdf"):
                pdf_name = hashlib.md5(url.encode()).hexdigest() + ".pdf"
                pdf_path = DOCS_DIR / pdf_name
                pdf_path.write_bytes(resp.content)
                log.info(f"  PDF: {url}")

                nav_path = build_nav_path(url, parent_url, link_text, seed_url)
                pages = extract_pdf(pdf_path)
                for page_num, text in pages:
                    chunks = chunk_text(text, url, nav_path, "pdf", page_num, site)
                    total_chunks += save_chunks(chunks_db, chunks)

                graph_db.execute(
                    "INSERT OR REPLACE INTO pages VALUES (?,?,?,?,?,?,?,?,?)",
                    (url, pdf_name, nav_path, parent_url, site, "pdf",
                     datetime.now().isoformat(), None, 200)
                )
                graph_db.commit()
                page_count += 1
                continue

            # ── HTML page ─────────────────────────────────────────
            if "html" not in content_type:
                continue

            soup = BeautifulSoup(resp.text, "html.parser")
            title = soup.title.string.strip() if soup.title else link_text or url
            nav_path = build_nav_path(url, parent_url, title, seed_url)

            # Extract main text — skip nav/footer/scripts
            for tag in soup(["script", "style", "nav", "footer", "header",
                              "aside", ".breadcrumb", ".menu", ".sidebar"]):
                tag.decompose()

            main = soup.find("main") or soup.find(id="content") or \
                   soup.find(class_="content") or soup.find("article") or soup.find("body")
            text = main.get_text(separator=" ") if main else soup.get_text(separator=" ")

            # Find PDF links on this page
            pdf_links = []
            for a in soup.find_all("a", href=True):
                href = a["href"]
                if ".pdf" in href.lower():
                    abs_url = urljoin(url, href)
                    pdf_links.append(abs_url)
                    # Add PDF to crawl queue
                    if abs_url not in visited:
                        queue.appendleft((abs_url, url, a.get_text()[:60].strip(), depth + 1))

            chunks = chunk_text(text, url, nav_path, "html", None, site)
            total_chunks += save_chunks(chunks_db, chunks)

            graph_db.execute(
                "INSERT OR REPLACE INTO pages VALUES (?,?,?,?,?,?,?,?,?)",
                (url, title, nav_path, parent_url, site, "html",
                 datetime.now().isoformat(),
                 json.dumps(pdf_links[:20]), 200)
            )

            # Enqueue internal links
            if depth < 4:
                for a in soup.find_all("a", href=True):
                    href = a["href"]
                    abs_url = urljoin(url, href)
                    parsed  = urlparse(abs_url)
                    if parsed.netloc in ALLOWED_DOMAINS and abs_url not in visited:
                        txt = a.get_text()[:60].strip()
                        queue.append((abs_url, url, txt, depth + 1))
                        graph_db.execute(
                            "INSERT OR IGNORE INTO links VALUES (?,?,?,?)",
                            (url, abs_url, txt, "html")
                        )

            graph_db.commit()
            page_count += 1
            log.info(f"  [{page_count}] {nav_path} ({len(chunks)} chunks)")

        except Exception as e:
            log.error(f"  Error crawling {url}: {e}")
            continue

    log.info(f"Done: {site} — {page_count} pages, {total_chunks} chunks")
    return page_count, total_chunks


# ── Registry builder ──────────────────────────────────────────────────────────
def build_registry(chunks_db):
    """
    Build a semi-structured JSON registry of schemes and services
    extracted from crawled content. This allows fast keyword lookup
    without any embedding search.
    """
    SCHEME_PATTERNS = [
        (r"KALIA\s+Yojana",           "KALIA Yojana",           "Agriculture"),
        (r"Biju\s+Swasthya|BSKY",     "BSKY Health Scheme",     "Health"),
        (r"Mamata\s+(scheme|yojana)", "Mamata Scheme",          "Women & Child"),
        (r"PMAY|Pradhan\s+Mantri\s+Awas", "PMAY Housing",      "Housing"),
        (r"ration\s+card|PDS",        "Ration Card / PDS",      "Food Supplies"),
        (r"income\s+certificate",     "Income Certificate",     "Revenue"),
        (r"caste\s+certificate",      "Caste Certificate",      "Revenue"),
        (r"land\s+record|bhulekh|RoR","Land Records (Bhulekh)", "Revenue"),
        (r"SC\s*ST\s+scholarship",    "SC/ST Scholarship",      "Welfare"),
        (r"flood\s+relief",           "Flood Relief Compensation","Revenue"),
        (r"birth\s+certificate",      "Birth Certificate",      "Health"),
        (r"disability|SSEPD|PWD",     "Disability Welfare",     "SSEPD"),
    ]

    registry = {"schemes": {}, "generated_at": datetime.now().isoformat()}

    for pattern, name, dept in SCHEME_PATTERNS:
        rows = chunks_db.execute(
            "SELECT content, source_url, nav_path, date_found FROM chunks "
            "WHERE content REGEXP ? ORDER BY date_found DESC LIMIT 20",
            (pattern,)
        ).fetchall()

        # SQLite doesn't have REGEXP by default; use LIKE as fallback
        if not rows:
            keyword = name.split()[0].lower()
            rows = chunks_db.execute(
                "SELECT content, source_url, nav_path, date_found FROM chunks "
                "WHERE lower(content) LIKE ? LIMIT 20",
                (f"%{keyword}%",)
            ).fetchall()

        if rows:
            registry["schemes"][name] = {
                "department":  dept,
                "chunk_count": len(rows),
                "sources":     list({r[1] for r in rows})[:5],
                "nav_paths":   list({r[2] for r in rows if r[2]})[:3],
                "sample":      rows[0][0][:300] if rows else "",
                "last_seen":   rows[0][3] if rows else "",
            }
            log.info(f"  Registry: {name} — {len(rows)} chunks")

    registry_path = STORE_DIR / "registry.json"
    registry_path.write_text(json.dumps(registry, indent=2, ensure_ascii=False))
    log.info(f"Registry saved: {len(registry['schemes'])} schemes")
    return registry


# ── Main ──────────────────────────────────────────────────────────────────────
if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Odisha Gov AI Web Crawler")
    parser.add_argument("--site", help="Crawl only this site (e.g. kalia.odisha.gov.in)")
    parser.add_argument("--force", action="store_true", help="Re-crawl already visited pages")
    parser.add_argument("--registry-only", action="store_true", help="Only rebuild registry")
    args = parser.parse_args()

    chunks_db, graph_db = init_db()

    if args.registry_only:
        build_registry(chunks_db)
        sys.exit(0)

    sites = [s for s in SEED_URLS if args.site in s] if args.site else SEED_URLS
    if not sites:
        log.error(f"Site '{args.site}' not in approved list")
        sys.exit(1)

    total_pages = 0
    total_chunks = 0
    for seed in sites:
        p, c = crawl_site(seed, chunks_db, graph_db, force=args.force)
        total_pages  += p
        total_chunks += c

    log.info(f"\nCrawl complete: {total_pages} pages · {total_chunks} chunks")
    log.info("Building registry...")
    build_registry(chunks_db)
    log.info("All done.")
