"""
Knowledge Store API
===================
Flask microservice exposing local search to the Node.js backend.

Run: python store/api.py
     → http://localhost:5001

Endpoints:
  GET  /health
  POST /search          { query, k }
  GET  /registry        list all schemes
  GET  /nav-path?url=   nav path for a URL
  GET  /stats           store statistics
"""

import json, sqlite3, sys
from pathlib import Path
from flask import Flask, request, jsonify

sys.path.insert(0, str(Path(__file__).parent))
from search import search, registry_lookup, get_pdf_context

BASE_DIR  = Path(__file__).parent.parent
STORE_DIR = BASE_DIR / "store"
app = Flask(__name__)


@app.route("/health")
def health():
    try:
        db = sqlite3.connect(STORE_DIR / "chunks.db")
        count = db.execute("SELECT COUNT(*) FROM chunks").fetchone()[0]
        db.close()
        graph_db = sqlite3.connect(STORE_DIR / "graph.db")
        pages = graph_db.execute("SELECT COUNT(*) FROM pages").fetchone()[0]
        graph_db.close()
        return jsonify({"status": "ok", "chunks": count, "pages": pages})
    except Exception as e:
        return jsonify({"status": "error", "error": str(e)}), 500


@app.route("/search", methods=["POST"])
def do_search():
    data = request.get_json()
    query = data.get("query", "").strip()
    k = int(data.get("k", 8))
    if not query:
        return jsonify({"error": "Empty query"}), 400
    result = search(query, k=k)
    return jsonify(result)


@app.route("/registry")
def registry():
    registry_path = STORE_DIR / "registry.json"
    if not registry_path.exists():
        return jsonify({"schemes": {}, "note": "Run crawler first"})
    return jsonify(json.loads(registry_path.read_text()))


@app.route("/nav-path")
def nav_path():
    url = request.args.get("url", "")
    from search import get_nav_path
    return jsonify({"url": url, "nav_path": get_nav_path(url)})


@app.route("/pdf-context")
def pdf_context():
    url = request.args.get("url", "")
    return jsonify({"chunks": get_pdf_context(url)})


@app.route("/stats")
def stats():
    try:
        db = sqlite3.connect(STORE_DIR / "chunks.db")
        total = db.execute("SELECT COUNT(*) FROM chunks").fetchone()[0]
        by_type = db.execute(
            "SELECT doc_type, COUNT(*) FROM chunks GROUP BY doc_type"
        ).fetchall()
        by_site = db.execute(
            "SELECT site, COUNT(*) FROM chunks GROUP BY site ORDER BY 2 DESC"
        ).fetchall()
        db.close()
        return jsonify({
            "total_chunks": total,
            "by_type":      dict(by_type),
            "by_site":      dict(by_site),
        })
    except Exception as e:
        return jsonify({"error": str(e)}), 500


if __name__ == "__main__":
    print("Knowledge Store API → http://localhost:5001")
    app.run(host="0.0.0.0", port=5001, debug=False)
