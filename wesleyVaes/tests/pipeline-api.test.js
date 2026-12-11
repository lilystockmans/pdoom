"use strict";

var test = require("node:test");
var assert = require("node:assert/strict");
var http = require("node:http");
var path = require("node:path");

var Schema = require("../js/schema.js");
var Cox = require("../js/cox.js");
var Pipeline = require("../js/pipeline.js");
var SeedData = require("../js/seed-data.js");
var ApiEngine = require("../js/api-engine.js");
var ServerMod = require("../server.js");

function round1(num) {
  return Math.round(num * 10) / 10;
}

function makeValidRun(overrides) {
  return Object.assign({
    event_title: "AISI ontdekt evaluatie-ontwijking bij agents",
    theme: "misalignment",
    scores: { gov: 1, zoo: 0, mier: 1, doom: 2 },
    rationale: "Strategische sandbagging verhoogt crash-druk en vraagt strengere audits."
  }, overrides || {});
}

// Performs a raw HTTP request preserving exact path segments (unlike fetch/URL normalization).
function rawHttpRequest(port, method, rawPath, bodyString, headers) {
  return new Promise(function (resolve, reject) {
    var reqHeaders = Object.assign({}, headers || {});
    if (bodyString !== undefined && bodyString !== null) {
      reqHeaders["Content-Length"] = Buffer.byteLength(bodyString, "utf8");
    }
    var req = http.request({
      hostname: "127.0.0.1",
      port: port,
      path: rawPath,
      method: method,
      headers: reqHeaders
    }, function (res) {
      var chunks = [];
      res.on("data", function (chunk) {
        chunks.push(chunk);
      });
      res.on("end", function () {
        var text = Buffer.concat(chunks).toString("utf8");
        var json = null;
        var ct = String(res.headers["content-type"] || "");
        if (ct.indexOf("application/json") !== -1 && text) {
          try {
            json = JSON.parse(text);
          } catch (_e) {
            json = null;
          }
        }
        resolve({
          status: res.statusCode,
          headers: res.headers,
          text: text,
          json: json
        });
      });
    });
    req.on("error", reject);
    if (bodyString !== undefined && bodyString !== null) {
      req.write(bodyString);
    }
    req.end();
  });
}

// ---------- schema.js Tests ----------

test("schema.js: strict pdoom_event_classification_run schema structure", function () {
  var s = Schema.LLM_CLASSIFICATION_SCHEMA;
  assert.equal(s.name, "pdoom_event_classification_run");
  assert.equal(s.strict, true);
  assert.equal(s.schema.type, "object");
  assert.equal(s.schema.additionalProperties, false);
  assert.deepEqual(s.schema.required, ["event_title", "theme", "scores", "rationale"]);
  assert.equal(Schema.THEMES.length, 9);
  assert.deepEqual(s.schema.properties.theme.enum, Schema.THEME_IDS);

  var scoresSchema = s.schema.properties.scores;
  assert.equal(scoresSchema.additionalProperties, false);
  assert.deepEqual(scoresSchema.required, ["gov", "zoo", "mier", "doom"]);
  ["gov", "zoo", "mier", "doom"].forEach(function (drv) {
    assert.equal(scoresSchema.properties[drv].type, "integer");
    assert.equal(scoresSchema.properties[drv].minimum, -2);
    assert.equal(scoresSchema.properties[drv].maximum, 2);
  });
});

test("schema.js: validateClassificationRun accepts valid payload and rejects invalid variants", function () {
  var ok = Schema.validateClassificationRun(makeValidRun());
  assert.equal(ok.valid, true);
  assert.deepEqual(ok.errors, []);

  var exact120 = Schema.validateClassificationRun(makeValidRun({
    event_title: "x".repeat(120)
  }));
  assert.equal(exact120.valid, true);

  var tooLong = Schema.validateClassificationRun(makeValidRun({
    event_title: "x".repeat(121)
  }));
  assert.equal(tooLong.valid, false);

  var missingTop = Schema.validateClassificationRun({
    event_title: "Test",
    theme: "misalignment",
    scores: { gov: 0, zoo: 0, mier: 0, doom: 1 }
  });
  assert.equal(missingTop.valid, false);

  var missingScore = Schema.validateClassificationRun(makeValidRun({
    scores: { gov: 0, zoo: 0, mier: 0 }
  }));
  assert.equal(missingScore.valid, false);

  var extraTop = Schema.validateClassificationRun(makeValidRun({
    extra_field: true
  }));
  assert.equal(extraTop.valid, false);

  var extraScore = Schema.validateClassificationRun(makeValidRun({
    scores: { gov: 0, zoo: 0, mier: 0, doom: 1, extra: 1 }
  }));
  assert.equal(extraScore.valid, false);

  [-3, 3, 1.5].forEach(function (badVal) {
    var badScore = Schema.validateClassificationRun(makeValidRun({
      scores: { gov: badVal, zoo: 0, mier: 0, doom: 0 }
    }));
    assert.equal(badScore.valid, false, "expected score " + badVal + " to fail validation");
  });

  var badTheme = Schema.validateClassificationRun(makeValidRun({
    theme: "unknown_theme"
  }));
  assert.equal(badTheme.valid, false);
});

test("schema.js: normalizeSourceCategory handles 5 canonical keys, legacy aliases, and fallback", function () {
  assert.equal(Schema.normalizeSourceCategory("official_policy"), "official_policy");
  assert.equal(Schema.normalizeSourceCategory("research"), "research");
  assert.equal(Schema.normalizeSourceCategory("quality_press"), "quality_press");
  assert.equal(Schema.normalizeSourceCategory("newsletter_blog"), "newsletter_blog");
  assert.equal(Schema.normalizeSourceCategory("social_media"), "social_media");

  assert.equal(Schema.normalizeSourceCategory("official"), "official_policy");
  assert.equal(Schema.normalizeSourceCategory("PAPER"), "research");
  assert.equal(Schema.normalizeSourceCategory(" blog_newsletter "), "newsletter_blog");
  assert.equal(Schema.normalizeSourceCategory("social"), "social_media");
  assert.equal(Schema.normalizeSourceCategory("completely_unknown"), "newsletter_blog");
});

// ---------- pipeline.js Tests ----------

test("pipeline.js: canonicalizeUrl and deduplicateArticles strip UTM/tracking params and deduplicate", function () {
  var u1 = Pipeline.canonicalizeUrl("HTTPS://Example.COM/news/ai-audit/?utm_source=x&utm_medium=mail&id=42&fbclid=abc#section");
  var u2 = Pipeline.canonicalizeUrl("https://example.com/news/ai-audit?id=42&gclid=xyz&ref=top");
  assert.equal(u1, "https://example.com/news/ai-audit?id=42");
  assert.equal(u2, u1);

  var dedup = Pipeline.deduplicateArticles([
    {
      title: "Origineel",
      url: "https://digital-strategy.ec.europa.eu/en/news/audit-2026?utm_campaign=dec",
      source_category: "official_policy"
    },
    {
      title: "Kopie met tracking",
      url: "https://digital-strategy.ec.europa.eu/en/news/audit-2026/?fbclid=123#top",
      source_category: "official_policy"
    },
    {
      title: "Ander artikel",
      url: "https://arxiv.org/abs/2612.01492",
      source_category: "research"
    }
  ]);
  assert.equal(dedup.removedCount, 1);
  assert.equal(dedup.unique.length, 2);
});

test("pipeline.js: clusterArticles72h merges <=72h same-theme similar articles and separates >72h or different theme", function () {
  var baseArticles = [
    {
      title: "EU AI Office publiceert verplichte handhaving en auditboetes voor systeemrisico",
      summary: "Bindende inspecties en auditboetes voor frontiermodellen in de EU.",
      url: "https://example.org/eu-1",
      source_category: "official_policy",
      published_at: "2026-12-01T10:00:00Z"
    },
    {
      title: "EU AI Office start verplichte handhaving en auditboetes bij systeemrisico",
      summary: "Grote labs krijgen bindende inspecties en auditboetes opgelegd.",
      url: "https://example.org/eu-2",
      source_category: "quality_press",
      published_at: "2026-12-03T10:00:00Z" // +48h <= 72h
    },
    {
      title: "EU AI Office publiceert verplichte handhaving en auditboetes voor systeemrisico",
      summary: "Bindende inspecties en auditboetes voor frontiermodellen in de EU.",
      url: "https://example.org/eu-3",
      source_category: "quality_press",
      published_at: "2026-12-05T12:00:00Z" // +98h > 72h
    },
    {
      title: "EU AI Office start cyber-onderzoek naar zero-day exploit in netwerkdaemon",
      summary: "Autonome cyber-agent vindt zero-day kwetsbaarheid en model weights lek.",
      url: "https://example.org/cyber-1",
      source_category: "research",
      theme: "cybersecurity",
      published_at: "2026-12-02T10:00:00Z" // within 72h, different theme
    }
  ];

  var clusters = Pipeline.clusterArticles72h(baseArticles, []);
  assert.equal(clusters.length, 3);
  assert.equal(clusters[0].theme, "policies");
  assert.equal(clusters[0].articles.length, 2);
  assert.equal(clusters[1].theme, "policies");
  assert.equal(clusters[1].articles.length, 1);
  assert.equal(clusters[2].theme, "cybersecurity");
  assert.equal(clusters[2].articles.length, 1);
});

test("pipeline.js: aggregateThreeRuns computes median, confidence agreement (1.00/0.67/0.33), and highest source_weight", function () {
  var articles = [
    {
      title: "Social reactie",
      url: "https://x.com/test/1",
      source_category: "social_media",
      published_at: "2026-12-09T12:00:00Z"
    },
    {
      title: "Nieuwsbrief duiding",
      url: "https://newsletter.example.com/1",
      source_category: "newsletter_blog",
      published_at: "2026-12-09T13:00:00Z"
    },
    {
      title: "Officieel beleidsdocument",
      url: "https://europa.eu/policy/1",
      source_category: "official_policy",
      published_at: "2026-12-09T14:00:00Z"
    }
  ];

  // Unanimous 3/3
  var unanimous = Pipeline.aggregateThreeRuns([
    makeValidRun({ scores: { gov: 2, zoo: 0, mier: 0, doom: -1 } }),
    makeValidRun({ scores: { gov: 2, zoo: 0, mier: 0, doom: -1 } }),
    makeValidRun({ scores: { gov: 2, zoo: 0, mier: 0, doom: -1 } })
  ], articles);
  assert.deepEqual(unanimous.scores, { gov: 2, zoo: 0, mier: 0, doom: -1 });
  assert.equal(unanimous.confidence.score, 1.00);
  assert.equal(unanimous.confidence.agreement, "3/3");
  assert.equal(unanimous.source.category, "official_policy");
  assert.equal(unanimous.source.weight, 1.0);
  assert.equal(unanimous.source.article_count, 3);

  // 2/3 agreement + exact median
  var twoThirds = Pipeline.aggregateThreeRuns([
    makeValidRun({ scores: { gov: 1, zoo: 0, mier: 2, doom: 1 } }),
    makeValidRun({ scores: { gov: 1, zoo: 0, mier: 2, doom: 1 } }),
    makeValidRun({ scores: { gov: 0, zoo: 0, mier: 1, doom: 2 } })
  ], [
    { title: "Paper", url: "https://arxiv.org/abs/1", source_category: "research", published_at: "2026-12-09T10:00:00Z" },
    { title: "Tweet", url: "https://x.com/2", source_category: "social_media", published_at: "2026-12-09T11:00:00Z" }
  ]);
  assert.deepEqual(twoThirds.scores, { gov: 1, zoo: 0, mier: 2, doom: 1 });
  assert.equal(twoThirds.confidence.score, 0.67);
  assert.equal(twoThirds.confidence.agreement, "2/3");
  assert.equal(twoThirds.source.weight, 0.9);

  // 1/3 agreement (all 3 runs differ on active drivers)
  var oneThird = Pipeline.aggregateThreeRuns([
    makeValidRun({ scores: { gov: -1, zoo: 0, mier: 0, doom: 0 } }),
    makeValidRun({ scores: { gov: 0, zoo: 0, mier: 0, doom: 1 } }),
    makeValidRun({ scores: { gov: 1, zoo: 0, mier: 0, doom: 2 } })
  ], [
    { title: "Press", url: "https://ft.com/1", source_category: "quality_press", published_at: "2026-12-09T10:00:00Z" }
  ]);
  assert.deepEqual(oneThird.scores, { gov: 0, zoo: 0, mier: 0, doom: 1 });
  assert.equal(oneThird.confidence.score, 0.33);
  assert.equal(oneThird.confidence.agreement, "1/3");
  assert.equal(oneThird.source.weight, 0.8);

  // Check lower tiers (0.5 and 0.2)
  var blogOnly = Pipeline.aggregateThreeRuns([
    makeValidRun(),
    makeValidRun(),
    makeValidRun()
  ], [{ title: "Blog", url: "https://blog.example/1", source_category: "newsletter_blog", published_at: "2026-12-09T10:00:00Z" }]);
  assert.equal(blogOnly.source.weight, 0.5);

  var socialOnly = Pipeline.aggregateThreeRuns([
    makeValidRun(),
    makeValidRun(),
    makeValidRun()
  ], [{ title: "Post", url: "https://x.com/only", source_category: "social_media", published_at: "2026-12-09T10:00:00Z" }]);
  assert.equal(socialOnly.source.weight, 0.2);
});

// ---------- cox.js Tests ----------

test("cox.js: Kolmogorov sum invariant === 1.0, baseline z=0, actual drivers, and high-doom shift", function () {
  var vectors = [
    { gov: 0, zoo: 0, mier: 0, doom: 0 },
    { gov: 0.2, zoo: 0.5, mier: 0.1, doom: 0.4 },
    { gov: -3.5, zoo: 3.5, mier: 3.5, doom: 3.5 },
    { gov: 3.5, zoo: -3.5, mier: -3.5, doom: -3.5 },
    { gov: 1.4, zoo: -0.8, mier: 2.1, doom: 1.9 }
  ];

  vectors.forEach(function (z) {
    var res = Cox.computeCox(z);
    var sum = res.probs.regie + res.probs.zoo + res.probs.mier + res.probs.doom;
    assert.ok(Math.abs(sum - 1.0) < 1e-12, "Kolmogorov sum must equal 1.0, got " + sum);
  });

  var baseline = Cox.computeCox({ gov: 0, zoo: 0, mier: 0, doom: 0 });
  assert.equal(round1(baseline.probs.regie * 100), 35.0);
  assert.equal(round1(baseline.probs.zoo * 100), 22.0);
  assert.equal(round1(baseline.probs.mier * 100), 18.0);
  assert.equal(round1(baseline.probs.doom * 100), 25.0);
  assert.equal(round1(baseline.t50), 6.6);

  var actual = Cox.computeCox({ gov: 0.2, zoo: 0.5, mier: 0.1, doom: 0.4 });
  assert.equal(round1(actual.probs.regie * 100), 33.2);
  assert.equal(round1(actual.probs.zoo * 100), 23.4);
  assert.equal(round1(actual.probs.mier * 100), 17.4);
  assert.equal(round1(actual.probs.doom * 100), 26.0);
  assert.equal(round1(actual.t50), 6.3);

  var seedIds = new Set(SeedData.SEED_EVENTS.map(function (ev) { return ev.id; }));
  var unmodifiedDrivers = Cox.computeCurrentDriversFromEvents(
    SeedData.SEED_EVENTS,
    SeedData.BASELINE_DRIVERS,
    SeedData.REFERENCE_NOW,
    seedIds
  );
  assert.deepEqual(unmodifiedDrivers, { gov: 0.2, zoo: 0.5, mier: 0.1, doom: 0.4 });

  var highDoomEvent = {
    id: "evt_2026_12_10_urgent_doom",
    theme: "misalignment",
    published_at: SeedData.REFERENCE_NOW,
    source: { category: "official_policy", weight: 1.0 },
    confidence: { score: 1.0, agreement: "3/3" },
    scores: { gov: 0, zoo: 0, mier: 0, doom: 2 }
  };
  var shiftedDrivers = Cox.computeCurrentDriversFromEvents(
    SeedData.SEED_EVENTS.concat([highDoomEvent]),
    SeedData.BASELINE_DRIVERS,
    SeedData.REFERENCE_NOW,
    seedIds
  );
  assert.ok(shiftedDrivers.doom > unmodifiedDrivers.doom, "doom driver should increase");
  var shiftedCox = Cox.computeCox(shiftedDrivers);
  assert.ok(shiftedCox.t50 < actual.t50, "T50 should shorten when high-doom event is added");
});

// ---------- seed-data.js Contract Check ----------

test("seed-data.js: all 9 seeded events have 3 valid runs matching scores and confidence", function () {
  assert.equal(SeedData.SEED_EVENTS.length, 9);
  SeedData.SEED_EVENTS.forEach(function (ev) {
    assert.equal(ev.runs.length, 3, ev.id + " must have 3 runs");
    ev.runs.forEach(function (r) {
      var check = Schema.validateClassificationRun(r);
      assert.equal(check.valid, true, ev.id + " invalid run: " + check.errors.join("; "));
    });
    var agg = Pipeline.aggregateThreeRuns(ev.runs, ev.articles, { id: ev.id, published_at: ev.published_at });
    assert.deepEqual(agg.scores, ev.scores, ev.id + " median scores mismatch");
    assert.equal(agg.confidence.score, ev.confidence.score, ev.id + " confidence score mismatch");
    assert.equal(agg.confidence.agreement, ev.confidence.agreement, ev.id + " confidence agreement mismatch");
  });
});

// ---------- api-engine.js & server.js Integration Tests ----------

test("api-engine.js & server.js: full REST endpoints, pipeline commit/reset, and static path traversal protection", async function (t) {
  var engine = ApiEngine.createApiEngine();
  var server = ServerMod.createServer({
    engine: engine,
    staticRoot: path.resolve(__dirname, "..")
  });

  await new Promise(function (resolve) {
    server.listen(0, "127.0.0.1", resolve);
  });
  t.after(function () {
    return new Promise(function (resolve) {
      server.close(resolve);
    });
  });

  var port = server.address().port;

  // 1. GET /api/events unfiltered
  var resEventsAll = await rawHttpRequest(port, "GET", "/api/events");
  assert.equal(resEventsAll.status, 200);
  assert.equal(resEventsAll.json.events.length, 9);
  assert.deepEqual(resEventsAll.json.meta.current_drivers, { gov: 0.2, zoo: 0.5, mier: 0.1, doom: 0.4 });

  // 2. GET /api/events filtered for AISI sandbagging event with full Section 2 JSON shape
  var resFiltered = await rawHttpRequest(
    port,
    "GET",
    "/api/events?q=sandbagging&theme=misalignment&driver=doom&period=30d"
  );
  assert.equal(resFiltered.status, 200);
  assert.equal(resFiltered.json.events.length, 1);
  var sandbagging = resFiltered.json.events[0];
  assert.equal(sandbagging.id, "evt_2026_12_03_aisi_sandbagging");
  assert.equal(sandbagging.theme, "misalignment");
  assert.equal(sandbagging.published_at, "2026-12-03T09:15:00Z");
  assert.equal(sandbagging.date_label, "03 dec 2026");
  assert.equal(sandbagging.source.category, "research");
  assert.equal(sandbagging.source.weight, 0.9);
  assert.equal(sandbagging.confidence.score, 1.0);
  assert.equal(sandbagging.confidence.agreement, "3/3");
  assert.deepEqual(sandbagging.scores, { gov: 1, zoo: 0, mier: 1, doom: 2 });
  assert.ok(typeof sandbagging.rationale === "string" && sandbagging.rationale.length > 0);
  assert.ok(Array.isArray(sandbagging.articles) && sandbagging.articles.length >= 1);
  assert.ok(Array.isArray(sandbagging.runs) && sandbagging.runs.length === 3);

  // 3. GET /api/dashboard
  var resDashboard = await rawHttpRequest(port, "GET", "/api/dashboard");
  assert.equal(resDashboard.status, 200);
  assert.deepEqual(resDashboard.json.current_drivers, { gov: 0.2, zoo: 0.5, mier: 0.1, doom: 0.4 });
  assert.deepEqual(resDashboard.json.public_votes, SeedData.DEFAULT_VOTES);
  assert.equal(round1(resDashboard.json.cox.t50), 6.3);
  assert.ok(resDashboard.json.bayes && resDashboard.json.bayes.intervals);

  // 4. GET /api/timeline
  var resTimeline = await rawHttpRequest(port, "GET", "/api/timeline");
  assert.equal(resTimeline.status, 200);
  assert.equal(resTimeline.json.series.length, 12);
  assert.equal(resTimeline.json.milestones.length, 6);

  // 5. POST /api/votes (valid + 400 on invalid)
  var resVoteOk = await rawHttpRequest(
    port,
    "POST",
    "/api/votes",
    JSON.stringify({ choice: "ja", nuance: "zoo" }),
    { "Content-Type": "application/json" }
  );
  assert.equal(resVoteOk.status, 200);
  assert.equal(resVoteOk.json.public_votes.ja, SeedData.DEFAULT_VOTES.ja + 1);
  assert.equal(resVoteOk.json.public_votes.m_zoo, SeedData.DEFAULT_VOTES.m_zoo + 1);

  var resVoteBadChoice = await rawHttpRequest(
    port,
    "POST",
    "/api/votes",
    JSON.stringify({ choice: "misschien" }),
    { "Content-Type": "application/json" }
  );
  assert.equal(resVoteBadChoice.status, 400);

  var resVoteBadJson = await rawHttpRequest(
    port,
    "POST",
    "/api/votes",
    "{not-valid-json",
    { "Content-Type": "application/json" }
  );
  assert.equal(resVoteBadJson.status, 400);

  // 6. POST /api/pipeline/classify (clusters + commits + shifts current_drivers)
  var batch = SeedData.PRESET_ARTICLE_BATCHES[1];
  var resClassify = await rawHttpRequest(
    port,
    "POST",
    "/api/pipeline/classify",
    JSON.stringify({
      articles: batch.articles,
      mode: "simulator",
      commit: true
    }),
    { "Content-Type": "application/json" }
  );
  assert.equal(resClassify.status, 200);
  assert.equal(resClassify.json.clusters.length, 1);
  assert.equal(resClassify.json.events.length, 1);
  assert.ok(resClassify.json.meta.total_events >= 10);
  assert.ok(
    resClassify.json.meta.current_drivers.doom > 0.4,
    "expected doom driver to shift above 0.4 after committing high-doom sandbagging/zero-day cluster"
  );

  // 7. POST /api/pipeline/reset
  var resReset = await rawHttpRequest(port, "POST", "/api/pipeline/reset", "{}", {
    "Content-Type": "application/json"
  });
  assert.equal(resReset.status, 200);
  assert.equal(resReset.json.ok, true);
  assert.equal(resReset.json.meta.total_events, 9);
  assert.deepEqual(resReset.json.meta.current_drivers, { gov: 0.2, zoo: 0.5, mier: 0.1, doom: 0.4 });

  // 8. GET /api/schema
  var resSchema = await rawHttpRequest(port, "GET", "/api/schema");
  assert.equal(resSchema.status, 200);
  assert.equal(resSchema.json.schema.name, "pdoom_event_classification_run");
  assert.equal(resSchema.json.themes.length, 9);
  assert.equal(resSchema.json.source_weights.official_policy, 1.0);

  // 9. Static serving of / and path traversal protection
  var resIndex = await rawHttpRequest(port, "GET", "/");
  assert.equal(resIndex.status, 200);
  assert.ok(String(resIndex.headers["content-type"] || "").indexOf("text/html") !== -1);
  assert.ok(resIndex.text.indexOf("<!DOCTYPE html>") !== -1 || resIndex.text.indexOf("<html") !== -1);

  var resTraversal = await rawHttpRequest(port, "GET", "/../readme.md");
  assert.ok(resTraversal.status === 403 || resTraversal.status === 404, "expected 403 or 404, got " + resTraversal.status);

  var resEncodedTraversal = await rawHttpRequest(port, "GET", "/%2e%2e/readme.md");
  assert.ok(
    resEncodedTraversal.status === 403 || resEncodedTraversal.status === 404,
    "expected 403 or 404 for encoded traversal, got " + resEncodedTraversal.status
  );
});
