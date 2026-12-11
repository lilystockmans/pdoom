(function () {
  "use strict";

  // ---------- Constants & State ----------

  const KURZGESAGT_VIDEOS = {
    ujkD4SxPKOI: {
      title: "AI Just Crossed the Terrifying Line - Now What?",
      desc: "autonome agents, reward hacking en veiligheidsgrenzen"
    },
    fa8k8IQ1_X0: {
      title: "A.I. - Humanity's Final Invention?",
      desc: "superintelligentie, intelligence explosion en het controleprobleem"
    }
  };

  const TEAM_MEMBERS = [
    { name: "Arda Aydemir", url: "https://www.linkedin.com/search/results/people/?keywords=Arda%20Aydemir", role: "in" },
    { name: "Brett Brulez", url: "https://www.linkedin.com/search/results/people/?keywords=Brett%20Brulez", role: "in" },
    { name: "Jeroen Pauwels", url: "https://www.linkedin.com/search/results/people/?keywords=Jeroen%20Pauwels", role: "in" },
    { name: "Joachim Vandeuren", url: "https://www.linkedin.com/search/results/people/?keywords=Joachim%20Vandeuren", role: "in" },
    { name: "Lily Stockmans", url: "https://www.linkedin.com/search/results/people/?keywords=Lily%20Stockmans", role: "in" },
    { name: "Maarten Hoebeke", url: "https://www.linkedin.com/search/results/people/?keywords=Maarten%20Hoebeke", role: "in" },
    { name: "Naomi Moschonas", url: "https://www.linkedin.com/search/results/people/?keywords=Naomi%20Moschonas", role: "in" },
    { name: "Narayan Sysmans", url: "https://www.linkedin.com/search/results/people/?keywords=Narayan%20Sysmans", role: "in" },
    { name: "Robin Machiels", url: "https://www.linkedin.com/search/results/people/?keywords=Robin%20Machiels", role: "in" },
    { name: "Ruben Massart", url: "https://www.linkedin.com/search/results/people/?keywords=Ruben%20Massart", role: "in" },
    { name: "Timothy Maree", url: "https://www.linkedin.com/search/results/people/?keywords=Timothy%20Maree", role: "in" },
    { name: "Wesley Bogaerts", url: "https://www.linkedin.com/search/results/people/?keywords=Wesley%20Bogaerts", role: "in" },
    { name: "Wesley Vaes", url: "https://www.linkedin.com/search/results/people/?keywords=Wesley%20Vaes", role: "in" },
    { name: "Massimo De Nittis", url: "https://www.syntrapxl.be/opleidingen/voltijdse-dagopleiding-full-stack-ai-automation-developer", role: "Docent" }
  ];

  let apiClient = null;
  let serverConfig = null;
  let currentDrivers = { ...PdoomSeedData.BASELINE_DRIVERS };
  let publicVotes = { ...PdoomSeedData.DEFAULT_VOTES };
  let latestEvents = [];
  let latestEventsResponse = null;
  let latestQueryString = "GET /api/events";
  let timelineSeries = PdoomSeedData.SERIES_ALL.slice();
  let timelineMilestones = PdoomSeedData.MILESTONES.slice();

  let activeTab = "nu";
  let activeMode = "news";
  let chartMode = "probs";
  let chartRange = "all";
  let selectedMilestoneId = "m6";
  let openThemes = new Set(["takeover", "misalignment"]);
  let openDrawers = new Set();
  let userVotedYn = null;
  let userNuance = null;
  let queuedArticles = [];
  let eventsDebounceTimer = null;

  // ---------- Safety & Formatting Helpers ----------

  // Escape untrusted text before inserting into HTML strings.
  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // Allow only http(s) URLs in rendered anchor href attributes.
  function safeUrl(rawUrl) {
    if (typeof rawUrl !== "string") return "#";
    const trimmed = rawUrl.trim();
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    return "#";
  }

  function pct(val) {
    return (val * 100).toFixed(1) + "%";
  }

  function formatSigned(val, decimals) {
    const n = Number(val) || 0;
    const prefix = n >= 0 ? "+" : "";
    return typeof decimals === "number" ? prefix + n.toFixed(decimals) : prefix + String(n);
  }

  function formatDutchDateShort(isoString) {
    const months = ["jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];
    const d = new Date(isoString || PdoomSeedData.REFERENCE_NOW);
    if (Number.isNaN(d.getTime())) return "10 dec 2026";
    return d.getUTCDate() + " " + months[d.getUTCMonth()] + " " + d.getUTCFullYear();
  }

  // Read LLM provider mode and in-memory Gemini/OpenAI keys from DOM controls.
  function getLlmConfig() {
    const modeEl = document.getElementById("pipelineModeSelect");
    const geminiKeyEl = document.getElementById("geminiApiKey");
    const geminiModelEl = document.getElementById("geminiModelName");
    const openaiKeyEl = document.getElementById("openaiApiKey");
    const openaiModelEl = document.getElementById("openaiModelName");

    const mode = modeEl ? modeEl.value : "auto";
    const geminiApiKey = geminiKeyEl ? geminiKeyEl.value.trim() : "";
    const geminiModel = geminiModelEl && geminiModelEl.value.trim() ? geminiModelEl.value.trim() : "gemini-2.5-flash";
    const openaiApiKey = openaiKeyEl ? openaiKeyEl.value.trim() : "";
    const openaiModel = openaiModelEl && openaiModelEl.value.trim() ? openaiModelEl.value.trim() : "gpt-4o-mini";

    return {
      mode: mode,
      provider: mode === "gemini" ? "gemini" : (mode === "openai" ? "openai" : undefined),
      geminiApiKey: geminiApiKey || undefined,
      openaiApiKey: openaiApiKey || undefined,
      geminiModel: geminiModel,
      openaiModel: openaiModel
    };
  }

  function buildLlmHeaders(llmCfg) {
    const headers = {};
    if (llmCfg && llmCfg.geminiApiKey) headers["X-Gemini-Api-Key"] = llmCfg.geminiApiKey;
    if (llmCfg && llmCfg.openaiApiKey) headers["X-OpenAI-Api-Key"] = llmCfg.openaiApiKey;
    return headers;
  }

  // ---------- API Client Layer ----------

  function buildEventsQuery(params) {
    const p = params || {};
    const search = new URLSearchParams();
    if (p.q && p.q.trim()) search.set("q", p.q.trim());
    if (p.theme && p.theme !== "all") search.set("theme", p.theme);
    if (p.driver && p.driver !== "all") search.set("driver", p.driver);
    if (p.period && p.period !== "all") search.set("period", p.period);
    if (p.live === true || p.live === "1" || p.live === "true") search.set("live", "1");
    if (Array.isArray(p.sources) && p.sources.length > 0) search.set("sources", p.sources.join(","));
    if (typeof p.limit === "number" && p.limit > 0) search.set("limit", String(p.limit));
    if (p.mode) search.set("mode", p.mode);
    if (p.provider) search.set("provider", p.provider);
    const qs = search.toString();
    return qs ? "/api/events?" + qs : "/api/events";
  }

  async function fetchJsonResult(url, options) {
    const res = await fetch(url, options);
    let data = null;
    try {
      data = await res.json();
    } catch (_err) {
      data = { error: "Geen geldige JSON-response ontvangen" };
    }
    return { status: res.status, ok: res.ok, data: data };
  }

  // Wrap synchronous or async PdoomApiEngine calls in HTTP-like { status, ok, data } envelopes.
  async function wrapEngineCall(fn) {
    try {
      const data = await fn();
      return { status: 200, ok: true, data: data };
    } catch (err) {
      const status = err && (err.statusCode || err.status) ? (err.statusCode || err.status) : 400;
      return { status: status, ok: false, data: { error: err && err.message ? err.message : "Onbekende fout" } };
    }
  }

  // Probe GET /api/dashboard over HTTP(S); fall back to in-browser PdoomApiEngine on file:// or offline.
  async function createApiClient() {
    let isLive = false;
    let initialDashboard = null;
    const isHttp = typeof window !== "undefined" &&
      (window.location.protocol === "http:" || window.location.protocol === "https:");

    if (isHttp && typeof fetch === "function") {
      try {
        const probe = await fetchJsonResult("/api/dashboard", { method: "GET" });
        if (probe.ok && probe.data && probe.data.cox) {
          isLive = true;
          initialDashboard = probe.data;
        }
      } catch (_err) {
        isLive = false;
      }
    }

    if (isLive) {
      return {
        transport: "live",
        transportLabel: "Live REST API",
        initialDashboard: initialDashboard,
        getEvents: function (params) {
          const p = params || {};
          const path = buildEventsQuery(p);
          const headers = buildLlmHeaders(p.llmConfig || getLlmConfig());
          return fetchJsonResult(path, { method: "GET", headers: headers });
        },
        getDashboard: function () {
          return fetchJsonResult("/api/dashboard", { method: "GET" });
        },
        getTimeline: function () {
          return fetchJsonResult("/api/timeline", { method: "GET" });
        },
        getConfig: function () {
          return fetchJsonResult("/api/config", { method: "GET" });
        },
        postVote: function (body) {
          return fetchJsonResult("/api/votes", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body)
          });
        },
        classifyArticles: function (payload) {
          const headers = Object.assign({ "Content-Type": "application/json" }, buildLlmHeaders(payload));
          return fetchJsonResult("/api/pipeline/classify", {
            method: "POST",
            headers: headers,
            body: JSON.stringify(payload)
          });
        },
        ingestLiveNews: function (payload) {
          const headers = Object.assign({ "Content-Type": "application/json" }, buildLlmHeaders(payload));
          return fetchJsonResult("/api/pipeline/ingest", {
            method: "POST",
            headers: headers,
            body: JSON.stringify(payload)
          });
        },
        reset: function () {
          return fetchJsonResult("/api/pipeline/reset", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: "{}"
          });
        },
        getSchema: function () {
          return fetchJsonResult("/api/schema", { method: "GET" });
        }
      };
    }

    const engine = PdoomApiEngine.createApiEngine();
    return {
      transport: "standalone",
      transportLabel: "Standalone Engine",
      initialDashboard: engine.getDashboard(),
      getEvents: function (params) {
        const p = params || {};
        return wrapEngineCall(async function () {
          if (p.live === true || p.live === "1" || p.live === "true") {
            const cfg = p.llmConfig || getLlmConfig();
            const ingestRes = await engine.ingestLiveNews({
              q: p.q || "",
              theme: p.theme && p.theme !== "all" ? p.theme : undefined,
              sources: p.sources,
              limit: p.limit,
              browserOnly: true,
              mode: p.mode || cfg.mode,
              provider: p.provider || cfg.provider,
              geminiApiKey: cfg.geminiApiKey,
              openaiApiKey: cfg.openaiApiKey,
              geminiModel: cfg.geminiModel,
              openaiModel: cfg.openaiModel,
              commit: true
            });
            const eventsResp = engine.getEvents({
              q: p.q || "",
              theme: p.theme || "all",
              driver: p.driver || "all",
              period: p.period || "all"
            });
            eventsResp.meta.live_fetch = {
              fetched_articles: ingestRes.live_fetch ? ingestRes.live_fetch.fetched_articles : 0,
              new_or_updated_events: Array.isArray(ingestRes.events) ? ingestRes.events.length : 0,
              source_statuses: ingestRes.live_fetch ? ingestRes.live_fetch.source_statuses : [],
              llm_provider_used: ingestRes.llm_provider_used || null,
              llm_model_used: ingestRes.llm_model_used || null,
              llm_fallback_reason: ingestRes.llm_fallback_reason || null,
              fetched_at: ingestRes.live_fetch ? ingestRes.live_fetch.fetched_at : null
            };
            return eventsResp;
          }
          return engine.getEvents(p);
        });
      },
      getDashboard: function () {
        return wrapEngineCall(function () { return engine.getDashboard(); });
      },
      getTimeline: function () {
        return wrapEngineCall(function () { return engine.getTimeline(); });
      },
      getConfig: function () {
        return wrapEngineCall(function () { return engine.getConfig(); });
      },
      postVote: function (body) {
        return wrapEngineCall(function () { return engine.postVote(body); });
      },
      classifyArticles: function (payload) {
        return wrapEngineCall(function () { return engine.classifyArticles(payload); });
      },
      ingestLiveNews: function (payload) {
        return wrapEngineCall(function () {
          return engine.ingestLiveNews(Object.assign({}, payload, { browserOnly: true }));
        });
      },
      reset: function () {
        return wrapEngineCall(function () { return engine.reset(); });
      },
      getSchema: function () {
        return wrapEngineCall(function () { return engine.getSchema(); });
      }
    };
  }

  function updateTransportBadges() {
    const isLive = apiClient && apiClient.transport === "live";
    const label = apiClient ? apiClient.transportLabel : "Standalone Engine";
    ["apiTransportBadge", "pipelineTransportTag"].forEach(function (id) {
      const el = document.getElementById(id);
      if (!el) return;
      el.textContent = label;
      el.classList.toggle("standalone", !isLive);
    });
    const noteEl = document.getElementById("liveStandaloneNote");
    if (noteEl) noteEl.classList.toggle("hidden", isLive);
  }

  // ---------- Dashboard & Hero Rendering ----------

  function renderDashboard() {
    const cox = PdoomCox.computeCox(currentDrivers);
    const bayes = PdoomCox.computeBayes(cox, publicVotes);
    const isBayes = activeMode === "bayes";
    const zeroVotes = { ja: 0, nee: 0, m_regie: 0, m_zoo: 0, m_mier: 0 };
    const active = isBayes ? bayes : {
      ...cox,
      intervals: PdoomCox.computeBayes(cox, zeroVotes).intervals
    };

    const govPill = document.getElementById("govPill");
    const govDot = document.getElementById("govDot");
    const dotColorMap = { green: "#009b48", orange: "#fbba00", red: "#ff3521" };
    govPill.className = "gov-pill " + active.govLevel.code;
    govDot.style.background = dotColorMap[active.govLevel.code];
    document.getElementById("govLabel").textContent = active.govLevel.label;
    document.getElementById("govDetails").textContent =
      "5j p(doom): " + pct(active.p5Doom) + " · 5j p(zoo): " + pct(active.p5Zoo);

    document.getElementById("clockT50").textContent = active.t50.toFixed(1) + " JAAR";
    document.getElementById("clockYear").textContent = "ca. " + Math.round(PdoomCox.MODEL.baseYear + active.t50);
    document.getElementById("clockWindow").textContent = active.t05.toFixed(1) + "j - " + Math.round(active.t95) + "j";

    const driverMeta = [
      { label: "Governance-rem", val: currentDrivers.gov, color: "#6ee7b7" },
      { label: "Kooi-druk", val: currentDrivers.zoo, color: "#fde68a" },
      { label: "Mierenhoop", val: currentDrivers.mier, color: "#cbd5e1" },
      { label: "Crash-druk", val: currentDrivers.doom, color: "#fca5a5" }
    ];
    document.getElementById("driverStrip").innerHTML = driverMeta.map(function (d) {
      return (
        "<div class=\"driver-mini\">" +
          "<span class=\"driver-mini-label\">" + escapeHtml(d.label) + "</span>" +
          "<span class=\"driver-mini-val mono\" style=\"color:" + d.color + ";\">" + formatSigned(d.val, 1) + "</span>" +
        "</div>"
      );
    }).join("");

    document.getElementById("bar-regie").style.width = (active.probs.regie * 100).toFixed(2) + "%";
    document.getElementById("bar-zoo").style.width = (active.probs.zoo * 100).toFixed(2) + "%";
    document.getElementById("bar-mier").style.width = (active.probs.mier * 100).toFixed(2) + "%";
    document.getElementById("bar-doom").style.width = (active.probs.doom * 100).toFixed(2) + "%";

    // Compute scenario deltas against the baseline z=0 model (35 / 22 / 18 / 25).
    const baseProbs = { regie: 0.35, zoo: 0.22, mier: 0.18, doom: 0.25 };
    const cardsMeta = [
      { key: "regie", color: "var(--color-green)", title: "1. Menselijke Regie", sub: "Geen ASI binnen 10j of gecontroleerde Slowdown onder menselijk toezicht" },
      { key: "zoo", color: "var(--color-amber)", title: "2. p(zoo) - Gouden Kooi", sub: "Verzorgde machteloosheid zonder zeggenschap" },
      { key: "mier", color: "var(--color-slate)", title: "3. De Mierenhoop", sub: "Totale onverschilligheid; mens in de marges" },
      { key: "doom", color: "var(--color-accent-1)", title: "4. p(doom) - Uitsterving", sub: "Onomkeerbare crash (AI-2027 Race Ending)" }
    ];

    document.getElementById("scenarioCards").innerHTML = cardsMeta.map(function (c) {
      const iv = active.intervals[c.key];
      const biText = "90% BI: " + Math.round(iv[0] * 100) + "% - " + Math.round(iv[1] * 100) + "%";
      const deltaPt = (active.probs[c.key] - baseProbs[c.key]) * 100;
      const deltaStr = (deltaPt >= 0 ? "+" : "") + deltaPt.toFixed(1) + " pt";
      return (
        "<div class=\"sc-card\">" +
          "<div class=\"sc-head\">" +
            "<span class=\"sc-badge\"><span class=\"dot\" style=\"background:" + c.color + ";\"></span>" + escapeHtml(c.title) + "</span>" +
            "<span class=\"mono\" style=\"font-size:12px; font-weight:700; color:var(--color-basic-5);\">" + escapeHtml(deltaStr) + "</span>" +
          "</div>" +
          "<div class=\"sc-pct\">" + pct(active.probs[c.key]) + "</div>" +
          "<div class=\"sc-bi mono\">" + escapeHtml(biText) + "</div>" +
          "<div class=\"sc-desc\">" + escapeHtml(c.sub) + "</div>" +
        "</div>"
      );
    }).join("");

    const totalVotes = (publicVotes.ja || 0) + (publicVotes.nee || 0);
    const jaPct = totalVotes > 0 ? (publicVotes.ja / totalVotes) * 100 : 0;
    const neePct = totalVotes > 0 ? (publicVotes.nee / totalVotes) * 100 : 0;

    document.getElementById("voteCountLabel").textContent = totalVotes;
    document.getElementById("votePanelCount").textContent = totalVotes;
    document.getElementById("homePollCount").textContent = totalVotes;
    document.getElementById("qrPollCount").textContent = totalVotes;

    document.getElementById("homeBarJa").style.width = jaPct.toFixed(1) + "%";
    document.getElementById("homeBarNee").style.width = neePct.toFixed(1) + "%";
    document.getElementById("homePctJa").textContent = jaPct.toFixed(1) + "% JA";
    document.getElementById("homePctNee").textContent = neePct.toFixed(1) + "% NEE";
    document.getElementById("homeCountJa").textContent = publicVotes.ja + " stemmen";
    document.getElementById("homeCountNee").textContent = publicVotes.nee + " stemmen";
    document.getElementById("compareVolkJa").textContent = jaPct.toFixed(1) + "% JA";
    document.getElementById("homeModelDoom").textContent = pct(cox.probs.doom) + " p(doom)";

    document.getElementById("qrBarJa").style.width = jaPct.toFixed(1) + "%";
    document.getElementById("qrBarNee").style.width = neePct.toFixed(1) + "%";
    document.getElementById("qrPctJa").textContent = jaPct.toFixed(1) + "% JA (" + publicVotes.ja + ")";
    document.getElementById("qrPctNee").textContent = neePct.toFixed(1) + "% NEE (" + publicVotes.nee + ")";
  }

  // ---------- 9 Themes & Events API Integration ----------

  function populateThemeFilter() {
    ["themeFilter", "liveIngestTheme"].forEach(function (selectId) {
      const select = document.getElementById(selectId);
      if (!select) return;
      while (select.options.length > 1) select.remove(1);
      PdoomSchema.THEMES.forEach(function (t) {
        const opt = document.createElement("option");
        opt.value = t.id;
        opt.textContent = t.name;
        select.appendChild(opt);
      });
    });
  }

  function renderScoreTags(scores) {
    const s = scores || {};
    return [
      s.doom ? "<span class=\"tag doom\">Doom " + formatSigned(s.doom) + "</span>" : "",
      s.zoo ? "<span class=\"tag zoo\">Zoo " + formatSigned(s.zoo) + "</span>" : "",
      s.mier ? "<span class=\"tag mier\">Mier " + formatSigned(s.mier) + "</span>" : "",
      s.gov ? "<span class=\"tag gov\">Gov " + formatSigned(s.gov) + "</span>" : ""
    ].filter(Boolean).join("");
  }

  function renderEventDrawer(ev) {
    const runs = Array.isArray(ev.runs) ? ev.runs : [];
    const runCards = runs.map(function (r, idx) {
      const sc = r && r.scores ? r.scores : {};
      return (
        "<div class=\"run-card\">" +
          "<div class=\"mono\" style=\"font-weight:700; color:var(--color-accent-1);\">Run #" + (idx + 1) + " · " + escapeHtml(r.theme || ev.theme) + "</div>" +
          "<div style=\"font-weight:700; margin-top:4px;\">" + escapeHtml(r.event_title || "") + "</div>" +
          "<div class=\"tag-row\" style=\"margin:6px 0;\">" +
            (renderScoreTags(sc) || "<span class=\"tag muted\">Neutraal (0)</span>") +
          "</div>" +
          "<div style=\"color:var(--color-basic-5); font-size:12px;\">" + escapeHtml(r.rationale || "") + "</div>" +
        "</div>"
      );
    }).join("");

    const sc = ev.scores || {};
    const confLabel = ev.confidence ? ev.confidence.label : "n/a";
    const srcWeight = ev.source && typeof ev.source.weight === "number" ? ev.source.weight.toFixed(2) : "0.50";
    const rawJson = escapeHtml(JSON.stringify(ev, null, 2));

    return (
      "<div class=\"event-drawer\">" +
        "<div style=\"display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;\">" +
          "<strong style=\"font-size:13px;\">3-Run LLM-classificatie &amp; deterministische mediaan</strong>" +
          "<span class=\"mono\" style=\"font-size:12px; color:var(--color-basic-5);\">" +
            "Mediaan: gov=" + formatSigned(sc.gov) + " · zoo=" + formatSigned(sc.zoo) +
            " · mier=" + formatSigned(sc.mier) + " · doom=" + formatSigned(sc.doom) +
            " · Overeenstemming: " + escapeHtml(confLabel) +
            " · Brongewicht: " + escapeHtml(srcWeight) +
          "</span>" +
        "</div>" +
        "<div class=\"run-grid\">" + runCards + "</div>" +
        "<details style=\"margin-top:10px;\">" +
          "<summary class=\"mono\" style=\"font-size:12px; cursor:pointer; color:var(--color-basic-4); font-weight:600;\">Ruwe Event JSON (Section 2 formaat)</summary>" +
          "<pre class=\"json-viewer\">" + rawJson + "</pre>" +
        "</details>" +
      "</div>"
    );
  }

  function renderThemesFromEvents(events) {
    const query = document.getElementById("searchInput").value.trim();
    const themeVal = document.getElementById("themeFilter").value;
    const container = document.getElementById("themeList");
    const list = Array.isArray(events) ? events : [];

    container.innerHTML = PdoomSchema.THEMES.map(function (theme) {
      if (themeVal !== "all" && theme.id !== themeVal) return "";
      const items = list.filter(function (e) { return e.theme === theme.id; });
      const isOpen = openThemes.has(theme.id) || (query.length > 0 && items.length > 0);

      const agg = items.reduce(function (acc, e) {
        const sc = e.scores || {};
        acc.gov += sc.gov || 0;
        acc.zoo += sc.zoo || 0;
        acc.mier += sc.mier || 0;
        acc.doom += sc.doom || 0;
        return acc;
      }, { gov: 0, zoo: 0, mier: 0, doom: 0 });

      const tagsHtml = renderScoreTags(agg) || "<span class=\"tag muted\">Neutraal</span>";

      const itemsHtml = items.length === 0
        ? "<div style=\"font-size:13.5px; color:var(--color-intro-label);\">Geen gebeurtenissen in deze selectie voor " + escapeHtml(theme.name) + ".</div>"
        : items.map(function (ev) {
            const evId = ev.id || ev.title;
            const drawerOpen = openDrawers.has(evId);
            const articles = Array.isArray(ev.articles) ? ev.articles : [];
            const linksHtml = articles.length > 0
              ? "<div class=\"event-links\">" + articles.map(function (art, idx) {
                  const href = safeUrl(art.url);
                  const pub = art.publisher || ("Bron " + (idx + 1));
                  const cat = art.source_category ? " (" + art.source_category + ")" : "";
                  return (
                    "<a class=\"event-link-pill\" href=\"" + escapeHtml(href) + "\" target=\"_blank\" rel=\"noopener noreferrer\" title=\"" + escapeHtml(art.title || pub) + "\">" +
                      escapeHtml(pub + cat) + " &#8599;" +
                    "</a>"
                  );
                }).join("") + "</div>"
              : "";

            const srcLabel = ev.source && ev.source.label ? ev.source.label : "";
            const confLabel = ev.confidence && ev.confidence.label ? ev.confidence.label : "";
            const scoreTags = renderScoreTags(ev.scores) || "<span class=\"tag muted\">Neutraal</span>";
            const liveBadge = ev.is_live === true ? "<span class=\"live-pill\">LIVE</span>" : "";

            return (
              "<div class=\"event-item\">" +
                "<div>" +
                  "<div class=\"event-title\">" + liveBadge + escapeHtml(ev.title) + "</div>" +
                  "<div class=\"event-meta mono\">" + escapeHtml(ev.date_label || "") + " · " + escapeHtml(srcLabel) + " · Zekerheid: " + escapeHtml(confLabel) + "</div>" +
                  "<div class=\"event-rationale\">" + escapeHtml(ev.rationale || "") + "</div>" +
                  linksHtml +
                  "<button type=\"button\" class=\"event-drawer-btn\" data-toggle-drawer=\"" + escapeHtml(evId) + "\">" +
                    (drawerOpen ? "Verberg 3 LLM-runs &amp; JSON" : "Inspecteer 3 LLM-runs &amp; JSON") +
                  "</button>" +
                "</div>" +
                "<div class=\"tag-row\">" + scoreTags + "</div>" +
                (drawerOpen ? renderEventDrawer(ev) : "") +
              "</div>"
            );
          }).join("");

      const bodyHtml = isOpen ? "<div class=\"theme-body\">" + itemsHtml + "</div>" : "";

      return (
        "<div class=\"theme-card\">" +
          "<button class=\"theme-trigger\" data-toggle-theme=\"" + escapeHtml(theme.id) + "\">" +
            "<div>" +
              "<span class=\"theme-title\">" + escapeHtml(theme.name) + "</span>" +
              "<span class=\"theme-count mono\">" + items.length + " gebeurtenis" + (items.length === 1 ? "" : "sen") + "</span>" +
            "</div>" +
            "<div class=\"tag-row\">" +
              tagsHtml +
              "<span class=\"mono\" style=\"font-size:12px; color:var(--color-basic-5); margin-left:4px;\">" + (isOpen ? "&#9650;" : "&#9660;") + "</span>" +
            "</div>" +
          "</button>" +
          bodyHtml +
        "</div>"
      );
    }).join("");

    container.querySelectorAll("[data-toggle-theme]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const id = btn.getAttribute("data-toggle-theme");
        if (openThemes.has(id)) openThemes.delete(id);
        else openThemes.add(id);
        renderThemesFromEvents(latestEvents);
      });
    });

    container.querySelectorAll("[data-toggle-drawer]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const id = btn.getAttribute("data-toggle-drawer");
        if (openDrawers.has(id)) openDrawers.delete(id);
        else openDrawers.add(id);
        renderThemesFromEvents(latestEvents);
      });
    });
  }

  function updateApiStatusBar(events, responseObj, queryStr) {
    document.getElementById("apiQueryText").textContent = queryStr;
    const count = Array.isArray(events) ? events.length : 0;
    document.getElementById("apiEventCount").textContent =
      count + " " + (count === 1 ? "gebeurtenis" : "gebeurtenissen");
    document.getElementById("apiJsonPreview").textContent = JSON.stringify(responseObj, null, 2);
  }

  function formatProviderLabel(providerUsed) {
    if (providerUsed === "gemini") return "Gemini";
    if (providerUsed === "openai") return "OpenAI";
    return "Simulator";
  }

  function renderLiveFetchBanner(liveMeta) {
    const banner = document.getElementById("liveFetchBanner");
    if (!banner) return;
    if (!liveMeta) {
      banner.classList.add("hidden");
      banner.innerHTML = "";
      return;
    }

    const statuses = Array.isArray(liveMeta.source_statuses) ? liveMeta.source_statuses : [];
    const statusParts = statuses.map(function (st) {
      const label = st.label || st.source || "Bron";
      const cls = st.ok ? "ok" : "err";
      const text = st.ok ? (label + ": " + (st.count || 0)) : (label + ": fout");
      return "<span class=\"source-status-pill " + cls + "\" title=\"" + escapeHtml(st.error || "") + "\">" + escapeHtml(text) + "</span>";
    }).join(" ");

    const providerLabel = formatProviderLabel(liveMeta.llm_provider_used);
    const fallbackNote = liveMeta.llm_fallback_reason
      ? " <span style=\"color:var(--color-basic-5);\">(" + escapeHtml(liveMeta.llm_fallback_reason) + ")</span>"
      : "";

    banner.innerHTML =
      "<div style=\"display:flex; align-items:center; gap:8px; flex-wrap:wrap;\">" +
        "<span class=\"live-pill\">LIVE INGEST</span>" +
        "<span class=\"mono\">" + (liveMeta.fetched_articles || 0) + " artikelen -> " + (liveMeta.new_or_updated_events || 0) + " geclusterde dossiers</span>" +
        "<span class=\"tag gov\">LLM: " + escapeHtml(providerLabel) + "</span>" +
        fallbackNote +
        statusParts +
      "</div>" +
      "<button type=\"button\" id=\"closeLiveBannerBtn\" class=\"chip-btn\">Sluit</button>";

    banner.classList.remove("hidden");
    const closeBtn = document.getElementById("closeLiveBannerBtn");
    if (closeBtn) {
      closeBtn.addEventListener("click", function () {
        banner.classList.add("hidden");
      });
    }
  }

  // Fetch filtered events from /api/events, hydrate currentDrivers, and refresh dashboard + themes.
  async function renderThemes(extraParams) {
    const extra = extraParams || {};
    const llmCfg = getLlmConfig();
    const params = {
      q: document.getElementById("searchInput").value.trim(),
      theme: document.getElementById("themeFilter").value,
      driver: document.getElementById("driverFilter").value,
      period: document.getElementById("periodFilter").value,
      live: Boolean(extra.live),
      mode: extra.live ? llmCfg.mode : undefined,
      provider: extra.live ? llmCfg.provider : undefined,
      llmConfig: llmCfg
    };
    const path = buildEventsQuery(params);
    latestQueryString = "GET " + path;

    const res = await apiClient.getEvents(params);
    if (res.ok && res.data) {
      latestEventsResponse = res.data;
      latestEvents = Array.isArray(res.data.events) ? res.data.events : [];
      if (res.data.meta && res.data.meta.current_drivers) {
        currentDrivers = { ...res.data.meta.current_drivers };
      }
      if (res.data.meta && res.data.meta.last_updated) {
        document.getElementById("lastUpdatedLabel").textContent = formatDutchDateShort(res.data.meta.last_updated);
      }
      if (extra.live && res.data.meta && res.data.meta.live_fetch) {
        renderLiveFetchBanner(res.data.meta.live_fetch);
        latestEvents.forEach(function (ev) {
          if (ev.is_live && ev.theme) openThemes.add(ev.theme);
        });
      }
      updateApiStatusBar(latestEvents, latestEventsResponse, latestQueryString);
      renderDashboard();
      renderThemesFromEvents(latestEvents);
    }
  }

  function scheduleRenderThemes() {
    clearTimeout(eventsDebounceTimer);
    eventsDebounceTimer = setTimeout(function () {
      renderThemes();
    }, 150);
  }

  // ---------- Verloop Timeline SVG ----------

  async function refreshAndRenderTimeline() {
    const res = await apiClient.getTimeline();
    if (res.ok && res.data) {
      if (Array.isArray(res.data.series)) timelineSeries = res.data.series;
      if (Array.isArray(res.data.milestones)) timelineMilestones = res.data.milestones;
    }
    renderTimeline();
  }

  function renderTimeline() {
    const data = chartRange === "1y" ? timelineSeries.slice(7) : timelineSeries;
    if (!data || data.length === 0) return;

    const svg = document.getElementById("timelineSvg");
    const W = 900, H = 320, padL = 46, padR = 120, padT = 22, padB = 36;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const xPos = function (idx) {
      return padL + (idx / Math.max(1, data.length - 1)) * plotW;
    };

    const yMax = chartMode === "probs" ? 60 : 14;
    const yMin = chartMode === "probs" ? 0 : 4;
    const yTicks = chartMode === "probs" ? [0, 15, 30, 45, 60] : [4, 6, 8, 10, 12, 14];
    const yPos = function (val) {
      return padT + plotH - ((val - yMin) / (yMax - yMin)) * plotH;
    };

    const gridSvg = yTicks.map(function (t) {
      const y = yPos(t);
      const label = chartMode === "probs" ? t + "%" : t + "j";
      return (
        "<line x1=\"" + padL + "\" y1=\"" + y + "\" x2=\"" + (W - padR) + "\" y2=\"" + y + "\" stroke=\"#e9ebee\" stroke-width=\"1\" />" +
        "<text x=\"" + (padL - 8) + "\" y=\"" + (y + 4) + "\" text-anchor=\"end\" fill=\"#929292\" font-size=\"11\" font-family=\"IBM Plex Mono, monospace\">" + escapeHtml(label) + "</text>"
      );
    }).join("");

    const xLabels = data.map(function (d, i) {
      if (i % 2 !== 0 && i !== data.length - 1) return "";
      return "<text x=\"" + xPos(i) + "\" y=\"" + (H - 10) + "\" text-anchor=\"middle\" fill=\"#929292\" font-size=\"11\" font-family=\"IBM Plex Mono, monospace\">" + escapeHtml(d.date) + "</text>";
    }).join("");

    let linesSvg = "";
    if (chartMode === "probs") {
      const series = [
        { key: "regie", color: "#009b48", name: "Regie" },
        { key: "zoo", color: "#b88600", name: "p(zoo)" },
        { key: "doom", color: "#ff3521", name: "p(doom)" },
        { key: "mier", color: "#4e5460", name: "Mierenhoop" }
      ];
      linesSvg = series.map(function (s) {
        const pts = data.map(function (d, i) {
          return xPos(i).toFixed(1) + "," + yPos(d[s.key]).toFixed(1);
        }).join(" ");
        const last = data[data.length - 1];
        const lx = xPos(data.length - 1);
        const ly = yPos(last[s.key]);
        return (
          "<polyline fill=\"none\" stroke=\"" + s.color + "\" stroke-width=\"3\" stroke-linecap=\"round\" stroke-linejoin=\"round\" points=\"" + pts + "\" />" +
          "<circle cx=\"" + lx + "\" cy=\"" + ly + "\" r=\"4.5\" fill=\"" + s.color + "\" />" +
          "<text x=\"" + (lx + 10) + "\" y=\"" + (ly + 4) + "\" text-anchor=\"start\" fill=\"" + s.color + "\" font-size=\"12\" font-weight=\"700\" font-family=\"IBM Plex Mono, monospace\">" + escapeHtml(s.name + " " + last[s.key] + "%") + "</text>"
        );
      }).join("");
    } else {
      const pts = data.map(function (d, i) {
        return xPos(i).toFixed(1) + "," + yPos(d.t50).toFixed(1);
      }).join(" ");
      const last = data[data.length - 1];
      const lx = xPos(data.length - 1);
      const ly = yPos(last.t50);
      linesSvg =
        "<polyline fill=\"none\" stroke=\"#ff3521\" stroke-width=\"3\" stroke-linecap=\"round\" points=\"" + pts + "\" />" +
        data.map(function (d, i) {
          return "<circle cx=\"" + xPos(i) + "\" cy=\"" + yPos(d.t50) + "\" r=\"3.5\" fill=\"#ff3521\" />";
        }).join("") +
        "<text x=\"" + (lx + 10) + "\" y=\"" + (ly + 4) + "\" text-anchor=\"start\" fill=\"#ff3521\" font-size=\"12.5\" font-weight=\"700\" font-family=\"IBM Plex Mono, monospace\">T50 " + escapeHtml(last.t50) + "j</text>";
    }

    const visibleMs = timelineMilestones.filter(function (m) {
      return data.some(function (d) { return d.date === m.date; });
    });
    const msSvg = visibleMs.map(function (m) {
      const idx = data.findIndex(function (d) { return d.date === m.date; });
      const x = xPos(idx);
      const isSel = m.id === selectedMilestoneId;
      return (
        "<line x1=\"" + x + "\" y1=\"" + padT + "\" x2=\"" + x + "\" y2=\"" + (padT + plotH) + "\" stroke=\"" + (isSel ? "#ff3521" : "#d0d3d8") + "\" stroke-width=\"" + (isSel ? 2 : 1) + "\" stroke-dasharray=\"4,4\" />" +
        "<circle cx=\"" + x + "\" cy=\"" + padT + "\" r=\"5\" fill=\"" + (isSel ? "#ff3521" : "#929292") + "\" />"
      );
    }).join("");

    svg.innerHTML = gridSvg + xLabels + msSvg + linesSvg;

    document.getElementById("milestoneChips").innerHTML = timelineMilestones.map(function (m) {
      return "<button class=\"chip-btn " + (m.id === selectedMilestoneId ? "active" : "") + "\" data-ms=\"" + escapeHtml(m.id) + "\">" + escapeHtml(m.label) + "</button>";
    }).join("");

    document.querySelectorAll("[data-ms]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        selectedMilestoneId = btn.getAttribute("data-ms");
        renderTimeline();
      });
    });

    const activeMs = timelineMilestones.find(function (m) {
      return m.id === selectedMilestoneId;
    }) || timelineMilestones[0];
    if (activeMs) {
      document.getElementById("milestoneDetail").innerHTML =
        "<strong style=\"color:var(--color-basic-2); font-size:16px;\">" + escapeHtml(activeMs.label) + "</strong>" +
        "<div class=\"mono\" style=\"font-size:12.5px; color:var(--color-accent-1); font-weight:700; margin:4px 0 6px;\">" +
          "Regie " + escapeHtml(activeMs.regie) + "% · p(zoo) " + escapeHtml(activeMs.zoo) + "% · Mierenhoop " + escapeHtml(activeMs.mier) + "% · p(doom) " + escapeHtml(activeMs.doom) + "% · T50: " + escapeHtml(activeMs.t50) + "j" +
        "</div>" +
        "<div>" + escapeHtml(activeMs.text) + "</div>";
    }
  }

  // ---------- Simulator ----------

  function renderSimulator() {
    const z = {
      gov: parseFloat(document.getElementById("simGov").value),
      zoo: parseFloat(document.getElementById("simZoo").value),
      mier: parseFloat(document.getElementById("simMier").value),
      doom: parseFloat(document.getElementById("simDoom").value)
    };

    document.getElementById("simValGov").textContent = formatSigned(z.gov, 1);
    document.getElementById("simValZoo").textContent = formatSigned(z.zoo, 1);
    document.getElementById("simValMier").textContent = formatSigned(z.mier, 1);
    document.getElementById("simValDoom").textContent = formatSigned(z.doom, 1);

    const res = PdoomCox.computeCox(z);
    document.getElementById("simRegie").textContent = pct(res.probs.regie);
    document.getElementById("simZooPct").textContent = pct(res.probs.zoo);
    document.getElementById("simMierPct").textContent = pct(res.probs.mier);
    document.getElementById("simDoomPct").textContent = pct(res.probs.doom);
    const sum = res.probs.regie + res.probs.zoo + res.probs.mier + res.probs.doom;
    document.getElementById("simSum").textContent = (sum * 100).toFixed(1) + "%";
    document.getElementById("simT50").textContent = res.t50.toFixed(1) + " jaar";
    document.getElementById("simP5Doom").textContent = pct(res.p5Doom);
    document.getElementById("simP5Zoo").textContent = pct(res.p5Zoo);

    const pill = document.getElementById("simGovPill");
    const textColors = { green: "#006b31", orange: "#7c5800", red: "#920000" };
    const dotColors = { green: "#009b48", orange: "#fbba00", red: "#ff3521" };
    pill.className = "gov-pill " + res.govLevel.code;
    pill.style.color = textColors[res.govLevel.code];
    pill.innerHTML = "<span class=\"dot\" style=\"background:" + dotColors[res.govLevel.code] + ";\"></span><span>" + escapeHtml(res.govLevel.label) + "</span>";
  }

  function applySimPreset(p) {
    const presets = {
      baseline: { gov: 0, zoo: 0, mier: 0, doom: 0 },
      actueel: { ...currentDrivers },
      crisis: { gov: 0, zoo: 0, mier: 0, doom: 3 },
      audit: { gov: 3, zoo: -2, mier: -2, doom: -2 }
    };
    const vals = presets[p];
    if (!vals) return;
    document.getElementById("simGov").value = vals.gov;
    document.getElementById("simZoo").value = vals.zoo;
    document.getElementById("simMier").value = vals.mier;
    document.getElementById("simDoom").value = vals.doom;
    renderSimulator();
  }

  // ---------- Voting via POST /api/votes ----------

  async function castYesNo(choice) {
    const beforeCox = PdoomCox.computeCox(currentDrivers);
    const beforeBayes = PdoomCox.computeBayes(beforeCox, publicVotes);

    const res = await apiClient.postVote({ choice: choice });
    if (!res.ok || !res.data) return;

    userVotedYn = choice;
    if (choice === "ja") userNuance = null;
    publicVotes = { ...res.data.public_votes };
    const afterBayes = res.data.bayes;

    document.querySelectorAll("[data-yn]").forEach(function (b) {
      b.classList.toggle("selected", b.getAttribute("data-yn") === choice);
    });
    document.getElementById("homeNuanceBox").classList.toggle("hidden", choice !== "nee");
    document.getElementById("qrNuanceBox").classList.toggle("hidden", choice !== "nee");
    document.querySelectorAll("[data-nuance]").forEach(function (b) {
      b.classList.toggle("active", b.getAttribute("data-nuance") === userNuance);
    });

    const diffDoom = ((afterBayes.probs.doom - beforeBayes.probs.doom) * 100).toFixed(2);
    const diffT50 = (afterBayes.t50 - beforeBayes.t50).toFixed(2);
    const msg =
      "Jouw stem (" + choice.toUpperCase() + ") telt mee! Gecombineerde p(doom): " + pct(afterBayes.probs.doom) +
      " (" + (Number(diffDoom) >= 0 ? "+" : "") + diffDoom + " pt) · Publieke T50-klok: " + afterBayes.t50.toFixed(1) + " jaar " +
      "(" + (Number(diffT50) >= 0 ? "+" : "") + diffT50 + " j).";

    const homeFb = document.getElementById("homeVoteFeedback");
    homeFb.classList.remove("hidden");
    homeFb.textContent = msg;

    document.getElementById("voteConfirmation").classList.remove("hidden");
    document.getElementById("voteImpactMsg").textContent = msg;
    renderDashboard();
  }

  async function castNuance(scenario) {
    if (userVotedYn !== "nee") return;
    const res = await apiClient.postVote({ choice: "nee", nuance: scenario });
    if (!res.ok || !res.data) return;

    userNuance = scenario;
    publicVotes = { ...res.data.public_votes };
    document.querySelectorAll("[data-nuance]").forEach(function (b) {
      b.classList.toggle("active", b.getAttribute("data-nuance") === scenario);
    });

    const afterBayes = res.data.bayes;
    const msg =
      "Nuance opgeslagen (" + scenario + "). Gecombineerde Regie: " + pct(afterBayes.probs.regie) +
      " · p(zoo): " + pct(afterBayes.probs.zoo) + " · Mierenhoop: " + pct(afterBayes.probs.mier) + ".";
    const homeFb = document.getElementById("homeVoteFeedback");
    homeFb.classList.remove("hidden");
    homeFb.textContent = msg;
    document.getElementById("voteImpactMsg").textContent = msg;
    renderDashboard();
  }

  // ---------- Pipeline Lab, Live Ingest & API Explorer ----------

  async function loadServerConfig() {
    const res = await apiClient.getConfig();
    if (!res.ok || !res.data) return;
    serverConfig = res.data;

    const statusWrap = document.getElementById("serverKeyStatus");
    if (statusWrap) {
      const gOk = Boolean(serverConfig.has_server_gemini_key);
      const oOk = Boolean(serverConfig.has_server_openai_key);
      statusWrap.innerHTML =
        "<span class=\"source-status-pill " + (gOk ? "ok" : "") + "\">Server Gemini .env: " + (gOk ? "actief" : "niet ingesteld") + "</span>" +
        "<span class=\"source-status-pill " + (oOk ? "ok" : "") + "\">Server OpenAI .env: " + (oOk ? "actief" : "niet ingesteld") + "</span>";
    }

    if (serverConfig.default_models) {
      const gInput = document.getElementById("geminiModelName");
      const oInput = document.getElementById("openaiModelName");
      if (gInput && !gInput.value && serverConfig.default_models.gemini) {
        gInput.value = serverConfig.default_models.gemini;
      }
      if (oInput && !oInput.value && serverConfig.default_models.openai) {
        oInput.value = serverConfig.default_models.openai;
      }
    }
  }

  function renderLiveSourceStatuses(statuses) {
    const wrap = document.getElementById("liveSourceStatuses");
    if (!wrap) return;
    const list = Array.isArray(statuses) ? statuses : [];
    if (list.length === 0) {
      wrap.innerHTML = "";
      return;
    }

    wrap.innerHTML = list.map(function (st) {
      const label = st.label || st.source || "Bron";
      if (st.skipped) {
        return "<span class=\"source-status-pill\" title=\"" + escapeHtml(st.error || "Browser CORS") + "\">" + escapeHtml(label) + ": overgeslagen (CORS)</span>";
      }
      const cls = st.ok ? "ok" : "err";
      const detail = st.ok ? (st.count || 0) + " artikelen" : ("fout: " + (st.error || "onbekend"));
      return "<span class=\"source-status-pill " + cls + "\">" + escapeHtml(label + " -> " + detail) + "</span>";
    }).join("");
  }

  function renderPresetButtons() {
    const wrap = document.getElementById("presetBatchButtons");
    wrap.innerHTML = PdoomSeedData.PRESET_ARTICLE_BATCHES.map(function (b) {
      return (
        "<button type=\"button\" class=\"chip-btn\" data-preset-batch=\"" + escapeHtml(b.id) + "\" title=\"" + escapeHtml(b.description) + "\">" +
          escapeHtml(b.name) + " (" + b.articles.length + ")" +
        "</button>"
      );
    }).join("");

    wrap.querySelectorAll("[data-preset-batch]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const batchId = btn.getAttribute("data-preset-batch");
        const found = PdoomSeedData.PRESET_ARTICLE_BATCHES.find(function (b) { return b.id === batchId; });
        if (!found) return;
        queuedArticles = JSON.parse(JSON.stringify(found.articles));
        renderArticleQueue();
      });
    });
  }

  function renderArticleQueue() {
    document.getElementById("queueCountLabel").textContent = queuedArticles.length;
    const list = document.getElementById("articleQueueList");
    if (queuedArticles.length === 0) {
      list.innerHTML = "<div style=\"font-size:13px; color:var(--color-intro-label);\">Wachtrij is leeg. Kies een testbatch of voeg een artikel toe.</div>";
      return;
    }

    list.innerHTML = queuedArticles.map(function (art, idx) {
      const cat = PdoomSchema.normalizeSourceCategory(art.source_category);
      const w = PdoomSchema.SOURCE_WEIGHTS[cat];
      return (
        "<div class=\"queue-item\">" +
          "<div>" +
            "<div style=\"font-weight:700;\">" + escapeHtml(art.title) + "</div>" +
            "<div class=\"mono\" style=\"font-size:11.5px; color:var(--color-basic-5); margin-top:2px;\">" +
              escapeHtml(art.publisher || "Onbekend") + " · " + escapeHtml(cat) + " (w=" + w.toFixed(1) + ") · " + escapeHtml(art.published_at || "") +
            "</div>" +
            "<div style=\"font-size:12px; color:var(--color-intro-label); margin-top:2px; word-break:break-all;\">" + escapeHtml(art.url || "") + "</div>" +
          "</div>" +
          "<button type=\"button\" class=\"chip-btn\" data-remove-queue=\"" + idx + "\">Verwijder</button>" +
        "</div>"
      );
    }).join("");

    list.querySelectorAll("[data-remove-queue]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const idx = Number(btn.getAttribute("data-remove-queue"));
        queuedArticles.splice(idx, 1);
        renderArticleQueue();
      });
    });
  }

  function renderPipelineResults(data, beforeDrivers, afterDrivers) {
    const panel = document.getElementById("pipelineResultsPanel");
    const content = document.getElementById("pipelineResultsContent");
    panel.classList.remove("hidden");

    const clusters = Array.isArray(data.clusters) ? data.clusters : [];
    const events = Array.isArray(data.events) ? data.events : [];

    const driverShiftHtml = ["gov", "zoo", "mier", "doom"].map(function (d) {
      const b = Number(beforeDrivers[d]) || 0;
      const a = Number(afterDrivers[d]) || 0;
      const diff = a - b;
      return (
        "<span class=\"tag " + d + "\">" +
          d.toUpperCase() + ": " + formatSigned(b, 2) + " -> " + formatSigned(a, 2) +
          " (" + formatSigned(diff, 2) + ")" +
        "</span>"
      );
    }).join(" ");

    const clustersHtml = clusters.map(function (cl) {
      const arts = Array.isArray(cl.articles) ? cl.articles : [];
      const matchNote = cl.matchedEventId ? "Gekoppeld aan bestaand dossier: " + cl.matchedEventId : "Nieuw dossier";
      return (
        "<div class=\"cluster-card\">" +
          "<div class=\"mono\" style=\"font-size:12px; font-weight:700;\">" +
            escapeHtml(cl.clusterId) + " · Thema: " + escapeHtml(cl.theme) + " · " + escapeHtml(matchNote) +
          "</div>" +
          "<ul style=\"margin:6px 0 0; padding-left:18px; font-size:13px; color:var(--color-basic-5);\">" +
            arts.map(function (a) {
              return "<li>" + escapeHtml(a.title) + " <span class=\"mono\">(" + escapeHtml(a.publisher || "") + ", " + escapeHtml(a.source_category || "") + ")</span></li>";
            }).join("") +
          "</ul>" +
        "</div>"
      );
    }).join("");

    const eventsHtml = events.map(function (ev) {
      const runs = Array.isArray(ev.runs) ? ev.runs : [];
      const runsHtml = runs.map(function (r, idx) {
        return (
          "<div class=\"run-card\">" +
            "<div class=\"mono\" style=\"font-weight:700; color:var(--color-accent-1);\">LLM Run #" + (idx + 1) + "</div>" +
            "<pre class=\"json-viewer\" style=\"max-height:200px;\">" + escapeHtml(JSON.stringify(r, null, 2)) + "</pre>" +
          "</div>"
        );
      }).join("");

      const sc = ev.scores || {};
      const src = ev.source || {};
      const conf = ev.confidence || {};

      return (
        "<div class=\"cluster-card\" style=\"background:var(--color-basic-1);\">" +
          "<div style=\"font-weight:700; font-size:15px;\">" +
            (ev.is_live ? "<span class=\"live-pill\">LIVE</span>" : "") +
            escapeHtml(ev.title) +
          "</div>" +
          "<div class=\"mono\" style=\"font-size:12px; color:var(--color-basic-5); margin:4px 0 8px;\">" +
            "Thema: " + escapeHtml(ev.theme) + " · " +
            "Confidence: " + escapeHtml(conf.label || "") + " · " +
            "Brongewicht: " + escapeHtml(src.category_label || "") + " (w=" + (typeof src.weight === "number" ? src.weight.toFixed(2) : "0.50") + ", n=" + (src.article_count || 1) + ")" +
          "</div>" +
          "<div class=\"tag-row\">" +
            (renderScoreTags(sc) || "<span class=\"tag muted\">Mediaan neutraal</span>") +
          "</div>" +
          "<div class=\"run-grid\">" + runsHtml + "</div>" +
        "</div>"
      );
    }).join("");

    const liveInfoHtml = data.live_fetch
      ? "<li><strong>Live Fetch:</strong> " + (data.live_fetch.fetched_articles || 0) + " artikelen opgehaald (query: <span class=\"mono\">" + escapeHtml(data.live_fetch.query_used || "") + "</span>).</li>"
      : "";
    const providerLabel = formatProviderLabel(data.llm_provider_used);
    const modelLabel = data.llm_model_used ? " (" + escapeHtml(data.llm_model_used) + ")" : "";
    const fallbackHtml = data.llm_fallback_reason ? " - " + escapeHtml(data.llm_fallback_reason) : "";

    content.innerHTML =
      "<ul style=\"font-size:13.5px; color:var(--color-basic-4); padding-left:18px; margin:8px 0 12px;\">" +
        liveInfoHtml +
        "<li><strong>LLM-provider:</strong> " + escapeHtml(providerLabel) + modelLabel + fallbackHtml + "</li>" +
        "<li><strong>URL-deduplicatie:</strong> " + (data.deduplicated_count || 0) + " unieke artikelen behouden, " + (data.duplicate_urls_removed || 0) + " duplicaten verwijderd.</li>" +
        "<li><strong>72u Event-clustering:</strong> " + clusters.length + " cluster(s) gevormd en geclassificeerd via 3 onafhankelijke LLM-runs.</li>" +
        "<li><strong>Verschuiving current_drivers:</strong> <span class=\"tag-row\" style=\"margin-top:4px;\">" + driverShiftHtml + "</span></li>" +
      "</ul>" +
      (clustersHtml ? "<div class=\"form-label\">Gevormde 72u clusters</div>" + clustersHtml : "") +
      (eventsHtml ? "<div class=\"form-label\" style=\"margin-top:14px;\">3-Run JSON-uitkomsten &amp; deterministische mediaan</div>" + eventsHtml : "");
  }

  async function runPipelineAction() {
    const errBox = document.getElementById("pipelineErrorBox");
    errBox.classList.add("hidden");
    errBox.textContent = "";

    if (queuedArticles.length === 0) {
      errBox.textContent = "Voeg eerst minstens 1 artikel toe of laad een preset batch.";
      errBox.classList.remove("hidden");
      return;
    }

    const commit = document.getElementById("commitToLiveCheck").checked;
    const llmCfg = getLlmConfig();
    const beforeDrivers = { ...currentDrivers };

    const payload = {
      articles: queuedArticles,
      mode: llmCfg.mode,
      provider: llmCfg.provider,
      geminiApiKey: llmCfg.geminiApiKey,
      openaiApiKey: llmCfg.openaiApiKey,
      geminiModel: llmCfg.geminiModel,
      openaiModel: llmCfg.openaiModel,
      commit: commit
    };

    const btn = document.getElementById("runPipelineBtn");
    btn.disabled = true;
    const prevText = btn.textContent;
    btn.textContent = "Bezig met 72u clustering & 3 runs...";

    try {
      const res = await apiClient.classifyArticles(payload);
      if (!res.ok || !res.data) {
        errBox.textContent = res.data && res.data.error ? res.data.error : "Pipeline-aanroep mislukt.";
        errBox.classList.remove("hidden");
        return;
      }

      const afterDrivers = res.data.meta && res.data.meta.current_drivers
        ? res.data.meta.current_drivers
        : beforeDrivers;

      if (commit && res.data.meta && res.data.meta.current_drivers) {
        currentDrivers = { ...res.data.meta.current_drivers };
        await renderThemes();
      }
      renderPipelineResults(res.data, beforeDrivers, afterDrivers);
    } finally {
      btn.disabled = false;
      btn.textContent = prevText;
    }
  }

  async function runLiveIngestAction() {
    const errBox = document.getElementById("pipelineErrorBox");
    errBox.classList.add("hidden");
    errBox.textContent = "";

    const selectedSources = [];
    document.querySelectorAll("[data-live-source]:checked").forEach(function (cb) {
      selectedSources.push(cb.getAttribute("data-live-source"));
    });

    if (selectedSources.length === 0) {
      errBox.textContent = "Selecteer minstens 1 live nieuwsbron.";
      errBox.classList.remove("hidden");
      return;
    }

    const query = document.getElementById("liveIngestQuery").value.trim();
    const themeVal = document.getElementById("liveIngestTheme").value;
    const limitVal = Math.max(1, Math.min(20, parseInt(document.getElementById("liveIngestLimit").value, 10) || 5));
    const commit = document.getElementById("commitToLiveCheck").checked;
    const llmCfg = getLlmConfig();
    const beforeDrivers = { ...currentDrivers };

    const btn = document.getElementById("runLiveIngestBtn");
    btn.disabled = true;
    const prevText = btn.textContent;
    btn.textContent = "Live nieuws ophalen & classificeren...";

    try {
      const res = await apiClient.ingestLiveNews({
        q: query,
        theme: themeVal !== "all" ? themeVal : undefined,
        sources: selectedSources,
        limit: limitVal,
        mode: llmCfg.mode,
        provider: llmCfg.provider,
        geminiApiKey: llmCfg.geminiApiKey,
        openaiApiKey: llmCfg.openaiApiKey,
        geminiModel: llmCfg.geminiModel,
        openaiModel: llmCfg.openaiModel,
        commit: commit
      });

      if (!res.ok || !res.data) {
        errBox.textContent = res.data && res.data.error ? res.data.error : "Live ingest mislukt.";
        errBox.classList.remove("hidden");
        return;
      }

      if (res.data.live_fetch && Array.isArray(res.data.live_fetch.source_statuses)) {
        renderLiveSourceStatuses(res.data.live_fetch.source_statuses);
      }

      const afterDrivers = res.data.meta && res.data.meta.current_drivers
        ? res.data.meta.current_drivers
        : beforeDrivers;

      if (commit && res.data.meta && res.data.meta.current_drivers) {
        currentDrivers = { ...res.data.meta.current_drivers };
        await renderThemes();
      }
      renderPipelineResults(res.data, beforeDrivers, afterDrivers);
    } finally {
      btn.disabled = false;
      btn.textContent = prevText;
    }
  }

  async function resetAllToSeed() {
    const res = await apiClient.reset();
    if (!res.ok) return;

    userVotedYn = null;
    userNuance = null;
    openDrawers.clear();
    document.querySelectorAll("[data-yn]").forEach(function (b) { b.classList.remove("selected"); });
    document.querySelectorAll("[data-nuance]").forEach(function (b) { b.classList.remove("active"); });
    document.getElementById("homeNuanceBox").classList.add("hidden");
    document.getElementById("qrNuanceBox").classList.add("hidden");
    document.getElementById("homeVoteFeedback").classList.add("hidden");
    document.getElementById("voteConfirmation").classList.add("hidden");
    document.getElementById("pipelineResultsPanel").classList.add("hidden");
    document.getElementById("pipelineErrorBox").classList.add("hidden");
    renderLiveFetchBanner(null);
    renderLiveSourceStatuses([]);

    const dash = await apiClient.getDashboard();
    if (dash.ok && dash.data) {
      currentDrivers = { ...dash.data.current_drivers };
      publicVotes = { ...dash.data.public_votes };
    }
    await renderThemes();
    await refreshAndRenderTimeline();
  }

  async function loadSchemaViewer() {
    const res = await apiClient.getSchema();
    const viewer = document.getElementById("schemaViewer");
    if (res.ok && res.data && res.data.schema) {
      viewer.textContent = JSON.stringify(res.data.schema, null, 2);
    } else {
      viewer.textContent = JSON.stringify(PdoomSchema.LLM_CLASSIFICATION_SCHEMA, null, 2);
    }
  }

  async function runApiExplorerTest(kind) {
    const labelEl = document.getElementById("explorerEndpointLabel");
    const statusEl = document.getElementById("explorerStatusBadge");
    const outEl = document.getElementById("explorerJsonOutput");

    let endpointText = "GET /api/events";
    let res;
    if (kind === "events") {
      endpointText = "GET /api/events";
      res = await apiClient.getEvents({});
    } else if (kind === "events_live") {
      const llmCfg = getLlmConfig();
      endpointText = "GET /api/events?live=1&limit=3";
      res = await apiClient.getEvents({ live: true, limit: 3, mode: llmCfg.mode, llmConfig: llmCfg });
      if (res.ok && res.data && res.data.meta) {
        if (res.data.meta.current_drivers) {
          currentDrivers = { ...res.data.meta.current_drivers };
        }
        renderDashboard();
        renderThemesFromEvents(res.data.events || []);
        if (res.data.meta.live_fetch) {
          renderLiveFetchBanner(res.data.meta.live_fetch);
          renderLiveSourceStatuses(res.data.meta.live_fetch.source_statuses);
        }
      }
    } else if (kind === "dashboard") {
      endpointText = "GET /api/dashboard";
      res = await apiClient.getDashboard();
    } else if (kind === "timeline") {
      endpointText = "GET /api/timeline";
      res = await apiClient.getTimeline();
    } else {
      endpointText = "POST /api/votes { choice: \"nee\", nuance: \"regie\" }";
      res = await apiClient.postVote({ choice: "nee", nuance: "regie" });
      if (res.ok && res.data && res.data.public_votes) {
        publicVotes = { ...res.data.public_votes };
        renderDashboard();
      }
    }

    labelEl.textContent = endpointText;
    statusEl.classList.remove("hidden", "err");
    statusEl.textContent = res.status + (res.ok ? " OK" : " ERROR");
    if (!res.ok) statusEl.classList.add("err");
    outEl.textContent = JSON.stringify(res.data, null, 2);
  }

  // ---------- Tab Navigation & Footer ----------

  function switchTab(tab) {
    activeTab = tab;
    ["nu", "verloop", "methode", "pipeline", "stem"].forEach(function (name) {
      const view = document.getElementById("view-" + name);
      if (view) view.classList.toggle("hidden", name !== tab);
    });
    document.querySelectorAll(".nav-btn[data-nav]").forEach(function (btn) {
      btn.classList.toggle("active", btn.getAttribute("data-nav") === tab);
    });
    const qrBtn = document.querySelector(".btn-pill[data-nav='stem']");
    if (qrBtn) qrBtn.classList.toggle("active-qr", tab === "stem");

    if (tab === "verloop") refreshAndRenderTimeline();
    if (tab === "methode") renderSimulator();
    if (tab === "pipeline") {
      loadSchemaViewer();
      loadServerConfig();
    }
  }

  function renderFooterTeam() {
    const container = document.getElementById("footerTeamList");
    container.innerHTML = TEAM_MEMBERS.map(function (m) {
      if (m.role === "Docent") {
        return "<a class=\"team-link docent\" href=\"" + escapeHtml(m.url) + "\" target=\"_blank\" rel=\"noopener noreferrer\"><span>" + escapeHtml(m.name) + "</span><span class=\"team-role\">Docent</span></a>";
      }
      return "<a class=\"team-link\" href=\"" + escapeHtml(m.url) + "\" target=\"_blank\" rel=\"noopener noreferrer\"><span>" + escapeHtml(m.name) + "</span><span class=\"team-in\">in</span></a>";
    }).join("");
  }

  // ---------- Event Bindings & Boot ----------

  function bindEvents() {
    document.querySelectorAll("[data-nav]").forEach(function (el) {
      el.addEventListener("click", function () {
        if (el.getAttribute("data-switch-bayes") === "true") {
          activeMode = "bayes";
          document.getElementById("modeNewsBtn").classList.remove("active");
          document.getElementById("modeBayesBtn").classList.add("active");
          renderDashboard();
        }
        switchTab(el.getAttribute("data-nav"));
      });
    });

    document.querySelectorAll("[data-mode]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        activeMode = btn.getAttribute("data-mode");
        document.getElementById("modeNewsBtn").classList.toggle("active", activeMode === "news");
        document.getElementById("modeBayesBtn").classList.toggle("active", activeMode === "bayes");
        renderDashboard();
      });
    });

    document.getElementById("homeSwitchBayesBtn").addEventListener("click", function () {
      activeMode = "bayes";
      document.getElementById("modeNewsBtn").classList.remove("active");
      document.getElementById("modeBayesBtn").classList.add("active");
      renderDashboard();
    });

    document.getElementById("headerSearch").addEventListener("input", function (e) {
      document.getElementById("searchInput").value = e.target.value;
      if (activeTab !== "nu") switchTab("nu");
      scheduleRenderThemes();
    });

    document.getElementById("searchInput").addEventListener("input", scheduleRenderThemes);
    ["themeFilter", "driverFilter", "periodFilter"].forEach(function (id) {
      document.getElementById(id).addEventListener("change", function () {
        renderThemes();
      });
    });

    document.getElementById("liveSearchBtn").addEventListener("click", async function () {
      const btn = this;
      btn.disabled = true;
      const prev = btn.textContent;
      btn.textContent = "Live nieuws ophalen...";
      try {
        await renderThemes({ live: true });
      } finally {
        btn.disabled = false;
        btn.textContent = prev;
      }
    });

    document.getElementById("apiJsonToggleBtn").addEventListener("click", function () {
      const pre = document.getElementById("apiJsonPreview");
      const isHidden = pre.classList.toggle("hidden");
      this.textContent = isHidden ? "Toon JSON-response" : "Verberg JSON-response";
    });

    document.querySelectorAll("[data-chart-mode]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        chartMode = btn.getAttribute("data-chart-mode");
        document.querySelectorAll("[data-chart-mode]").forEach(function (b) { b.classList.toggle("active", b === btn); });
        renderTimeline();
      });
    });

    document.querySelectorAll("[data-range]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        chartRange = btn.getAttribute("data-range");
        document.querySelectorAll("[data-range]").forEach(function (b) { b.classList.toggle("active", b === btn); });
        renderTimeline();
      });
    });

    ["simGov", "simZoo", "simMier", "simDoom"].forEach(function (id) {
      document.getElementById(id).addEventListener("input", renderSimulator);
    });

    document.querySelectorAll("[data-preset]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        applySimPreset(btn.getAttribute("data-preset"));
      });
    });

    document.querySelectorAll("[data-preset-jump]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        switchTab("methode");
        applySimPreset(btn.getAttribute("data-preset-jump"));
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    });

    document.querySelectorAll("[data-video]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const id = btn.getAttribute("data-video");
        const meta = KURZGESAGT_VIDEOS[id];
        if (!meta) return;
        document.querySelectorAll("[data-video]").forEach(function (b) { b.classList.toggle("active", b === btn); });
        document.getElementById("kurzgesagtFrame").src = "https://www.youtube-nocookie.com/embed/" + id;
        document.getElementById("videoCaption").innerHTML =
          "<strong>" + escapeHtml(meta.title) + "</strong> (" + escapeHtml(meta.desc) + ")";
        document.getElementById("videoFallbackLink").href = "https://www.youtube.com/watch?v=" + id;
      });
    });

    document.querySelectorAll("[data-yn]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        castYesNo(btn.getAttribute("data-yn"));
      });
    });

    document.querySelectorAll("[data-nuance]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        castNuance(btn.getAttribute("data-nuance"));
      });
    });

    document.getElementById("resetVotesBtn").addEventListener("click", resetAllToSeed);

    // Pipeline Lab & Live Ingest bindings
    document.getElementById("manualArticleForm").addEventListener("submit", function (e) {
      e.preventDefault();
      const article = {
        title: document.getElementById("artTitle").value.trim(),
        summary: document.getElementById("artSummary").value.trim(),
        url: document.getElementById("artUrl").value.trim(),
        publisher: document.getElementById("artPublisher").value.trim(),
        source_category: document.getElementById("artCategory").value,
        published_at: document.getElementById("artPublished").value.trim() || new Date().toISOString()
      };
      if (!article.title || !article.summary || !article.url) return;
      queuedArticles.push(article);
      renderArticleQueue();
      document.getElementById("artTitle").value = "";
      document.getElementById("artSummary").value = "";
      document.getElementById("artUrl").value = "";
    });

    document.getElementById("clearQueueBtn").addEventListener("click", function () {
      queuedArticles = [];
      renderArticleQueue();
    });

    document.getElementById("runLiveIngestBtn").addEventListener("click", runLiveIngestAction);
    document.getElementById("runPipelineBtn").addEventListener("click", runPipelineAction);
    document.getElementById("resetPipelineBtn").addEventListener("click", resetAllToSeed);
    document.getElementById("refreshSchemaBtn").addEventListener("click", loadSchemaViewer);

    document.querySelectorAll("[data-api-test]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        runApiExplorerTest(btn.getAttribute("data-api-test"));
      });
    });
  }

  async function init() {
    populateThemeFilter();
    renderFooterTeam();
    renderPresetButtons();
    queuedArticles = JSON.parse(JSON.stringify(PdoomSeedData.PRESET_ARTICLE_BATCHES[0].articles));
    renderArticleQueue();
    bindEvents();

    apiClient = await createApiClient();
    updateTransportBadges();

    if (apiClient.initialDashboard) {
      currentDrivers = { ...apiClient.initialDashboard.current_drivers };
      publicVotes = { ...apiClient.initialDashboard.public_votes };
      document.getElementById("lastUpdatedLabel").textContent =
        formatDutchDateShort(apiClient.initialDashboard.last_updated);
    }

    renderDashboard();
    renderSimulator();
    await loadServerConfig();
    await renderThemes();
    await refreshAndRenderTimeline();
    await loadSchemaViewer();
  }

  init();
})();
