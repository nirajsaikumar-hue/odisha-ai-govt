/**
 * News Feed Ingestion Service
 * RFP requirement: Real-time news feeds + archival system
 *
 * Sources:
 * - odisha.gov.in press releases RSS
 * - PIB Odisha RSS
 * - Official govt Twitter/X feeds (via API)
 * - Department news pages (scraped)
 *
 * Schedule: every 30 minutes via cron/Airflow
 * Archive: all articles stored permanently for historical context
 */

const axios   = require("axios");
const cheerio = require("cheerio");
const crypto  = require("crypto");
const fs      = require("fs");
const path    = require("path");
const { logger } = require("../middleware/logger");

const ARCHIVE_PATH = path.join(__dirname, "../../store/news_archive.json");

// Official Odisha govt news sources
const NEWS_SOURCES = [
  {
    id:   "odisha_gov_news",
    name: "Odisha Government Official News",
    url:  "https://odisha.gov.in/news",
    type: "scrape",
    selector: ".news-item, .press-release, article",
  },
  {
    id:   "pib_odisha",
    name: "Press Information Bureau — Odisha",
    url:  "https://pib.gov.in/RssState.aspx?State=OR",
    type: "rss",
  },
  {
    id:   "odisha_health_news",
    name: "Health Department News",
    url:  "https://health.odisha.gov.in/news",
    type: "scrape",
    selector: ".news, .update",
  },
  {
    id:   "kalia_updates",
    name: "KALIA Yojana Updates",
    url:  "https://kalia.odisha.gov.in/news",
    type: "scrape",
    selector: ".news-item, .announcement",
  },
];

// ── Load/save archive ──────────────────────────────────────────────────────
function loadArchive() {
  try {
    if (fs.existsSync(ARCHIVE_PATH)) {
      return JSON.parse(fs.readFileSync(ARCHIVE_PATH, "utf8"));
    }
  } catch {}
  return { articles: [], lastUpdated: null };
}

function saveArchive(archive) {
  fs.mkdirSync(path.dirname(ARCHIVE_PATH), { recursive: true });
  fs.writeFileSync(ARCHIVE_PATH, JSON.stringify(archive, null, 2));
}

function hashArticle(url, title) {
  return crypto.createHash("md5").update(`${url}::${title}`).digest("hex").slice(0, 12);
}

// ── RSS parser ────────────────────────────────────────────────────────────
async function parseRSSFeed(url, sourceId) {
  const res = await axios.get(url, {
    timeout: 10000,
    headers: { "User-Agent": "OdishaGovAI-NewsBot/1.0" },
  });
  const $ = cheerio.load(res.data, { xmlMode: true });
  const articles = [];

  $("item").each((i, el) => {
    const title   = $(el).find("title").text().trim();
    const link    = $(el).find("link").text().trim() || $(el).find("guid").text().trim();
    const pubDate = $(el).find("pubDate").text().trim();
    const desc    = $(el).find("description").text().trim();

    if (title && link) {
      articles.push({
        id:        hashArticle(link, title),
        sourceId,
        title,
        url:       link,
        summary:   desc.replace(/<[^>]+>/g, "").slice(0, 500),
        pubDate:   pubDate ? new Date(pubDate).toISOString() : new Date().toISOString(),
        type:      "news",
        ingestedAt: new Date().toISOString(),
      });
    }
  });

  return articles;
}

// ── HTML scraper for non-RSS sources ──────────────────────────────────────
async function scrapeNewsPage(source) {
  const res = await axios.get(source.url, {
    timeout: 10000,
    headers: { "User-Agent": "OdishaGovAI-NewsBot/1.0" },
  });
  const $ = cheerio.load(res.data);
  const articles = [];

  $(source.selector || ".news-item").each((i, el) => {
    const title = $(el).find("a, h2, h3").first().text().trim() ||
                  $(el).text().trim().split("\n")[0];
    const href  = $(el).find("a").first().attr("href");
    const link  = href ? new URL(href, source.url).href : source.url;
    const text  = $(el).text().trim().slice(0, 500);

    if (title && title.length > 10) {
      articles.push({
        id:        hashArticle(link, title),
        sourceId:  source.id,
        title,
        url:       link,
        summary:   text,
        pubDate:   new Date().toISOString(),
        type:      "news",
        ingestedAt: new Date().toISOString(),
      });
    }
  });

  return articles.slice(0, 20); // max 20 per source per run
}

// ── Main ingestion function ───────────────────────────────────────────────
async function ingestNewsFeed() {
  logger.info("News feed ingestion started");
  const archive = loadArchive();
  const existingIds = new Set(archive.articles.map(a => a.id));
  let newCount = 0;

  for (const source of NEWS_SOURCES) {
    try {
      let articles = [];
      if (source.type === "rss") {
        articles = await parseRSSFeed(source.url, source.id);
      } else {
        articles = await scrapeNewsPage(source);
      }

      // Add only new articles
      for (const article of articles) {
        if (!existingIds.has(article.id)) {
          archive.articles.unshift(article); // newest first
          existingIds.add(article.id);
          newCount++;
        }
      }
      logger.info(`News: ${source.name} — ${articles.length} articles fetched`);
    } catch (err) {
      logger.warn(`News feed error for ${source.name}: ${err.message}`);
    }
  }

  // Keep archive to 50,000 articles (trim oldest)
  if (archive.articles.length > 50000) {
    archive.articles = archive.articles.slice(0, 50000);
  }

  archive.lastUpdated = new Date().toISOString();
  saveArchive(archive);
  logger.info(`News ingestion complete: ${newCount} new articles`);
  return { newCount, total: archive.articles.length };
}

// ── Search news archive ───────────────────────────────────────────────────
function searchNews(query, limit = 5) {
  const archive = loadArchive();
  const words   = query.toLowerCase().split(/\s+/).filter(w => w.length > 2);

  return archive.articles
    .filter(a => {
      const text = `${a.title} ${a.summary}`.toLowerCase();
      return words.some(w => text.includes(w));
    })
    .slice(0, limit)
    .map(a => ({
      title:   a.title,
      url:     a.url,
      summary: a.summary?.slice(0, 200),
      pubDate: a.pubDate,
      source:  a.sourceId,
    }));
}

module.exports = { ingestNewsFeed, searchNews };
