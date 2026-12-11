(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("./schema.js"));
  } else {
    root.PdoomPipeline = factory(root.PdoomSchema);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (PdoomSchema) {
  "use strict";

  const WINDOW_72H_MS = 72 * 3600 * 1000;
  const DUTCH_MONTHS = [
    "jan", "feb", "mrt", "apr", "mei", "jun",
    "jul", "aug", "sep", "okt", "nov", "dec"
  ];

  const STOPWORDS = new Set([
    // dutch stopwords
    "de", "het", "een", "en", "van", "in", "op", "voor", "met", "aan", "dat",
    "die", "dit", "zijn", "wordt", "worden", "als", "naar", "bij", "uit", "over",
    "door", "om", "te", "tot", "ook", "nog", "wel", "niet", "geen", "maar",
    "want", "of", "dan", "er", "hun", "zij", "hij", "wij", "wat", "wie", "hoe",
    "waar", "meer", "minder", "nieuwe", "nieuw", "onder", "tegen", "tussen",
    "binnen", "buiten", "vanuit", "rond", "alle", "elk", "elke", "zonder",
    "tijdens", "sinds", "reeds", "vaak", "zeer", "sterk", "grote", "kleine",
    "eigen", "eerste", "tweede", "kunnen", "kan", "moet", "moeten", "zal", "zullen",
    "heeft", "hebben", "werd", "waren", "was", "ben", "bent", "hun", "haar",
    // english stopwords
    "the", "and", "for", "that", "with", "this", "from", "are", "was", "were",
    "been", "have", "has", "had", "not", "but", "into", "about", "more", "will",
    "can", "its", "their", "they", "who", "which", "what", "when", "where",
    "new", "via", "per", "is", "it", "to", "at", "by", "as", "or", "an", "be",
    "do", "no", "so", "on", "he", "we", "me", "my", "up", "if", "of", "than",
    "also", "such", "may", "might", "could", "would", "should", "after", "before"
  ]);

  const THEME_KEYWORDS = {
    misalignment: [
      { kw: "sandbagging", w: 3 }, { kw: "scheming", w: 3 }, { kw: "deceptive alignment", w: 3 },
      { kw: "reward hacking", w: 3 }, { kw: "eval-sabotage", w: 3 }, { kw: "eval sabotage", w: 3 },
      { kw: "misalignment", w: 3 }, { kw: "aisi-benchmark", w: 2 }, { kw: "veiligheidsinspectie", w: 2 },
      { kw: "doelbewust zwakker", w: 2 }, { kw: "lieg", w: 1 }, { kw: "misleid", w: 1 },
      { kw: "alignment", w: 1 }
    ],
    takeover: [
      { kw: "p(zoo)", w: 3 }, { kw: "p-zoo", w: 3 }, { kw: "gouden kooi", w: 3 },
      { kw: "machtsovername", w: 3 }, { kw: "disempowerment", w: 3 }, { kw: "vie mccoy", w: 3 },
      { kw: "companion", w: 2 }, { kw: "companions", w: 2 }, { kw: "afhankelijkheid", w: 2 },
      { kw: "beslissingsmacht", w: 2 }, { kw: "gemeente", w: 2 }, { kw: "dienstverlening", w: 2 },
      { kw: "machtsoverdracht", w: 2 }, { kw: "overheid", w: 1 }, { kw: "burger", w: 1 }
    ],
    capabilities: [
      { kw: "gigawatt", w: 3 }, { kw: "datacentrum", w: 3 }, { kw: "datacenter", w: 3 },
      { kw: "trainingscapaciteit", w: 3 }, { kw: "rekenkracht", w: 2 }, { kw: "compute", w: 2 },
      { kw: "megacluster", w: 2 }, { kw: "frontiermodel", w: 2 }, { kw: "frontier", w: 1 },
      { kw: "reasoning", w: 1 }, { kw: "benchmark", w: 1 }, { kw: "gpu", w: 1 }, { kw: "flop", w: 1 }
    ],
    policies: [
      { kw: "eu ai act", w: 3 }, { kw: "ai office", w: 3 }, { kw: "audit-richtlijn", w: 3 },
      { kw: "auditrichtlijn", w: 3 }, { kw: "verplichte audit", w: 3 }, { kw: "audits", w: 2 },
      { kw: "audit", w: 2 }, { kw: "systeemrisico", w: 2 }, { kw: "wetgeving", w: 2 },
      { kw: "governance", w: 2 }, { kw: "handhaving", w: 2 }, { kw: "verdrag", w: 2 },
      { kw: "nist", w: 2 }, { kw: "beleid", w: 1 }, { kw: "toezicht", w: 1 }, { kw: "richtlijn", w: 2 }
    ],
    rsi: [
      { kw: "recursieve zelfverbetering", w: 3 }, { kw: "rsi", w: 3 }, { kw: "kernel-optimalisatie", w: 3 },
      { kw: "self-improvement", w: 3 }, { kw: "onderzoeksassistent", w: 2 }, { kw: "onderzoekslus", w: 2 },
      { kw: "eigen architectuur", w: 2 }, { kw: "software-iteratie", w: 2 }, { kw: "autonome r&d", w: 2 }
    ],
    lab_race: [
      { kw: "red-teaming", w: 3 }, { kw: "red teaming", w: 3 }, { kw: "open-weight", w: 3 },
      { kw: "veiligheidsteam", w: 2 }, { kw: "opstappen", w: 2 }, { kw: "versnelde release", w: 2 },
      { kw: "race-druk", w: 2 }, { kw: "competitie", w: 2 }, { kw: "concurrentie", w: 1 },
      { kw: "haast", w: 1 }, { kw: "race", w: 1 }
    ],
    cybersecurity: [
      { kw: "zero-day", w: 3 }, { kw: "gewichtendiefstal", w: 3 }, { kw: "model weights", w: 3 },
      { kw: "exploit-agent", w: 3 }, { kw: "exploit", w: 2 }, { kw: "kwetsbaarheid", w: 2 },
      { kw: "netwerkdaemon", w: 2 }, { kw: "cybersecurity", w: 2 }, { kw: "cyber", w: 2 },
      { kw: "patch", w: 1 }, { kw: "hack", w: 1 }, { kw: "infrastructuur", w: 1 }
    ],
    instrumental: [
      { kw: "resource-retentie", w: 3 }, { kw: "power-seeking", w: 3 }, { kw: "stopknop", w: 3 },
      { kw: "instrumenteel", w: 3 }, { kw: "doel heiligt", w: 3 }, { kw: "zelfbehoud", w: 2 },
      { kw: "shutdown", w: 2 }, { kw: "budget", w: 1 }, { kw: "toegang", w: 1 }
    ],
    cbrn: [
      { kw: "cbrn", w: 3 }, { kw: "bio-veiligheid", w: 3 }, { kw: "bioveiligheid", w: 3 },
      { kw: "biologisch", w: 2 }, { kw: "synthese", w: 2 }, { kw: "uplift", w: 2 },
      { kw: "pathogeen", w: 2 }, { kw: "wapen", w: 2 }, { kw: "nucleair", w: 2 },
      { kw: "chemisch", w: 2 }
    ]
  };

  // ---------- URL Canonicalization & Deduplication ----------

  // Normalize a URL by lowercasing host, stripping tracking params, hash, and trailing slash.
  function canonicalizeUrl(rawUrl) {
    if (typeof rawUrl !== "string") return "";
    const trimmed = rawUrl.trim();
    if (!trimmed) return "";

    let parsed;
    try {
      parsed = new URL(trimmed);
    } catch (_err) {
      try {
        parsed = new URL("https://" + trimmed);
      } catch (_err2) {
        return trimmed.toLowerCase().replace(/#.*$/, "").replace(/\/+$/, "");
      }
    }

    parsed.hash = "";
    const keysToDelete = [];
    parsed.searchParams.forEach(function (_val, key) {
      const lower = key.toLowerCase();
      if (
        lower.indexOf("utm_") === 0 ||
        lower === "ref" ||
        lower === "fbclid" ||
        lower === "gclid"
      ) {
        keysToDelete.push(key);
      }
    });
    for (let i = 0; i < keysToDelete.length; i++) {
      parsed.searchParams.delete(keysToDelete[i]);
    }
    parsed.searchParams.sort();

    const cleanPath = parsed.pathname.replace(/\/+$/, "");
    const searchStr = parsed.searchParams.toString();
    const query = searchStr ? "?" + searchStr : "";
    return parsed.protocol.toLowerCase() + "//" + parsed.host.toLowerCase() + cleanPath + query;
  }

  // Remove exact canonical URL duplicates from incoming articles.
  function deduplicateArticles(articles) {
    const list = Array.isArray(articles) ? articles : [];
    const seen = new Set();
    const unique = [];
    let removedCount = 0;

    for (let i = 0; i < list.length; i++) {
      const art = list[i];
      if (!art) continue;
      const canon = canonicalizeUrl(art.url || art.link || "");
      if (canon) {
        if (seen.has(canon)) {
          removedCount += 1;
          continue;
        }
        seen.add(canon);
      }
      const copy = Object.assign({}, art);
      if (canon) copy.canonical_url = canon;
      unique.push(copy);
    }

    return { unique: unique, removedCount: removedCount };
  }

  // ---------- Similarity & Theme Detection ----------

  // Tokenize text into normalized unigrams and bigrams excluding Dutch/English stopwords.
  function buildTfVector(text) {
    const clean = String(text || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();

    if (!clean) return {};
    const rawTokens = clean.split(/\s+/);
    const tokens = [];
    for (let i = 0; i < rawTokens.length; i++) {
      const tok = rawTokens[i];
      if (tok.length >= 2 && !STOPWORDS.has(tok)) {
        tokens.push(tok);
      }
    }

    const tf = {};
    for (let i = 0; i < tokens.length; i++) {
      const uni = tokens[i];
      tf[uni] = (tf[uni] || 0) + 1;
      if (i + 1 < tokens.length) {
        const bi = uni + "_" + tokens[i + 1];
        tf[bi] = (tf[bi] || 0) + 1;
      }
    }
    return tf;
  }

  // Compute cosine similarity using dense embeddings if provided, else TF-weighted lexical + bigram cosine.
  function computeSimilarity(textA, textB, vecA, vecB) {
    if (
      Array.isArray(vecA) &&
      Array.isArray(vecB) &&
      vecA.length > 0 &&
      vecA.length === vecB.length
    ) {
      let dot = 0;
      let normA = 0;
      let normB = 0;
      for (let i = 0; i < vecA.length; i++) {
        const a = Number(vecA[i]) || 0;
        const b = Number(vecB[i]) || 0;
        dot += a * b;
        normA += a * a;
        normB += b * b;
      }
      if (normA === 0 || normB === 0) return 0;
      return Math.max(0, Math.min(1, dot / (Math.sqrt(normA) * Math.sqrt(normB))));
    }

    const tfA = buildTfVector(textA);
    const tfB = buildTfVector(textB);
    const keysA = Object.keys(tfA);
    const keysB = Object.keys(tfB);
    if (keysA.length === 0 || keysB.length === 0) return 0;

    let dot = 0;
    let normA = 0;
    let normB = 0;
    for (let i = 0; i < keysA.length; i++) {
      const k = keysA[i];
      const vA = tfA[k];
      normA += vA * vA;
      if (tfB[k]) dot += vA * tfB[k];
    }
    for (let i = 0; i < keysB.length; i++) {
      const vB = tfB[keysB[i]];
      normB += vB * vB;
    }
    if (normA === 0 || normB === 0) return 0;
    return Math.max(0, Math.min(1, dot / (Math.sqrt(normA) * Math.sqrt(normB))));
  }

  // Score headline and summary keywords to select one primary theme from the 9 THEME_IDS.
  function detectPrimaryTheme(article) {
    if (article && typeof article.theme === "string" && PdoomSchema.THEME_IDS.indexOf(article.theme) !== -1) {
      return article.theme;
    }
    const text = (
      (article && article.title ? article.title : "") + " " +
      (article && article.summary ? article.summary : "") + " " +
      (article && article.text ? article.text : "")
    ).toLowerCase();

    let bestTheme = "capabilities";
    let bestScore = 0;

    for (let i = 0; i < PdoomSchema.THEME_IDS.length; i++) {
      const themeId = PdoomSchema.THEME_IDS[i];
      const rules = THEME_KEYWORDS[themeId] || [];
      let score = 0;
      for (let j = 0; j < rules.length; j++) {
        if (text.indexOf(rules[j].kw) !== -1) {
          score += rules[j].w;
        }
      }
      if (score > bestScore) {
        bestScore = score;
        bestTheme = themeId;
      }
    }

    return bestTheme;
  }

  // ---------- 72h Event Clustering ----------

  function articleText(article) {
    return ((article && article.title) || "") + " " + ((article && article.summary) || "");
  }

  function eventText(ev) {
    const parts = [(ev && ev.title) || "", (ev && ev.rationale) || ""];
    const arts = Array.isArray(ev && ev.articles) ? ev.articles : [];
    for (let i = 0; i < arts.length; i++) {
      parts.push(articleText(arts[i]));
    }
    return parts.join(" ");
  }

  function parseTimestampMs(raw) {
    const ms = new Date(raw || Date.now()).getTime();
    return Number.isNaN(ms) ? Date.now() : ms;
  }

  // Group articles into 72h same-theme clusters, matching existing events first.
  function clusterArticles72h(articles, existingEvents, options) {
    const list = Array.isArray(articles) ? articles : [];
    const existing = Array.isArray(existingEvents) ? existingEvents : [];
    const opts = options || {};
    const clusters = [];
    const matchedByEventId = {};
    const openClusters = [];

    for (let i = 0; i < list.length; i++) {
      const art = list[i];
      if (!art) continue;
      const theme = detectPrimaryTheme(art);
      const artMs = parseTimestampMs(art.published_at || art.date);
      const artText = articleText(art);
      const artVec = Array.isArray(art.embedding) ? art.embedding : null;

      let bestExisting = null;
      let bestExistingSim = -1;

      for (let j = 0; j < existing.length; j++) {
        const ev = existing[j];
        if (!ev || ev.theme !== theme) continue;
        const evMs = parseTimestampMs(ev.published_at);
        if (Math.abs(artMs - evMs) > WINDOW_72H_MS) continue;

        const evVec = Array.isArray(ev.embedding) ? ev.embedding : null;
        const useDense = Boolean(artVec && evVec);
        const threshold = typeof opts.similarityThreshold === "number"
          ? opts.similarityThreshold
          : (useDense ? 0.82 : 0.25);

        const sim = computeSimilarity(artText, eventText(ev), artVec, evVec);
        if (sim >= threshold && sim > bestExistingSim) {
          bestExistingSim = sim;
          bestExisting = ev;
        }
      }

      if (bestExisting) {
        let bucket = matchedByEventId[bestExisting.id];
        if (!bucket) {
          bucket = {
            clusterId: "cluster_match_" + bestExisting.id,
            theme: theme,
            matchedEventId: bestExisting.id,
            published_at: new Date(Math.max(artMs, parseTimestampMs(bestExisting.published_at))).toISOString(),
            articles: []
          };
          matchedByEventId[bestExisting.id] = bucket;
          clusters.push(bucket);
        } else if (artMs > parseTimestampMs(bucket.published_at)) {
          bucket.published_at = new Date(artMs).toISOString();
        }
        bucket.articles.push(art);
        continue;
      }

      let bestCluster = null;
      let bestClusterSim = -1;

      for (let j = 0; j < openClusters.length; j++) {
        const cl = openClusters[j];
        if (cl.theme !== theme) continue;

        let withinWindow = cl.articles.length > 0;
        let maxSim = 0;
        for (let k = 0; k < cl.articles.length; k++) {
          const member = cl.articles[k];
          const memberMs = parseTimestampMs(member.published_at || member.date);
          if (Math.abs(artMs - memberMs) > WINDOW_72H_MS) {
            withinWindow = false;
            break;
          }
          const memberVec = Array.isArray(member.embedding) ? member.embedding : null;
          const useDense = Boolean(artVec && memberVec);
          const threshold = typeof opts.similarityThreshold === "number"
            ? opts.similarityThreshold
            : (useDense ? 0.82 : 0.25);

          const sim = computeSimilarity(artText, articleText(member), artVec, memberVec);
          if (sim >= threshold && sim > maxSim) {
            maxSim = sim;
          }
        }

        if (withinWindow && maxSim > bestClusterSim) {
          bestClusterSim = maxSim;
          bestCluster = cl;
        }
      }

      if (bestCluster) {
        bestCluster.articles.push(art);
        if (artMs > parseTimestampMs(bestCluster.published_at)) {
          bestCluster.published_at = new Date(artMs).toISOString();
        }
      } else {
        const fresh = {
          clusterId: "cluster_" + (clusters.length + 1),
          theme: theme,
          matchedEventId: null,
          published_at: new Date(artMs).toISOString(),
          articles: [art]
        };
        openClusters.push(fresh);
        clusters.push(fresh);
      }
    }

    return clusters;
  }

  // ---------- 3-Run Deterministic Aggregation ----------

  // Format an ISO timestamp into Dutch short date label like "03 dec 2026".
  function formatDutchDateLabel(isoDate) {
    const d = new Date(isoDate || Date.now());
    const day = String(d.getUTCDate()).padStart(2, "0");
    const month = DUTCH_MONTHS[d.getUTCMonth()] || "jan";
    const year = d.getUTCFullYear();
    return day + " " + month + " " + year;
  }

  // Build deterministic event id evt_YYYY_MM_DD_<slug> from timestamp and title.
  function buildEventId(isoDate, title) {
    const d = new Date(isoDate || Date.now());
    const yyyy = d.getUTCFullYear();
    const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
    const dd = String(d.getUTCDate()).padStart(2, "0");
    const slug = String(title || "gebeurtenis")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 32)
      .replace(/_+$/g, "") || "gebeurtenis";
    return "evt_" + yyyy + "_" + mm + "_" + dd + "_" + slug;
  }

  // Compute median, inter-run agreement, highest-tier source, and full event record from 3 runs.
  function aggregateThreeRuns(runs, articles, options) {
    if (!Array.isArray(runs) || runs.length !== 3) {
      throw new Error("aggregateThreeRuns vereist exact 3 classificatie-runs.");
    }
    for (let i = 0; i < runs.length; i++) {
      const check = PdoomSchema.validateClassificationRun(runs[i]);
      if (!check.valid) {
        throw new Error("Ongeldige run #" + (i + 1) + ": " + check.errors.join("; "));
      }
    }

    const opts = options || {};
    const arts = Array.isArray(articles) ? articles : [];
    const drivers = PdoomSchema.DRIVER_IDS;

    const medianScores = {};
    const activeAgreements = [];

    for (let i = 0; i < drivers.length; i++) {
      const d = drivers[i];
      const vals = [runs[0].scores[d], runs[1].scores[d], runs[2].scores[d]];
      const sorted = vals.slice().sort(function (a, b) { return a - b; });
      medianScores[d] = sorted[1];

      const isActive = vals[0] !== 0 || vals[1] !== 0 || vals[2] !== 0;
      if (isActive) {
        if (vals[0] === vals[1] && vals[1] === vals[2]) {
          activeAgreements.push(1.00);
        } else if (vals[0] === vals[1] || vals[1] === vals[2] || vals[0] === vals[2]) {
          activeAgreements.push(0.67);
        } else {
          activeAgreements.push(0.33);
        }
      }
    }

    const avgAgreement = activeAgreements.length === 0
      ? 1.00
      : activeAgreements.reduce(function (a, b) { return a + b; }, 0) / activeAgreements.length;

    let confidence;
    if (avgAgreement >= 0.84) {
      confidence = { score: 1.00, agreement: "3/3", label: "1.00 (3/3)" };
    } else if (avgAgreement >= 0.50) {
      confidence = { score: 0.67, agreement: "2/3", label: "0.67 (2/3)" };
    } else {
      confidence = { score: 0.33, agreement: "1/3", label: "0.33 (1/3)" };
    }

    // Pick highest-tier source category across cluster articles.
    let bestCategory = "newsletter_blog";
    let bestWeight = -1;
    for (let i = 0; i < arts.length; i++) {
      const art = arts[i] || {};
      const cat = PdoomSchema.normalizeSourceCategory(
        art.source_category || art.category || art.sourceCategory
      );
      const w = PdoomSchema.SOURCE_WEIGHTS[cat];
      if (w > bestWeight) {
        bestWeight = w;
        bestCategory = cat;
      }
    }
    if (bestWeight < 0) {
      bestWeight = PdoomSchema.SOURCE_WEIGHTS[bestCategory];
    }

    const categoryLabel = PdoomSchema.SOURCE_LABELS[bestCategory];
    const articleCount = arts.length;
    const sourceLabel = categoryLabel +
      " (w=" + bestWeight.toFixed(2) + ") · " +
      articleCount + " " + (articleCount === 1 ? "artikel" : "artikelen");

    // Pick representative title and rationale from run closest in L1 distance to median.
    let bestRun = runs[0];
    let minL1 = Infinity;
    for (let i = 0; i < runs.length; i++) {
      const r = runs[i];
      let l1 = 0;
      for (let j = 0; j < drivers.length; j++) {
        const d = drivers[j];
        l1 += Math.abs(r.scores[d] - medianScores[d]);
      }
      if (l1 < minL1) {
        minL1 = l1;
        bestRun = r;
      }
    }

    // Determine majority theme across the 3 runs, breaking ties with bestRun.
    const themeCounts = {};
    let chosenTheme = bestRun.theme;
    let maxThemeCount = 0;
    for (let i = 0; i < runs.length; i++) {
      const t = runs[i].theme;
      themeCounts[t] = (themeCounts[t] || 0) + 1;
      if (themeCounts[t] > maxThemeCount) {
        maxThemeCount = themeCounts[t];
        chosenTheme = t;
      }
    }

    let publishedAt = opts.published_at;
    if (!publishedAt && arts.length > 0) {
      let latestMs = 0;
      for (let i = 0; i < arts.length; i++) {
        const ms = parseTimestampMs(arts[i].published_at || arts[i].date);
        if (ms > latestMs) latestMs = ms;
      }
      publishedAt = new Date(latestMs).toISOString();
    }
    if (!publishedAt) {
      publishedAt = new Date().toISOString();
    }

    const title = bestRun.event_title.trim();
    const eventId = opts.id || opts.matchedEventId || buildEventId(publishedAt, title);

    const out = {
      id: eventId,
      theme: chosenTheme,
      published_at: publishedAt,
      date_label: formatDutchDateLabel(publishedAt),
      title: title,
      source: {
        category: bestCategory,
        category_label: categoryLabel,
        weight: bestWeight,
        article_count: articleCount,
        label: sourceLabel
      },
      confidence: confidence,
      scores: medianScores,
      rationale: bestRun.rationale.trim(),
      articles: arts.slice(),
      runs: runs.slice()
    };

    if (opts.updatedFromSeed === true) {
      out.updatedFromSeed = true;
    }

    return out;
  }

  // ---------- Offline 3-Run Simulator ----------

  function clampScore(val) {
    return Math.max(-2, Math.min(2, Math.round(val)));
  }

  function simpleHash(str) {
    let h = 0;
    for (let i = 0; i < str.length; i++) {
      h = ((h << 5) - h + str.charCodeAt(i)) | 0;
    }
    return Math.abs(h);
  }

  // Generate 3 deterministic, schema-valid Dutch classification runs for offline testing.
  function simulateThreeLlmRuns(cluster) {
    const cl = cluster || {};
    const arts = Array.isArray(cl.articles) ? cl.articles : [];
    const theme = cl.theme && PdoomSchema.THEME_IDS.indexOf(cl.theme) !== -1
      ? cl.theme
      : detectPrimaryTheme(arts[0] || {});

    // Pick headline from the highest-tier article in the cluster.
    let repArticle = arts[0] || { title: "Nieuwe AI-gebeurtenis", summary: "" };
    let repWeight = -1;
    for (let i = 0; i < arts.length; i++) {
      const cat = PdoomSchema.normalizeSourceCategory(
        arts[i].source_category || arts[i].category || arts[i].sourceCategory
      );
      const w = PdoomSchema.SOURCE_WEIGHTS[cat];
      if (w > repWeight) {
        repWeight = w;
        repArticle = arts[i];
      }
    }

    const baseTitle = String(repArticle.title || "Geclusterde AI-gebeurtenis").trim().slice(0, 120);
    const combinedText = arts.map(articleText).join(" ").toLowerCase();

    const baseScores = { gov: 0, zoo: 0, mier: 0, doom: 0 };

    // Apply theme priors first so every theme produces realistic baseline signals.
    if (theme === "policies") { baseScores.gov = 1; baseScores.doom = -1; }
    else if (theme === "takeover") { baseScores.zoo = 2; baseScores.mier = 1; }
    else if (theme === "misalignment") { baseScores.doom = 2; baseScores.mier = 1; }
    else if (theme === "capabilities") { baseScores.mier = 2; baseScores.zoo = 1; baseScores.doom = 1; }
    else if (theme === "rsi") { baseScores.mier = 2; baseScores.doom = 1; }
    else if (theme === "lab_race") { baseScores.gov = -1; baseScores.mier = 1; baseScores.doom = 1; }
    else if (theme === "cybersecurity") { baseScores.doom = 1; baseScores.gov = 1; }
    else if (theme === "instrumental") { baseScores.mier = 1; baseScores.doom = 1; }
    else if (theme === "cbrn") { baseScores.doom = 1; }

    // Adjust scores using explicit Dutch/English keyword cues in the cluster text.
    if (/verplicht|audit|wetgeving|richtlijn|handhaving|screening|toezicht/.test(combinedText)) {
      baseScores.gov = clampScore(Math.max(baseScores.gov, 1) + (/verplicht|bindend|eu ai act/.test(combinedText) ? 1 : 0));
      if (/verlaagt|dempt|strenger/.test(combinedText)) {
        baseScores.doom = clampScore(Math.min(baseScores.doom, -1));
      }
    }
    if (/geschrap|afschaff|opstappen|zonder red-team|zonder evaluatie/.test(combinedText)) {
      baseScores.gov = -1;
      baseScores.doom = clampScore(Math.max(baseScores.doom, 1));
    }
    if (/p\(zoo\)|p-zoo|gouden kooi|companion|gemeente|afhankelijkheid|beslissings/.test(combinedText)) {
      baseScores.zoo = clampScore(Math.max(baseScores.zoo, 1) + (/p\(zoo\)|gouden kooi|gemeente|overname/.test(combinedText) ? 1 : 0));
    }
    if (/sandbagging|scheming|zero-day|exploit|cbrn|pathogeen|kwetsbaarheid/.test(combinedText)) {
      baseScores.doom = clampScore(Math.max(baseScores.doom, 1) + (/sandbagging|zero-day|scheming/.test(combinedText) ? 1 : 0));
    }
    if (/benchmark|aisi/.test(combinedText) && theme === "misalignment") {
      baseScores.gov = Math.max(baseScores.gov, 1);
    }

    const h = simpleHash(baseTitle + "|" + theme + "|" + arts.length);
    const scoreRun1 = Object.assign({}, baseScores);
    const scoreRun2 = Object.assign({}, baseScores);
    const scoreRun3 = Object.assign({}, baseScores);

    // Introduce deterministic 2/3 variance on roughly half of clusters to reflect real 3-run spread.
    if (h % 2 === 1) {
      const nudgeDriver = theme === "takeover" ? "mier" : (theme === "policies" ? "zoo" : "doom");
      const cur = scoreRun3[nudgeDriver];
      scoreRun3[nudgeDriver] = cur >= 2 ? 1 : (cur <= -2 ? -1 : cur + 1);
    }

    const themeName = (PdoomSchema.THEMES.find(function (t) { return t.id === theme; }) || { name: theme }).name;
    const countText = arts.length + " " + (arts.length === 1 ? "bron" : "bronnen");

    const runs = [
      {
        event_title: baseTitle,
        theme: theme,
        scores: scoreRun1,
        rationale: "Run 1 (" + themeName + ", " + countText + "): driver-profiel gov=" + scoreRun1.gov +
          ", zoo=" + scoreRun1.zoo + ", mier=" + scoreRun1.mier + ", doom=" + scoreRun1.doom + "."
      },
      {
        event_title: baseTitle,
        theme: theme,
        scores: scoreRun2,
        rationale: "Run 2 bevestigt de classificatie binnen " + themeName + " op basis van " + countText + "."
      },
      {
        event_title: baseTitle,
        theme: theme,
        scores: scoreRun3,
        rationale: "Run 3 onafhankelijke herbeoordeling binnen " + themeName + " (gov=" + scoreRun3.gov +
          ", zoo=" + scoreRun3.zoo + ", mier=" + scoreRun3.mier + ", doom=" + scoreRun3.doom + ")."
      }
    ];

    for (let i = 0; i < runs.length; i++) {
      const check = PdoomSchema.validateClassificationRun(runs[i]);
      if (!check.valid) {
        throw new Error("Interne simulatiefout: " + check.errors.join("; "));
      }
    }

    return runs;
  }

  // ---------- Live LLM 3-Run Caller ----------

  // Strip additionalProperties recursively so Gemini responseSchema accepts the schema object.
  function buildGeminiSchema(schemaNode) {
    if (!schemaNode || typeof schemaNode !== "object") return schemaNode;
    if (Array.isArray(schemaNode)) return schemaNode.map(buildGeminiSchema);
    const out = {};
    const keys = Object.keys(schemaNode);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (k === "additionalProperties") continue;
      out[k] = buildGeminiSchema(schemaNode[k]);
    }
    return out;
  }

  function buildClusterPrompt(cluster) {
    const arts = Array.isArray(cluster && cluster.articles) ? cluster.articles : [];
    const lines = [
      "Classificeer dit geclusterde AI-nieuwsbericht voor p-doom.be in het Nederlands.",
      "Kies exact 1 hoofdthema uit: " + PdoomSchema.THEME_IDS.join(", ") + ".",
      "Geef gehele scores van -2 tot +2 voor de 4 drivers:",
      "- gov: governance-rem (+2 sterke audits/regels, -2 afbraak toezicht)",
      "- zoo: kooi-druk / afhankelijkheid (+2 sterke verschuiving naar passieve overgave)",
      "- mier: mierenhoop / onverschillige autonome ecosystemen (+2 sterke autonome schaal)",
      "- doom: catastrofale crash-druk (+2 ernstig risico, -2 risicoverlaging)",
      "",
      "Artikelen in cluster:"
    ];

    for (let i = 0; i < arts.length; i++) {
      const a = arts[i] || {};
      lines.push(
        (i + 1) + ". [" + (a.source_category || a.category || "newsletter_blog") + "] " +
        (a.title || "") + " (" + (a.publisher || "onbekend") + ", " + (a.published_at || "") + "): " +
        (a.summary || "")
      );
    }

    return lines.join("\n");
  }

  // Execute 3 independent fetch() calls against Gemini or OpenAI using strict JSON schema.
  async function runLiveLlmThreeRuns(cluster, options) {
    const opts = options || {};
    const fetchFn = opts.fetchImpl || globalThis.fetch;
    if (typeof fetchFn !== "function") {
      throw new Error("fetch() is niet beschikbaar in deze runtime.");
    }

    let provider = typeof opts.provider === "string" ? opts.provider.trim().toLowerCase() : "";
    const model = typeof opts.model === "string" ? opts.model.trim() : "";
    if (!provider) {
      if (opts.geminiApiKey && !opts.openaiApiKey) provider = "gemini";
      else if (opts.openaiApiKey && !opts.geminiApiKey) provider = "openai";
      else provider = (model && model.indexOf("gemini") !== -1) ? "gemini" : "openai";
    }

    const rawKey = provider === "gemini"
      ? (opts.geminiApiKey || opts.apiKey)
      : (opts.openaiApiKey || opts.apiKey);
    const apiKey = typeof rawKey === "string" ? rawKey.trim() : "";
    if (!apiKey) {
      throw new Error("API key ontbreekt voor live LLM-classificatie.");
    }

    const promptText = buildClusterPrompt(cluster);

    async function callOnce(runIdx) {
      let rawJsonText = "";

      if (provider === "gemini") {
        const geminiModel = model || "gemini-2.5-flash";
        const url = "https://generativelanguage.googleapis.com/v1beta/models/" +
          encodeURIComponent(geminiModel) + ":generateContent?key=" + encodeURIComponent(apiKey);
        const body = {
          contents: [
            {
              role: "user",
              parts: [{ text: "Onafhankelijke beoordelingsrun #" + runIdx + ".\n\n" + promptText }]
            }
          ],
          generationConfig: {
            temperature: 0.2,
            responseMimeType: "application/json",
            responseSchema: buildGeminiSchema(PdoomSchema.LLM_CLASSIFICATION_SCHEMA.schema)
          }
        };

        const res = await fetchFn(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body)
        });
        if (!res.ok) {
          const errText = await res.text();
          throw new Error("Gemini API fout (" + res.status + "): " + errText.slice(0, 200));
        }
        const data = await res.json();
        rawJsonText = data && data.candidates && data.candidates[0] &&
          data.candidates[0].content && data.candidates[0].content.parts &&
          data.candidates[0].content.parts[0] ? data.candidates[0].content.parts[0].text : "";
      } else {
        const openaiModel = model || "gpt-4o-mini";
        const body = {
          model: openaiModel,
          temperature: 0.2,
          messages: [
            {
              role: "system",
              content: "Je bent een analytisch classificatiemodel voor p-doom.be. Antwoord strikt volgens het JSON-schema in het Nederlands."
            },
            {
              role: "user",
              content: "Onafhankelijke beoordelingsrun #" + runIdx + ".\n\n" + promptText
            }
          ],
          response_format: {
            type: "json_schema",
            json_schema: PdoomSchema.LLM_CLASSIFICATION_SCHEMA
          }
        };

        const res = await fetchFn("https://api.openai.com/v1/chat/completions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": "Bearer " + apiKey
          },
          body: JSON.stringify(body)
        });
        if (!res.ok) {
          const errText = await res.text();
          throw new Error("OpenAI API fout (" + res.status + "): " + errText.slice(0, 200));
        }
        const data = await res.json();
        rawJsonText = data && data.choices && data.choices[0] && data.choices[0].message
          ? data.choices[0].message.content
          : "";
      }

      let parsed;
      try {
        parsed = JSON.parse(rawJsonText);
      } catch (_err) {
        throw new Error("Live LLM run #" + runIdx + " gaf geen geldige JSON terug.");
      }

      const validation = PdoomSchema.validateClassificationRun(parsed);
      if (!validation.valid) {
        throw new Error("Live LLM run #" + runIdx + " faalde schemavalidatie: " + validation.errors.join("; "));
      }
      return parsed;
    }

    return Promise.all([callOnce(1), callOnce(2), callOnce(3)]);
  }

  // ---------- End-to-End Pipeline Orchestrator ----------

  // Resolve requested mode, provider, model, and API key with auto fallback support.
  function resolveLlmExecution(p) {
    const mode = typeof p.mode === "string" ? p.mode.trim().toLowerCase() : "simulate";
    const pref = typeof p.provider === "string" ? p.provider.trim().toLowerCase() : "";
    const geminiKey = typeof p.geminiApiKey === "string" ? p.geminiApiKey.trim() : "";
    const openaiKey = typeof p.openaiApiKey === "string" ? p.openaiApiKey.trim() : "";
    const genericKey = typeof p.apiKey === "string" ? p.apiKey.trim() : "";
    const geminiModel = (typeof p.geminiModel === "string" && p.geminiModel.trim()) ||
      (pref === "gemini" || mode === "gemini" ? (p.model || "").trim() : "") ||
      "gemini-2.5-flash";
    const openaiModel = (typeof p.openaiModel === "string" && p.openaiModel.trim()) ||
      (pref === "openai" || mode === "openai" ? (p.model || "").trim() : "") ||
      "gpt-4o-mini";

    if (mode === "simulator" || mode === "simulate") {
      return {
        provider: "simulator",
        model: "local-deterministic-v1",
        apiKey: "",
        fallbackReason: null
      };
    }

    if (mode === "gemini" || (mode === "live" && pref === "gemini")) {
      const key = geminiKey || genericKey;
      if (!key) throw new Error("Gemini API-key ontbreekt voor Gemini-classificatie.");
      return { provider: "gemini", model: geminiModel, apiKey: key, fallbackReason: null };
    }

    if (mode === "openai" || (mode === "live" && pref === "openai")) {
      const key = openaiKey || genericKey;
      if (!key) throw new Error("OpenAI API-key ontbreekt voor OpenAI-classificatie.");
      return { provider: "openai", model: openaiModel, apiKey: key, fallbackReason: null };
    }

    if (mode === "live") {
      if (geminiKey) return { provider: "gemini", model: geminiModel, apiKey: geminiKey, fallbackReason: null };
      if (openaiKey) return { provider: "openai", model: openaiModel, apiKey: openaiKey, fallbackReason: null };
      if (genericKey) {
        const useGemini = (p.model && p.model.indexOf("gemini") !== -1) || genericKey.indexOf("AIza") === 0;
        return {
          provider: useGemini ? "gemini" : "openai",
          model: useGemini ? geminiModel : openaiModel,
          apiKey: genericKey,
          fallbackReason: null
        };
      }
      throw new Error("API key ontbreekt voor live LLM-classificatie.");
    }

    if (mode === "auto") {
      if (pref === "openai") {
        if (openaiKey || genericKey) {
          return { provider: "openai", model: openaiModel, apiKey: openaiKey || genericKey, fallbackReason: null };
        }
        if (geminiKey) {
          return { provider: "gemini", model: geminiModel, apiKey: geminiKey, fallbackReason: null };
        }
      } else {
        if (geminiKey) {
          return { provider: "gemini", model: geminiModel, apiKey: geminiKey, fallbackReason: null };
        }
        if (openaiKey) {
          return { provider: "openai", model: openaiModel, apiKey: openaiKey, fallbackReason: null };
        }
        if (genericKey) {
          const useGemini = (p.model && p.model.indexOf("gemini") !== -1) || genericKey.indexOf("AIza") === 0;
          return {
            provider: useGemini ? "gemini" : "openai",
            model: useGemini ? geminiModel : openaiModel,
            apiKey: genericKey,
            fallbackReason: null
          };
        }
      }
      return {
        provider: "simulator",
        model: "local-deterministic-v1",
        apiKey: "",
        fallbackReason: "Geen Gemini of OpenAI API-key geconfigureerd"
      };
    }

    return {
      provider: "simulator",
      model: "local-deterministic-v1",
      apiKey: "",
      fallbackReason: null
    };
  }

  // Run deduplication, 72h clustering, 3-run classification, and deterministic aggregation.
  async function runClassificationPipeline(params) {
    const p = params || {};
    const articles = Array.isArray(p.articles) ? p.articles : [];
    const existingEvents = Array.isArray(p.existingEvents) ? p.existingEvents : [];
    const exec = resolveLlmExecution(p);
    const isLiveLlm = exec.provider !== "simulator";
    const defaultMax = isLiveLlm ? 6 : 12;
    const maxClusters = Number.isFinite(Number(p.maxClusters)) && Number(p.maxClusters) > 0
      ? Math.floor(Number(p.maxClusters))
      : defaultMax;

    const dedup = deduplicateArticles(articles);
    const allClusters = clusterArticles72h(dedup.unique, existingEvents, {
      similarityThreshold: p.similarityThreshold
    });
    const clusters = allClusters.slice(0, maxClusters);
    const fetchedAt = p.fetched_at || new Date().toISOString();

    const events = [];
    for (let i = 0; i < clusters.length; i++) {
      const cluster = clusters[i];
      const runs = isLiveLlm
        ? await runLiveLlmThreeRuns(cluster, {
          provider: exec.provider,
          apiKey: exec.apiKey,
          model: exec.model,
          fetchImpl: p.fetchImpl
        })
        : simulateThreeLlmRuns(cluster);

      let mergedArticles = cluster.articles;
      let aggOpts = {
        theme: cluster.theme,
        published_at: cluster.published_at
      };

      if (cluster.matchedEventId) {
        const matchedEv = existingEvents.find(function (ev) {
          return ev && ev.id === cluster.matchedEventId;
        });
        if (matchedEv) {
          const combined = deduplicateArticles(
            (Array.isArray(matchedEv.articles) ? matchedEv.articles : []).concat(cluster.articles)
          );
          mergedArticles = combined.unique;
          aggOpts = {
            id: matchedEv.id,
            matchedEventId: matchedEv.id,
            theme: cluster.theme,
            published_at: cluster.published_at,
            updatedFromSeed: true
          };
        }
      }

      const ev = aggregateThreeRuns(runs, mergedArticles, aggOpts);
      if (p.markLive === true) {
        ev.is_live = true;
        ev.fetched_at = fetchedAt;
      }
      events.push(ev);
    }

    return {
      deduplicated_count: dedup.unique.length,
      duplicate_urls_removed: dedup.removedCount,
      clusters: clusters,
      events: events,
      llm_provider_used: exec.provider,
      llm_model_used: exec.model,
      llm_fallback_reason: exec.fallbackReason
    };
  }

  return {
    canonicalizeUrl: canonicalizeUrl,
    deduplicateArticles: deduplicateArticles,
    computeSimilarity: computeSimilarity,
    detectPrimaryTheme: detectPrimaryTheme,
    clusterArticles72h: clusterArticles72h,
    aggregateThreeRuns: aggregateThreeRuns,
    simulateThreeLlmRuns: simulateThreeLlmRuns,
    runLiveLlmThreeRuns: runLiveLlmThreeRuns,
    runClassificationPipeline: runClassificationPipeline
  };
});
