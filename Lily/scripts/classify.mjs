// p-doom.be news classifier (phase 2)
// Takes new articles from data/raw-articles.json plus anything left in
// data/queue.json, asks the LLM 3 times per article, and saves the median
// scores and confidence to data/articles.js (read by index.html).
// An article only leaves the queue after 3 valid answers, so a failed or
// rate-limited call never loses an article.
// Run: node Lily/scripts/classify.mjs

import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { PROMPT_VERSION, SYSTEM_PROMPT, userPrompt } from "../config/prompt-v1.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const FILES = {
  raw: path.join(ROOT, "data/raw-articles.json"),
  queue: path.join(ROOT, "data/queue.json"),
  out: path.join(ROOT, "data/articles.js"),
  promptJs: path.join(ROOT, "data/prompt.js"),
  env: path.join(ROOT, ".env"),
};
if (existsSync(FILES.env)) process.loadEnvFile(FILES.env); // optional local key file

const env = process.env;
const CFG = {
  runs: 3,
  batchSize: Number(env.BATCH_SIZE || 8),
  maxPerRun: Number(env.MAX_PER_RUN || 48),
  maxAttempts: 5, // after 5 failed runs an article moves to queue "failed" (kept, not lost)
  queueMaxAgeDays: 7, // news older than this is no longer news: moved to queue "stale"
  keepArticles: 1000,
  pollinations: {
    url: env.POLLINATIONS_URL || "https://text.pollinations.ai/openai",
    model: env.POLLINATIONS_MODEL || "openai-fast",
    pauseMs: Number(env.POLLINATIONS_PAUSE_MS || 47000), // free tier: 1 answer per 45 s
    tries: 3,
  },
  gemini: {
    key: env.GEMINI_API_KEY || "",
    model: env.GEMINI_MODEL || "gemini-2.5-flash",
  },
};

const THEMES = ["rsi", "capabilities", "misalignment", "instrumental", "cybersecurity", "takeover", "lab_race", "policies", "cbrn"];
const DRIVERS = ["gov", "zoo", "mier", "doom"];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

// ---------------- files ----------------
async function readJson(file, fallback) {
  if (!existsSync(file)) return fallback;
  return JSON.parse(await readFile(file, "utf8"));
}
async function readOutput() {
  if (!existsSync(FILES.out)) return { articles: [] };
  const txt = await readFile(FILES.out, "utf8");
  return JSON.parse(txt.slice(txt.indexOf("{"), txt.lastIndexOf("}") + 1));
}

// ---------------- LLM calls ----------------
let lastPollinationsCall = 0;

async function askPollinations(batch, seed) {
  const p = CFG.pollinations;
  for (let attempt = 1; attempt <= p.tries; attempt++) {
    const waitMs = lastPollinationsCall + p.pauseMs - Date.now();
    if (waitMs > 0) await sleep(waitMs);
    lastPollinationsCall = Date.now();
    try {
      const res = await fetch(p.url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(120000),
        body: JSON.stringify({
          model: p.model,
          seed, // a different seed per run, or the service returns one cached answer 3 times
          temperature: 0.7,
          response_format: { type: "json_object" },
          messages: [{ role: "system", content: SYSTEM_PROMPT }, { role: "user", content: userPrompt(batch) }],
        }),
      });
      const txt = await res.text();
      if (!res.ok) {
        const retry = txt.match(/Retry after (\d+)s/i);
        if (retry) lastPollinationsCall = Date.now() + Number(retry[1]) * 1000 + 2000 - p.pauseMs;
        throw new Error(`HTTP ${res.status}: ${txt.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 160)}`);
      }
      const body = JSON.parse(txt);
      return { provider: `pollinations:${body.model || p.model}`, content: body.choices?.[0]?.message?.content ?? "" };
    } catch (err) {
      log(`  pollinations try ${attempt}/${p.tries} failed: ${err.message}`);
    }
  }
  return null;
}

async function askGemini(batch, seed) {
  const g = CFG.gemini;
  if (!g.key) return null;
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${g.model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": g.key },
      signal: AbortSignal.timeout(120000),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [{ role: "user", parts: [{ text: userPrompt(batch) }] }],
        generationConfig: { temperature: 0.7, seed, responseMimeType: "application/json" },
      }),
    });
    const txt = await res.text();
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${txt.replace(/\s+/g, " ").slice(0, 160)}`);
    const body = JSON.parse(txt);
    return { provider: `gemini:${g.model}`, content: body.candidates?.[0]?.content?.parts?.[0]?.text ?? "" };
  } catch (err) {
    log(`  gemini backup failed: ${err.message}`);
    return null;
  }
}

// ---------------- checking one answer ----------------
function parseItems(content, batchSize) {
  let data;
  try {
    data = JSON.parse(content.replace(/^```(?:json)?\s*|\s*```$/g, ""));
  } catch {
    return new Map();
  }
  const valid = new Map();
  for (const it of Array.isArray(data?.items) ? data.items : []) {
    const n = Number(it?.n);
    const s = it?.scores;
    const ok =
      Number.isInteger(n) && n >= 1 && n <= batchSize &&
      typeof it.is_relevant === "boolean" &&
      THEMES.includes(it.primary_theme) &&
      s && DRIVERS.every((d) => Number.isInteger(s[d]) && s[d] >= -2 && s[d] <= 2) &&
      typeof it.rationale_nl === "string";
    if (ok && !valid.has(n)) {
      valid.set(n, {
        is_relevant: it.is_relevant,
        primary_theme: it.primary_theme,
        scores: Object.fromEntries(DRIVERS.map((d) => [d, s[d]])),
        rationale_nl: it.rationale_nl.slice(0, 420),
      });
    }
  }
  return valid;
}

// ---------------- combining 3 runs (spec: architecture section 5) ----------------
const median3 = (xs) => [...xs].sort((a, b) => a - b)[1];

function agreement(xs) {
  const [a, b, c] = xs;
  if (a === b && b === c) return 1.0;
  const pairEqual = a === b || b === c || a === c;
  const maxDiff = Math.max(...xs) - Math.min(...xs);
  return pairEqual && maxDiff <= 1 ? 0.67 : 0.33;
}

function combine(runs) {
  const scores = {};
  const perDriver = {};
  for (const d of DRIVERS) {
    const xs = runs.map((r) => r.scores[d]);
    scores[d] = median3(xs);
    perDriver[d] = agreement(xs);
  }
  const moved = DRIVERS.filter((d) => runs.some((r) => r.scores[d] !== 0));
  const confidence = moved.length === 0
    ? 1.0
    : Math.round((moved.reduce((sum, d) => sum + perDriver[d], 0) / moved.length) * 100) / 100;

  // Rationale and tie-break theme come from the run closest to the median.
  const distance = (r) => DRIVERS.reduce((sum, d) => sum + Math.abs(r.scores[d] - scores[d]), 0);
  const closest = [...runs].sort((a, b) => distance(a) - distance(b))[0];

  const themeCount = {};
  for (const r of runs) themeCount[r.primary_theme] = (themeCount[r.primary_theme] || 0) + 1;
  const topTheme = Object.entries(themeCount).sort((a, b) => b[1] - a[1])[0];
  const primary_theme = topTheme[1] >= 2 ? topTheme[0] : closest.primary_theme;

  return {
    is_relevant: runs.filter((r) => r.is_relevant).length >= 2,
    primary_theme,
    theme_agreement: `${Math.max(...Object.values(themeCount))}/3`,
    scores,
    agreement: perDriver,
    confidence,
    rationale_nl: closest.rationale_nl,
  };
}

// ---------------- main ----------------
async function main() {
  // The page's paste box uses the same prompt. Pages opened as a plain file cannot import
  // .mjs modules, so write a copy as an ordinary script.
  await writeFile(FILES.promptJs, "// Generated by scripts/classify.mjs from config/prompt-v1.mjs. Do not edit by hand.\nwindow.PDOOM_PROMPT = " +
    JSON.stringify({ version: PROMPT_VERSION, system: SYSTEM_PROMPT }, null, 2) + ";\n");

  const raw = await readJson(FILES.raw, { articles: [] });
  const queue = await readJson(FILES.queue, { pending: [], failed: [], stale: [] });
  const output = await readOutput();

  const done = new Set(output.articles.map((a) => a.id));
  const queued = new Set(queue.pending.map((a) => a.id));
  for (const a of raw.articles) {
    if (!done.has(a.id) && !queued.has(a.id)) queue.pending.push({ ...a, attempts: 0, runs: [] });
  }

  // Old news leaves the queue (kept in "stale", not deleted).
  const maxAge = Date.now() - CFG.queueMaxAgeDays * 24 * 3600 * 1000;
  const fresh = [];
  for (const a of queue.pending) (Date.parse(a.published) < maxAge ? queue.stale : fresh).push(a);
  queue.pending = fresh;

  // Best sources and newest first.
  queue.pending.sort((a, b) => b.source_weight - a.source_weight || Date.parse(b.published) - Date.parse(a.published));
  // ONLY_IDS="id1,id2" classifies just those queued articles (used for the hand-check set).
  const onlyIds = env.ONLY_IDS ? new Set(env.ONLY_IDS.split(",").map((s) => s.trim())) : null;
  const todo = (onlyIds ? queue.pending.filter((a) => onlyIds.has(a.id)) : queue.pending).slice(0, CFG.maxPerRun);
  log(`Queue: ${queue.pending.length} waiting, classifying ${todo.length} now (${Math.ceil(todo.length / CFG.batchSize)} batches x ${CFG.runs} runs).`);

  let calls = 0, failedCalls = 0;
  const finished = [];
  for (let i = 0; i < todo.length; i += CFG.batchSize) {
    const batch = todo.slice(i, i + CFG.batchSize);
    log(`Batch ${i / CFG.batchSize + 1}: ${batch.length} articles`);
    for (let run = 1; run <= CFG.runs; run++) {
      const need = batch.filter((a) => a.runs.length < CFG.runs);
      if (need.length === 0) break;
      const seed = Date.now() % 100000 + run; // new seed per run and per day
      calls++;
      const answer = (await askPollinations(need, seed)) || (await askGemini(need, seed));
      if (!answer) { failedCalls++; log(`  run ${run}: no answer from any provider`); continue; }
      const items = parseItems(answer.content, need.length);
      need.forEach((a, k) => {
        const item = items.get(k + 1);
        if (item) a.runs.push({ ...item, provider: answer.provider, seed });
      });
      log(`  run ${run}: ${items.size}/${need.length} valid answers from ${answer.provider}`);
    }
    for (const a of batch) {
      if (a.runs.length >= CFG.runs) finished.push(a);
      else a.attempts++;
    }
  }

  // Save finished articles.
  const finishedIds = new Set(finished.map((a) => a.id));
  for (const a of finished) {
    const runs = a.runs.slice(0, CFG.runs);
    const { attempts, runs: _r, ...article } = a;
    output.articles.push({
      ...article,
      ...combine(runs),
      prompt_version: PROMPT_VERSION,
      classified_at: new Date().toISOString(),
      runs: runs.map(({ provider, seed, primary_theme, is_relevant, scores }) => ({ provider, seed, primary_theme, is_relevant, scores })),
    });
  }
  output.articles.sort((a, b) => Date.parse(b.published) - Date.parse(a.published));
  output.articles = output.articles.slice(0, CFG.keepArticles);

  // Update the queue: finished out, too many failures to "failed" (kept).
  const still = [];
  for (const a of queue.pending) {
    if (finishedIds.has(a.id)) continue;
    (a.attempts >= CFG.maxAttempts ? queue.failed : still).push(a);
  }
  queue.pending = still;
  queue.updated_at = new Date().toISOString();

  const result = {
    updated_at: new Date().toISOString(),
    prompt_version: PROMPT_VERSION,
    last_run: { classified: finished.length, calls, failed_calls: failedCalls, waiting: queue.pending.length },
    articles: output.articles,
  };
  await writeFile(FILES.queue, JSON.stringify(queue, null, 2) + "\n");
  await writeFile(FILES.out, "// Generated by scripts/classify.mjs. Do not edit by hand.\nwindow.PDOOM_DATA = " + JSON.stringify(result, null, 2) + ";\n");

  log(`Done: ${finished.length} classified, ${queue.pending.length} waiting, ${queue.failed.length} failed, ${queue.stale.length} stale. Calls: ${calls}, failed calls: ${failedCalls}.`);
  if (calls > 0 && failedCalls === calls) process.exitCode = 1; // every call failed: make the run show red
}

main().catch((err) => { console.error("Classify failed:", err); process.exit(1); });
