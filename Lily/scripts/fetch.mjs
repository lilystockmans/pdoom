// p-doom.be news fetcher (phase 1)
// Reads the 9 themes + search terms, asks arXiv and Google News for recent
// articles, removes duplicates and old items, adds a source weight per domain,
// and writes Lily/data/raw-articles.json.
// Run: node Lily/scripts/fetch.mjs
// No packages needed (Node 20+).

import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const MAX_AGE_DAYS = 2;
const ARXIV_PER_THEME = 10;
const NEWS_PER_THEME = 15;
const ARXIV_PAUSE_MS = 3500; // arXiv asks for 3 seconds between requests
const USER_AGENT = "pdoom-news-fetcher/1.0";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- small XML helpers (feeds are simple, no parser package needed) ----------
function decode(s = "") {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}
const blocks = (xml, tag) => [...xml.matchAll(new RegExp(`<${tag}[\\s>][\\s\\S]*?</${tag}>`, "g"))].map((m) => m[0]);
const field = (xml, tag) => {
  const m = xml.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`));
  return m ? decode(m[1]) : "";
};
const attr = (xml, tag, name) => {
  const m = xml.match(new RegExp(`<${tag}\\s[^>]*${name}="([^"]*)"`));
  return m ? m[1] : "";
};

// ---------- source weights ----------
function makeWeigher(sources) {
  const lookup = new Map();
  for (const [tier, { weight, domains }] of Object.entries(sources.tiers)) {
    for (const d of domains) lookup.set(d, { tier, weight });
  }
  return (domain) => {
    const parts = domain.split(".");
    for (let i = 0; i < parts.length - 1; i++) {
      const hit = lookup.get(parts.slice(i).join("."));
      if (hit) return hit;
    }
    return { tier: sources.other.tier, weight: sources.other.weight };
  };
}
const domainOf = (url) => {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; }
};

// ---------- fetching ----------
async function get(url) {
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.text();
}

async function fromArxiv(theme) {
  const q = theme.terms.map((t) => `all:"${t}"`).join(" OR ");
  const url = "https://export.arxiv.org/api/query?" + new URLSearchParams({
    search_query: q, sortBy: "submittedDate", sortOrder: "descending", max_results: String(ARXIV_PER_THEME),
  });
  const xml = await get(url);
  return blocks(xml, "entry").map((e) => ({
    origin: "arxiv",
    title: field(e, "title"),
    url: field(e, "id").replace(/^http:/, "https:").replace(/v\d+$/, ""),
    source_name: "arXiv",
    source_domain: "arxiv.org",
    published: new Date(field(e, "published")).toISOString(),
    summary: field(e, "summary"),
    theme_hint: theme.id,
  }));
}

async function fromGoogleNews(theme) {
  const q = "(" + theme.terms.map((t) => `"${t}"`).join(" OR ") + `) when:${MAX_AGE_DAYS}d`;
  const url = "https://news.google.com/rss/search?" + new URLSearchParams({ q, hl: "en-US", gl: "US", ceid: "US:en" });
  const xml = await get(url);
  return blocks(xml, "item").slice(0, NEWS_PER_THEME).map((it) => {
    const sourceName = field(it, "source");
    const sourceUrl = attr(it, "source", "url");
    // Google adds " - Publisher" to the title; remove it.
    const title = field(it, "title").replace(new RegExp(`\\s+-\\s+${sourceName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`), "");
    return {
      origin: "google_news",
      title,
      url: field(it, "link"),
      source_name: sourceName,
      source_domain: domainOf(sourceUrl),
      published: new Date(field(it, "pubDate")).toISOString(),
      summary: "", // Google News gives no article text, only the title
      theme_hint: theme.id,
    };
  });
}

// ---------- main ----------
async function main() {
  const themes = JSON.parse(await readFile(path.join(ROOT, "config/themes.json"), "utf8")).themes;
  const sources = JSON.parse(await readFile(path.join(ROOT, "config/sources.json"), "utf8"));
  const weigh = makeWeigher(sources);
  const cutoff = Date.now() - MAX_AGE_DAYS * 24 * 3600 * 1000;

  const all = [];
  const errors = [];
  for (const [i, theme] of themes.entries()) {
    for (const [name, fn] of [["arxiv", fromArxiv], ["google_news", fromGoogleNews]]) {
      try {
        const items = await fn(theme);
        all.push(...items);
        console.log(`${theme.id.padEnd(14)} ${name.padEnd(12)} ${items.length} found`);
      } catch (err) {
        errors.push({ theme: theme.id, origin: name, error: String(err.message || err) });
        console.log(`${theme.id.padEnd(14)} ${name.padEnd(12)} FAILED: ${err.message}`);
      }
    }
    if (i < themes.length - 1) await sleep(ARXIV_PAUSE_MS);
  }

  // Keep recent items only, then remove duplicates (same link or same title).
  const seenUrl = new Set();
  const seenTitle = new Set();
  const articles = [];
  let tooOld = 0, dupes = 0;
  for (const a of all) {
    if (!a.title || !a.url) continue;
    if (Number.isNaN(Date.parse(a.published)) || Date.parse(a.published) < cutoff) { tooOld++; continue; }
    const titleKey = a.title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    if (seenUrl.has(a.url) || seenTitle.has(titleKey)) { dupes++; continue; }
    seenUrl.add(a.url);
    seenTitle.add(titleKey);
    const { tier, weight } = weigh(a.source_domain);
    articles.push({
      id: createHash("sha1").update(titleKey).digest("hex").slice(0, 12),
      ...a,
      source_tier: tier,
      source_weight: weight,
    });
  }

  await mkdir(path.join(ROOT, "data"), { recursive: true });
  const out = {
    fetched_at: new Date().toISOString(),
    max_age_days: MAX_AGE_DAYS,
    counts: { found: all.length, too_old: tooOld, duplicates: dupes, kept: articles.length },
    errors,
    articles,
  };
  await writeFile(path.join(ROOT, "data/raw-articles.json"), JSON.stringify(out, null, 2) + "\n");
  console.log(`\nFound ${all.length}, too old ${tooOld}, duplicates ${dupes}, kept ${articles.length}.`);
  console.log(`Errors: ${errors.length}. Saved to Lily/data/raw-articles.json`);
  if (articles.length === 0) process.exitCode = 1;
}

main().catch((err) => { console.error("Fetch failed:", err); process.exit(1); });
