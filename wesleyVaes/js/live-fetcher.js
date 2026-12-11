(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    let schema = null;
    try {
      schema = require("./schema.js");
    } catch (_err) {
      schema = null;
    }
    module.exports = factory(schema);
  } else {
    root.PdoomLiveFetcher = factory(root.PdoomSchema || null);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (PdoomSchema) {
  "use strict";

  const DEFAULT_TIMEOUT_MS = 8000;
  const DEFAULT_LIMIT = 5;

  const LIVE_SOURCES = [
    { id: "google_news", label: "Google News RSS", corsOpen: false },
    { id: "arxiv", label: "arXiv cs.AI/cs.CY", corsOpen: false },
    { id: "hn_algolia", label: "Hacker News Algolia", corsOpen: true },
    { id: "rss", label: "AI Labs & Pers RSS", corsOpen: false }
  ];

  const THEME_SEARCH_QUERIES = {
    default: "AI safety OR frontier AI OR AI governance",
    misalignment: "AI misalignment OR scheming OR sandbagging OR deceptive alignment",
    takeover: "AI gradual disempowerment OR AI dependency OR p(zoo) OR AI companion",
    capabilities: "frontier AI model OR AI compute cluster OR gigawatt datacenter",
    policies: "EU AI Act OR AI governance OR NIST AI OR AI audit",
    rsi: "recursive self-improvement AI OR automated AI research",
    lab_race: "OpenAI Anthropic safety team OR AI race OR open-weight release",
    cybersecurity: "AI zero-day exploit OR model weights security OR AI cybersecurity",
    instrumental: "AI instrumental convergence OR power-seeking AI OR shutdown resistance",
    cbrn: "AI biological weapons OR CBRN AI risk OR biosecurity AI"
  };

  const CURATED_RSS_FEEDS = [
    {
      url: "https://www.theguardian.com/technology/artificialintelligenceai/rss",
      publisher: "The Guardian",
      fallbackCategory: "quality_press"
    },
    {
      url: "https://www.technologyreview.com/topic/artificial-intelligence/feed/",
      publisher: "MIT Technology Review",
      fallbackCategory: "quality_press"
    },
    {
      url: "https://openai.com/news/rss.xml",
      publisher: "OpenAI News",
      fallbackCategory: "newsletter_blog"
    },
    {
      url: "https://deepmind.google/blog/rss.xml",
      publisher: "Google DeepMind",
      fallbackCategory: "newsletter_blog"
    },
    {
      url: "https://thezvi.substack.com/feed",
      publisher: "Zvi Mowshowitz",
      fallbackCategory: "newsletter_blog"
    }
  ];

  const DOMAIN_TIERS = {
    official_policy: [
      "europa.eu", "gov.uk", "aisi.gov.uk", "nist.gov", "whitehouse.gov",
      "congress.gov", "federalregister.gov", "un.org", "oecd.org", "iso.org"
    ],
    research: [
      "arxiv.org", "nature.com", "science.org", "epoch.ai", "governance.ai",
      "rand.org", "cset.georgetown.edu", "safe.ai", "alignmentforum.org", "openreview.net"
    ],
    quality_press: [
      "reuters.com", "ft.com", "theguardian.com", "bbc.com", "bbc.co.uk",
      "nytimes.com", "bloomberg.com", "technologyreview.com", "wired.com",
      "economist.com", "tijd.be", "standaard.be", "knack.be", "vrt.be",
      "demorgen.be", "nrc.nl", "volkskrant.nl", "arstechnica.com", "theverge.com"
    ],
    newsletter_blog: [
      "anthropic.com", "openai.com", "deepmind.google", "blog.google",
      "substack.com", "transformernews.ai", "importai.net", "lesswrong.com", "ai-2027.com"
    ],
    social_media: [
      "x.com", "twitter.com", "bsky.app", "reddit.com", "mastodon.social", "news.ycombinator.com"
    ]
  };

  // ---------- XML, HTML & Date Helpers ----------

  // Decode standard XML/HTML named and numeric entities safely.
  function decodeXmlEntities(str) {
    if (typeof str !== "string" || !str) return "";
    const named = {
      amp: "&",
      lt: "<",
      gt: ">",
      quot: "\"",
      apos: "'",
      nbsp: " "
    };
    return str
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
      .replace(/&#x([0-9a-fA-F]+);/g, function (_m, hex) {
        const code = parseInt(hex, 16);
        return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : "";
      })
      .replace(/&#([0-9]+);/g, function (_m, dec) {
        const code = parseInt(dec, 10);
        return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : "";
      })
      .replace(/&([a-zA-Z]+);/g, function (m, name) {
        const key = name.toLowerCase();
        return Object.prototype.hasOwnProperty.call(named, key) ? named[key] : m;
      });
  }

  // Remove HTML tags and normalize whitespace after decoding XML entities.
  function stripHtml(str) {
    if (typeof str !== "string" || !str) return "";
    const decoded = decodeXmlEntities(str);
    return decoded
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function toIsoDate(raw) {
    if (!raw) return new Date().toISOString();
    const d = new Date(String(raw).trim());
    return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
  }

  function extractTagContent(block, tagNames) {
    for (let i = 0; i < tagNames.length; i++) {
      const tag = tagNames[i];
      const re = new RegExp("<" + tag + "\\b[^>]*>([\\s\\S]*?)<\\/" + tag + ">", "i");
      const m = re.exec(block);
      if (m && m[1]) {
        return m[1].trim();
      }
    }
    return "";
  }

  // Parse RSS 2.0 <item> nodes including CDATA, <source>, and <pubDate>.
  function parseRssItems(xmlText) {
    if (typeof xmlText !== "string" || !xmlText.trim()) return [];
    const items = [];
    const itemRe = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
    let match;

    while ((match = itemRe.exec(xmlText)) !== null) {
      const block = match[1];
      const rawTitle = extractTagContent(block, ["title"]);
      const rawLink = extractTagContent(block, ["link", "guid"]);
      const rawPubDate = extractTagContent(block, ["pubDate", "dc:date", "published", "updated"]);
      const rawDesc = extractTagContent(block, ["description", "content:encoded", "summary"]);
      const sourceMatch = /<source\b([^>]*)>([\s\S]*?)<\/source>/i.exec(block);

      let sourceUrl = "";
      let sourceName = "";
      if (sourceMatch) {
        const attrs = sourceMatch[1] || "";
        const urlAttr = /url=["']([^"']+)["']/i.exec(attrs);
        if (urlAttr) sourceUrl = decodeXmlEntities(urlAttr[1]).trim();
        sourceName = stripHtml(sourceMatch[2] || "");
      }

      const title = stripHtml(rawTitle);
      const link = decodeXmlEntities(rawLink).replace(/<[^>]+>/g, "").trim();
      const description = stripHtml(rawDesc);
      if (!title && !link) continue;

      items.push({
        title: title,
        link: link,
        pubDate: rawPubDate ? stripHtml(rawPubDate) : "",
        published_at: toIsoDate(stripHtml(rawPubDate)),
        description: description,
        source: sourceName,
        sourceUrl: sourceUrl
      });
    }

    return items;
  }

  // Parse Atom <entry> nodes (such as arXiv API and Atom blogs).
  function parseAtomEntries(xmlText) {
    if (typeof xmlText !== "string" || !xmlText.trim()) return [];
    const entries = [];
    const entryRe = /<entry\b[^>]*>([\s\S]*?)<\/entry>/gi;
    let match;

    while ((match = entryRe.exec(xmlText)) !== null) {
      const block = match[1];
      const title = stripHtml(extractTagContent(block, ["title"]));
      const published = stripHtml(extractTagContent(block, ["published"]));
      const updated = stripHtml(extractTagContent(block, ["updated"]));
      const summary = stripHtml(extractTagContent(block, ["summary", "content"]));

      // Prefer rel="alternate" link href, otherwise first <link href="...">, else <id>.
      let link = "";
      const altLink = /<link\b[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["'][^>]*\/?>/i.exec(block) ||
        /<link\b[^>]*href=["']([^"']+)["'][^>]*rel=["']alternate["'][^>]*\/?>/i.exec(block);
      if (altLink) {
        link = decodeXmlEntities(altLink[1]).trim();
      } else {
        const anyLink = /<link\b[^>]*href=["']([^"']+)["'][^>]*\/?>/i.exec(block);
        if (anyLink) {
          link = decodeXmlEntities(anyLink[1]).trim();
        } else {
          link = stripHtml(extractTagContent(block, ["link", "id"]));
        }
      }

      let source = "";
      const srcBlock = /<source\b[^>]*>([\s\S]*?)<\/source>/i.exec(block);
      if (srcBlock) {
        source = stripHtml(extractTagContent(srcBlock[1], ["title"]));
      }
      if (!source && link.indexOf("arxiv.org") !== -1) {
        source = "arXiv";
      }
      if (!source) {
        const authorBlock = /<author\b[^>]*>([\s\S]*?)<\/author>/i.exec(block);
        if (authorBlock) {
          source = stripHtml(extractTagContent(authorBlock[1], ["name"]));
        }
      }

      if (!title && !link) continue;

      entries.push({
        title: title,
        link: link,
        published: published,
        updated: updated,
        published_at: toIsoDate(published || updated),
        summary: summary,
        source: source
      });
    }

    return entries;
  }

  // ---------- Source Tier Inference ----------

  function extractHost(rawUrl) {
    if (typeof rawUrl !== "string" || !rawUrl.trim()) return "";
    try {
      return new URL(rawUrl.trim()).hostname.toLowerCase();
    } catch (_err) {
      return "";
    }
  }

  function hostMatchesDomain(host, domain) {
    return host === domain || host.endsWith("." + domain);
  }

  // Map article URL or publisher name to one of the 5 canonical source tiers.
  function inferSourceCategory(url, publisher, fallbackCategory) {
    const host = extractHost(url);
    const tierOrder = [
      "official_policy",
      "research",
      "quality_press",
      "newsletter_blog",
      "social_media"
    ];

    if (host) {
      for (let i = 0; i < tierOrder.length; i++) {
        const tier = tierOrder[i];
        const domains = DOMAIN_TIERS[tier];
        for (let j = 0; j < domains.length; j++) {
          if (hostMatchesDomain(host, domains[j])) {
            return tier;
          }
        }
      }
    }

    const pub = typeof publisher === "string" ? publisher.toLowerCase() : "";
    if (pub) {
      if (/\b(eu ai|ai office|europa|nist|aisi|gov\.uk|white house|federal register|oecd|united nations)\b/.test(pub)) {
        return "official_policy";
      }
      if (/\b(arxiv|nature|science|epoch ai|govai|rand|cset|alignment forum|openreview)\b/.test(pub)) {
        return "research";
      }
      if (/\b(reuters|financial times|ft|guardian|bbc|new york times|nytimes|bloomberg|mit technology review|wired|economist|de tijd|standaard|knack|vrt|de morgen|nrc|volkskrant|ars technica|the verge)\b/.test(pub)) {
        return "quality_press";
      }
      if (/\b(anthropic|openai|deepmind|substack|zvi|import ai|transformer|lesswrong|ai-2027)\b/.test(pub)) {
        return "newsletter_blog";
      }
      if (/\b(x\.com|twitter|bluesky|reddit|mastodon|hacker news)\b/.test(pub)) {
        return "social_media";
      }
    }

    if (PdoomSchema && typeof PdoomSchema.normalizeSourceCategory === "function") {
      return PdoomSchema.normalizeSourceCategory(fallbackCategory || "newsletter_blog");
    }
    const valid = ["official_policy", "research", "quality_press", "newsletter_blog", "social_media"];
    return valid.indexOf(fallbackCategory) !== -1 ? fallbackCategory : "newsletter_blog";
  }

  // ---------- HTTP Fetch Helper ----------

  function resolveSearchQuery(query, theme) {
    if (typeof query === "string" && query.trim()) {
      return query.trim();
    }
    if (typeof theme === "string" && theme !== "all" && THEME_SEARCH_QUERIES[theme]) {
      return THEME_SEARCH_QUERIES[theme];
    }
    return THEME_SEARCH_QUERIES.default;
  }

  async function fetchTextOrJson(url, opts, expectJson) {
    const o = opts || {};
    const fetchFn = o.fetchImpl || globalThis.fetch;
    if (typeof fetchFn !== "function") {
      throw new Error("fetch() is niet beschikbaar in deze runtime.");
    }

    const timeoutMs = typeof o.timeoutMs === "number" && o.timeoutMs > 0 ? o.timeoutMs : DEFAULT_TIMEOUT_MS;
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    let timer = null;

    if (controller) {
      timer = setTimeout(function () {
        controller.abort();
      }, timeoutMs);
    }

    try {
      const reqOpts = controller ? { signal: controller.signal } : {};
      const res = await fetchFn(url, reqOpts);
      if (!res || !res.ok) {
        const status = res ? res.status : "network";
        throw new Error("HTTP fout (" + status + ")");
      }
      return expectJson ? await res.json() : await res.text();
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function normalizeLimit(limit) {
    const n = Number(limit);
    if (!Number.isFinite(n) || n <= 0) return DEFAULT_LIMIT;
    return Math.min(25, Math.floor(n));
  }

  // ---------- 4 Live Source Connectors ----------

  // Fetch recent AI articles from Google News RSS search.
  async function fetchGoogleNewsRss(options) {
    const opts = options || {};
    const q = resolveSearchQuery(opts.query, opts.theme);
    const limit = normalizeLimit(opts.limit);
    const url = "https://news.google.com/rss/search?q=" +
      encodeURIComponent(q) + "&hl=en-US&gl=US&ceid=US:en";

    try {
      const xml = await fetchTextOrJson(url, opts, false);
      const items = parseRssItems(xml).slice(0, limit);
      const articles = items.map(function (it) {
        const publisher = it.source || extractHost(it.sourceUrl || it.link) || "Google News";
        const cat = inferSourceCategory(it.sourceUrl || it.link, publisher, "newsletter_blog");
        return {
          title: it.title,
          summary: it.description || it.title,
          url: it.link,
          publisher: publisher,
          source_category: cat,
          published_at: it.published_at,
          live_source: "google_news"
        };
      });
      return { source: "google_news", ok: true, articles: articles, error: null };
    } catch (err) {
      return {
        source: "google_news",
        ok: false,
        articles: [],
        error: err && err.message ? err.message : String(err)
      };
    }
  }

  // Fetch recent cs.AI and cs.CY preprints from the arXiv Atom API.
  async function fetchArxivPapers(options) {
    const opts = options || {};
    const q = resolveSearchQuery(opts.query, opts.theme);
    const limit = normalizeLimit(opts.limit);
    const url = "https://export.arxiv.org/api/query?search_query=(cat:cs.AI+OR+cat:cs.CY)+AND+all:" +
      encodeURIComponent(q) + "&sortBy=submittedDate&sortOrder=descending&max_results=" + limit;

    try {
      const xml = await fetchTextOrJson(url, opts, false);
      const entries = parseAtomEntries(xml).slice(0, limit);
      const articles = entries.map(function (en) {
        const publisher = en.source || "arXiv";
        return {
          title: en.title,
          summary: en.summary || en.title,
          url: en.link,
          publisher: publisher,
          source_category: inferSourceCategory(en.link, publisher, "research"),
          published_at: en.published_at,
          live_source: "arxiv"
        };
      });
      return { source: "arxiv", ok: true, articles: articles, error: null };
    } catch (err) {
      return {
        source: "arxiv",
        ok: false,
        articles: [],
        error: err && err.message ? err.message : String(err)
      };
    }
  }

  // Fetch recent stories from the CORS-open Hacker News Algolia API.
  async function fetchHackerNewsAlgolia(options) {
    const opts = options || {};
    const q = resolveSearchQuery(opts.query, opts.theme);
    const limit = normalizeLimit(opts.limit);
    const url = "https://hn.algolia.com/api/v1/search_by_date?query=" +
      encodeURIComponent(q) + "&tags=story&hitsPerPage=" + limit;

    try {
      const data = await fetchTextOrJson(url, opts, true);
      const hits = Array.isArray(data && data.hits) ? data.hits.slice(0, limit) : [];
      const articles = [];

      for (let i = 0; i < hits.length; i++) {
        const hit = hits[i];
        if (!hit) continue;
        const storyUrl = hit.url || ("https://news.ycombinator.com/item?id=" + (hit.objectID || i));
        const title = stripHtml(hit.title || hit.story_title || "");
        if (!title) continue;
        const rawSummary = stripHtml(hit.story_text || "");
        const summary = rawSummary || ("Hacker News discussie (" + (hit.num_comments || 0) + " reacties, " + (hit.points || 0) + " punten).");
        const publisher = extractHost(storyUrl) || "Hacker News";
        articles.push({
          title: title,
          summary: summary,
          url: storyUrl,
          publisher: publisher,
          source_category: inferSourceCategory(storyUrl, publisher, "social_media"),
          published_at: toIsoDate(hit.created_at),
          live_source: "hn_algolia"
        });
      }

      return { source: "hn_algolia", ok: true, articles: articles, error: null };
    } catch (err) {
      return {
        source: "hn_algolia",
        ok: false,
        articles: [],
        error: err && err.message ? err.message : String(err)
      };
    }
  }

  function matchesQueryFilter(text, query) {
    if (typeof query !== "string" || !query.trim()) return true;
    const hay = String(text || "").toLowerCase();
    const parts = query.split(/\bOR\b/i);
    for (let i = 0; i < parts.length; i++) {
      const clause = parts[i].trim().toLowerCase();
      if (!clause) continue;
      if (hay.indexOf(clause) !== -1) return true;
      const tokens = clause.split(/\s+/).filter(function (t) { return t.length >= 2; });
      if (tokens.length > 0 && tokens.every(function (t) { return hay.indexOf(t) !== -1; })) {
        return true;
      }
    }
    return false;
  }

  // Fetch curated AI-lab and quality-press RSS/Atom feeds in parallel.
  async function fetchCuratedRssFeeds(options) {
    const opts = options || {};
    const limit = normalizeLimit(opts.limit);
    const hasExplicitQuery = typeof opts.query === "string" && opts.query.trim().length > 0;
    const filterQuery = hasExplicitQuery ? opts.query.trim() : "";

    const results = await Promise.allSettled(
      CURATED_RSS_FEEDS.map(async function (feed) {
        const xml = await fetchTextOrJson(feed.url, opts, false);
        const rssItems = parseRssItems(xml);
        const parsed = rssItems.length > 0
          ? rssItems.map(function (it) {
            return {
              title: it.title,
              summary: it.description || it.title,
              url: it.link,
              publisher: it.source || feed.publisher,
              source_category: inferSourceCategory(it.link, it.source || feed.publisher, feed.fallbackCategory),
              published_at: it.published_at,
              live_source: "rss"
            };
          })
          : parseAtomEntries(xml).map(function (en) {
            return {
              title: en.title,
              summary: en.summary || en.title,
              url: en.link,
              publisher: en.source || feed.publisher,
              source_category: inferSourceCategory(en.link, en.source || feed.publisher, feed.fallbackCategory),
              published_at: en.published_at,
              live_source: "rss"
            };
          });
        return parsed;
      })
    );

    const collected = [];
    let okCount = 0;
    let firstError = null;

    for (let i = 0; i < results.length; i++) {
      const r = results[i];
      if (r.status === "fulfilled") {
        okCount += 1;
        for (let j = 0; j < r.value.length; j++) {
          const item = r.value[j];
          if (!hasExplicitQuery || matchesQueryFilter(item.title + " " + item.summary, filterQuery)) {
            collected.push(item);
          }
        }
      } else if (!firstError) {
        firstError = r.reason && r.reason.message ? r.reason.message : String(r.reason);
      }
    }

    if (okCount === 0) {
      return {
        source: "rss",
        ok: false,
        articles: [],
        error: firstError || "Alle gecureerde RSS-feeds onbereikbaar."
      };
    }

    collected.sort(function (a, b) {
      return new Date(b.published_at).getTime() - new Date(a.published_at).getTime();
    });

    return {
      source: "rss",
      ok: true,
      articles: collected.slice(0, limit),
      error: null
    };
  }

  // ---------- Unified Live News Orchestrator ----------

  const CONNECTOR_MAP = {
    google_news: fetchGoogleNewsRss,
    arxiv: fetchArxivPapers,
    hn_algolia: fetchHackerNewsAlgolia,
    rss: fetchCuratedRssFeeds
  };

  // Run requested live news connectors in parallel and normalize all fetched articles.
  async function fetchLiveNews(options) {
    const opts = options || {};
    const browserOnly = opts.browserOnly === true;
    const queryUsed = resolveSearchQuery(opts.query, opts.theme);
    const fetchedAt = new Date().toISOString();

    let requested;
    if (Array.isArray(opts.sources) && opts.sources.length > 0) {
      requested = opts.sources.map(function (s) { return String(s).trim(); });
    } else if (typeof opts.sources === "string" && opts.sources.trim()) {
      requested = opts.sources.split(",").map(function (s) { return s.trim(); }).filter(Boolean);
    } else {
      requested = LIVE_SOURCES.map(function (s) { return s.id; });
    }

    const activeSources = requested.filter(function (id) {
      const meta = LIVE_SOURCES.find(function (s) { return s.id === id; });
      if (!meta) return false;
      if (browserOnly && !meta.corsOpen) return false;
      return true;
    });

    if (browserOnly && activeSources.length === 0) {
      activeSources.push("hn_algolia");
    }

    const settled = await Promise.allSettled(
      activeSources.map(function (id) {
        const fn = CONNECTOR_MAP[id];
        return fn({
          query: opts.query,
          theme: opts.theme,
          limit: opts.limit,
          fetchImpl: opts.fetchImpl,
          timeoutMs: opts.timeoutMs
        });
      })
    );

    const articles = [];
    const sourceStatuses = [];

    for (let i = 0; i < activeSources.length; i++) {
      const id = activeSources[i];
      const meta = LIVE_SOURCES.find(function (s) { return s.id === id; }) || { id: id, label: id };
      const outcome = settled[i];

      if (outcome.status === "fulfilled" && outcome.value) {
        const val = outcome.value;
        sourceStatuses.push({
          source: id,
          label: meta.label,
          ok: Boolean(val.ok),
          count: Array.isArray(val.articles) ? val.articles.length : 0,
          error: val.error || null
        });
        if (Array.isArray(val.articles)) {
          for (let j = 0; j < val.articles.length; j++) {
            const a = val.articles[j];
            if (!a || !a.title) continue;
            articles.push({
              title: String(a.title).trim(),
              summary: String(a.summary || a.title).trim(),
              url: String(a.url || "").trim(),
              publisher: String(a.publisher || meta.label).trim(),
              source_category: inferSourceCategory(a.url, a.publisher, a.source_category),
              published_at: toIsoDate(a.published_at),
              live_source: id
            });
          }
        }
      } else {
        const errMsg = outcome.reason && outcome.reason.message
          ? outcome.reason.message
          : String(outcome.reason || "Onbekende fout");
        sourceStatuses.push({
          source: id,
          label: meta.label,
          ok: false,
          count: 0,
          error: errMsg
        });
      }
    }

    return {
      articles: articles,
      source_statuses: sourceStatuses,
      fetched_at: fetchedAt,
      query_used: queryUsed,
      browser_only: browserOnly
    };
  }

  return {
    LIVE_SOURCES: LIVE_SOURCES,
    THEME_SEARCH_QUERIES: THEME_SEARCH_QUERIES,
    decodeXmlEntities: decodeXmlEntities,
    stripHtml: stripHtml,
    parseRssItems: parseRssItems,
    parseAtomEntries: parseAtomEntries,
    inferSourceCategory: inferSourceCategory,
    fetchGoogleNewsRss: fetchGoogleNewsRss,
    fetchArxivPapers: fetchArxivPapers,
    fetchHackerNewsAlgolia: fetchHackerNewsAlgolia,
    fetchCuratedRssFeeds: fetchCuratedRssFeeds,
    fetchLiveNews: fetchLiveNews
  };
});
