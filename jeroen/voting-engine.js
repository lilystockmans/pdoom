/* ============================================================================
 * p-doom.be - Voting Engine ("Voice of the Peeps")
 * SyntraPXL Cursistenproject: Full stack & AI automation developer
 * Implementeert docs/01-specificatie-en-model.md (sectie 5, 6, 7) en
 * docs/02-architectuur.md (sectie 2, 6, 7) als standalone UMD-module.
 * ============================================================================ */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.PdoomVotingEngine = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  // --------------------------------------------------------------------------
  // 1. Modelconstanten (H = 10 jaar AI-2027 venster, baseline 35/22/18/25)
  // --------------------------------------------------------------------------
  const MODEL = Object.freeze({
    horizonYears: 10,
    baseYear: 2026,
    pRegie0: 0.35,
    shares: Object.freeze({
      zoo: 22 / 65,
      mier: 18 / 65,
      doom: 25 / 65
    }),
    betaK: 0.25,
    betaG: 0.20,
    priorN0: 50,
    editWindowMs: 10 * 60 * 1000,   // 10 min wijzigingsvenster bij tikfout
    cooldownMs: 24 * 60 * 60 * 1000, // 24 uur per groep per browser-token
    burstMaxPerHour: 60             // Schoolvriendelijke burst-limiet (/24)
  });

  const CURRENT_DRIVERS = Object.freeze({
    gov: 0.2,
    zoo: 0.5,
    mier: 0.1,
    doom: 0.4
  });

  const THEMES = Object.freeze([
    { id: "misalignment", name: "Misalignment & Scheming" },
    { id: "takeover", name: "Machtsovername & Afhankelijkheid" },
    { id: "capabilities", name: "Capabilities & Compute" },
    { id: "policies", name: "Beleid, Audits & Governance" },
    { id: "rsi", name: "Recursieve Zelfverbetering (RSI)" },
    { id: "lab_race", name: "AI-labs Competitie" },
    { id: "cybersecurity", name: "Cybersecurity & Gewichtendiefstal" },
    { id: "instrumental", name: "Doel Heiligt de Middelen" },
    { id: "cbrn", name: "Biologische & Militaire Wapens" }
  ]);

  const DEFAULT_GROUPS = Object.freeze([
    {
      slug: "algemeen",
      title: "Algemeen Publiek (p-doom.be)",
      priorN0Override: null,
      seedVotes: { ja: 96, nee: 246, m_regie: 92, m_zoo: 54, m_mier: 28 },
      seedThemes: { takeover: 64, misalignment: 58, lab_race: 41, capabilities: 35, policies: 28 }
    },
    {
      slug: "syntrapxl-fullstack",
      title: "SyntraPXL · Full stack & AI klas",
      priorN0Override: 25,
      seedVotes: { ja: 5, nee: 14, m_regie: 5, m_zoo: 6, m_mier: 2 },
      seedThemes: { takeover: 7, misalignment: 4, capabilities: 4, rsi: 2 }
    },
    {
      slug: "knack-dec2026",
      title: "Krantenactie · Dec 2026 (QR)",
      priorN0Override: 50,
      seedVotes: { ja: 44, nee: 82, m_regie: 31, m_zoo: 27, m_mier: 11 },
      seedThemes: { takeover: 32, policies: 24, misalignment: 21, cybersecurity: 14 }
    },
    {
      slug: "5wewi-a",
      title: "Secundair · Klas 5WeWi-A",
      priorN0Override: 25,
      seedVotes: { ja: 9, nee: 16, m_regie: 7, m_zoo: 5, m_mier: 2 },
      seedThemes: { takeover: 8, lab_race: 5, cbrn: 3 }
    }
  ]);

  const Lambda0 = -Math.log(MODEL.pRegie0) / MODEL.horizonYears;
  const lambda0 = Object.freeze({
    zoo: Lambda0 * MODEL.shares.zoo,
    mier: Lambda0 * MODEL.shares.mier,
    doom: Lambda0 * MODEL.shares.doom
  });

  // --------------------------------------------------------------------------
  // 2. Exacte Beta-kwantielen (Regularized Incomplete Beta + bisectie)
  // --------------------------------------------------------------------------
  function logGamma(z) {
    const c = [
      76.18009172947146, -86.50532032941677, 24.01409824083091,
      -1.231739572450155, 0.001208650973866179, -0.000005395239384953
    ];
    let x = z;
    let y = z;
    let tmp = x + 5.5;
    tmp -= (x + 0.5) * Math.log(tmp);
    let ser = 1.000000000190015;
    for (let j = 0; j < 6; j++) ser += c[j] / (++y);
    return -tmp + Math.log((2.5066282746310005 * ser) / x);
  }

  function betacf(a, b, x) {
    const MAXIT = 100;
    const EPS = 3e-7;
    const FPMIN = 1e-30;
    const qab = a + b;
    const qap = a + 1;
    const qam = a - 1;
    let c = 1;
    let d = 1 - (qab * x) / qap;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    d = 1 / d;
    let h = d;
    for (let m = 1; m <= MAXIT; m++) {
      const m2 = 2 * m;
      let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
      d = 1 + aa * d;
      if (Math.abs(d) < FPMIN) d = FPMIN;
      c = 1 + aa / c;
      if (Math.abs(c) < FPMIN) c = FPMIN;
      d = 1 / d;
      h *= d * c;
      aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
      d = 1 + aa * d;
      if (Math.abs(d) < FPMIN) d = FPMIN;
      c = 1 + aa / c;
      if (Math.abs(c) < FPMIN) c = FPMIN;
      d = 1 / d;
      const del = d * c;
      h *= del;
      if (Math.abs(del - 1) < EPS) break;
    }
    return h;
  }

  function betaCDF(x, a, b) {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    const bt = Math.exp(
      logGamma(a + b) - logGamma(a) - logGamma(b) +
      a * Math.log(x) + b * Math.log(1 - x)
    );
    if (x < (a + 1) / (a + b + 2)) {
      return (bt * betacf(a, b, x)) / a;
    }
    return 1 - (bt * betacf(b, a, 1 - x)) / b;
  }

  function betaQuantile(p, a, b) {
    const safeA = Math.max(0.05, a);
    const safeB = Math.max(0.05, b);
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 30; i++) {
      const mid = 0.5 * (lo + hi);
      if (betaCDF(mid, safeA, safeB) < p) lo = mid;
      else hi = mid;
    }
    return 0.5 * (lo + hi);
  }

  function betaInterval90(alpha, beta) {
    return [betaQuantile(0.05, alpha, beta), betaQuantile(0.95, alpha, beta)];
  }

  // --------------------------------------------------------------------------
  // 3. Cox Competing-Risks Engine + 3-traps Governance Stoplicht
  // --------------------------------------------------------------------------
  function getGovernanceLevel(p5Doom, p5Zoo, t50) {
    if (p5Doom >= 0.20 || t50 < 5.0) {
      return {
        code: "red",
        shortLabel: "ROOD",
        label: "STATUS: ROOD · NOODREM / PAUZE"
      };
    }
    if (p5Doom >= 0.10 || p5Zoo >= 0.12) {
      return {
        code: "orange",
        shortLabel: "ORANJE",
        label: "STATUS: ORANJE · AUDIT-PLICHT"
      };
    }
    return {
      code: "green",
      shortLabel: "GROEN",
      label: "STATUS: GROEN · WAAKZAAM"
    };
  }

  function computeCox(z) {
    const zg = z && typeof z.gov === "number" ? z.gov : 0;
    const zz = z && typeof z.zoo === "number" ? z.zoo : 0;
    const zm = z && typeof z.mier === "number" ? z.mier : 0;
    const zd = z && typeof z.doom === "number" ? z.doom : 0;

    const lZoo = lambda0.zoo * Math.exp(MODEL.betaK * zz - MODEL.betaG * zg);
    const lMier = lambda0.mier * Math.exp(MODEL.betaK * zm - MODEL.betaG * zg);
    const lDoom = lambda0.doom * Math.exp(MODEL.betaK * zd - MODEL.betaG * zg);
    const L = lZoo + lMier + lDoom;

    const pRegie = Math.exp(-L * MODEL.horizonYears);
    const loss10 = 1 - pRegie;
    const pZoo = (lZoo / L) * loss10;
    const pMier = (lMier / L) * loss10;
    const pDoom = (lDoom / L) * loss10;

    const loss5 = 1 - Math.exp(-L * 5);
    const p5Zoo = (lZoo / L) * loss5;
    const p5Doom = (lDoom / L) * loss5;

    const t50 = Math.log(2) / L;
    const t05 = -Math.log(0.95) / L;
    const t95 = -Math.log(0.05) / L;

    return {
      probs: { regie: pRegie, zoo: pZoo, mier: pMier, doom: pDoom },
      hazards: { zoo: lZoo, mier: lMier, doom: lDoom, total: L },
      lambdaTotal: L,
      t50,
      t05,
      t95,
      p5Zoo,
      p5Doom,
      govLevel: getGovernanceLevel(p5Doom, p5Zoo, t50)
    };
  }

  // --------------------------------------------------------------------------
  // 4. Beta-Binomial + Conditionele Dirichlet Bayes-update (Spec sectie 7)
  // --------------------------------------------------------------------------
  function computeBayes(coxResult, votes, n0Override) {
    const n0 = typeof n0Override === "number" && n0Override > 0 ? n0Override : MODEL.priorN0;
    const nJa = Math.max(0, (votes && votes.ja) || 0);
    const nNee = Math.max(0, (votes && votes.nee) || 0);
    const sumVotes = nJa + nNee;
    const alphaTot = n0 + sumVotes;

    // Stap 1: Directe Beta-Binomial update van p(doom)
    const alphaDoom = n0 * coxResult.probs.doom + nJa;
    const betaDoom = n0 * (1 - coxResult.probs.doom) + nNee;
    const pDoomPost = alphaDoom / alphaTot;
    const pNotDoomPost = 1 - pDoomPost;

    // Stap 2: Conditionele Dirichlet verdeling over 3 overlevingsscenario's
    const mRegie = Math.max(0, (votes && votes.m_regie) || 0);
    const mZoo = Math.max(0, (votes && votes.m_zoo) || 0);
    const mMier = Math.max(0, (votes && votes.m_mier) || 0);
    const mTot = mRegie + mZoo + mMier;
    const m0 = n0 * (1 - coxResult.probs.doom);
    const denomSurv = m0 + mTot;

    const probs = {
      regie: pNotDoomPost * ((n0 * coxResult.probs.regie + mRegie) / denomSurv),
      zoo:   pNotDoomPost * ((n0 * coxResult.probs.zoo + mZoo) / denomSurv),
      mier:  pNotDoomPost * ((n0 * coxResult.probs.mier + mMier) / denomSurv),
      doom:  pDoomPost
    };

    // Stap 3: Exacte 90% Beta geloofwaardigheidsintervallen
    const intervals = {
      doom: betaInterval90(alphaDoom, betaDoom),
      regie: betaInterval90(alphaTot * probs.regie, alphaTot * (1 - probs.regie)),
      zoo: betaInterval90(alphaTot * probs.zoo, alphaTot * (1 - probs.zoo)),
      mier: betaInterval90(alphaTot * probs.mier, alphaTot * (1 - probs.mier))
    };

    // Stap 4: Publieke aftelklok & 5j governance-stoplicht
    const lambdaPost = -Math.log(Math.max(probs.regie, 0.001)) / MODEL.horizonYears;
    const t50 = Math.log(2) / lambdaPost;
    const t05 = -Math.log(0.95) / lambdaPost;
    const t95 = -Math.log(0.05) / lambdaPost;

    const loss10 = Math.max(1 - probs.regie, 1e-6);
    const loss5 = 1 - Math.exp(-lambdaPost * 5);
    const p5Zoo = (probs.zoo / loss10) * loss5;
    const p5Doom = (probs.doom / loss10) * loss5;

    return {
      n0,
      alphaTot,
      alphaDoom,
      betaDoom,
      m0,
      mTot,
      probs,
      intervals,
      lambdaTotal: lambdaPost,
      t50,
      t05,
      t95,
      p5Zoo,
      p5Doom,
      sumVotes,
      kolmogorovSum: probs.regie + probs.zoo + probs.mier + probs.doom,
      govLevel: getGovernanceLevel(p5Doom, p5Zoo, t50)
    };
  }

  // --------------------------------------------------------------------------
  // 5. Deterministische Token-Hash (werkt synchroon op file:// en in Node)
  // --------------------------------------------------------------------------
  function hashToken(input) {
    const str = String(input || "");
    let h1 = 0xdeadbeef ^ str.length;
    let h2 = 0x41c6ce57 ^ str.length;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    const partA = (h2 >>> 0).toString(16).padStart(8, "0");
    const partB = (h1 >>> 0).toString(16).padStart(8, "0");
    return `vt_${partA}${partB}`;
  }

  function generateVoterToken() {
    const rand = Math.random().toString(36).slice(2) + Date.now().toString(36);
    return `pdoom_${rand}`;
  }

  // --------------------------------------------------------------------------
  // 6. VotingStore: groepen, anti-spam, 10-min edit window, audit log
  // --------------------------------------------------------------------------
  function createInitialState() {
    const groups = {};
    DEFAULT_GROUPS.forEach((g) => {
      groups[g.slug] = {
        slug: g.slug,
        title: g.title,
        priorN0Override: g.priorN0Override,
        votes: { ...g.seedVotes },
        themes: { ...g.seedThemes },
        records: {}, // voterTokenHash -> { vote, survivalScenario, topThemeId, createdAt, updatedAt }
        recentTimestamps: [] // burst-teller voor afgelopen uur
      };
    });
    return {
      version: 1,
      activeGroup: "algemeen",
      groups,
      auditLog: []
    };
  }

  function slugify(text) {
    return String(text || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 36) || "groep-" + Date.now().toString(36);
  }

  function createVotingStore(initialState) {
    let state = initialState ? JSON.parse(JSON.stringify(initialState)) : createInitialState();

    function getGroup(slug) {
      return state.groups[slug] || state.groups.algemeen;
    }

    function listGroups() {
      return Object.values(state.groups);
    }

    function createGroup(title, slugInput, priorN0Override) {
      const cleanTitle = String(title || "").trim();
      if (!cleanTitle) {
        return { ok: false, error: "Geef een groepsnaam in." };
      }
      const slug = slugify(slugInput || cleanTitle);
      if (state.groups[slug]) {
        return { ok: false, error: `Groep '${slug}' bestaat al.` };
      }
      const n0Val = priorN0Override ? Math.max(5, Math.min(500, Number(priorN0Override))) : null;
      state.groups[slug] = {
        slug,
        title: cleanTitle,
        priorN0Override: n0Val,
        votes: { ja: 0, nee: 0, m_regie: 0, m_zoo: 0, m_mier: 0 },
        themes: {},
        records: {},
        recentTimestamps: []
      };
      state.activeGroup = slug;
      appendAudit("GROUP_CREATED", slug, `Groep '${cleanTitle}' aangemaakt (N0=${n0Val || MODEL.priorN0})`);
      return { ok: true, group: state.groups[slug] };
    }

    function appendAudit(type, groupSlug, detail) {
      state.auditLog.unshift({
        ts: Date.now(),
        type,
        groupSlug,
        detail
      });
      if (state.auditLog.length > 40) state.auditLog.length = 40;
    }

    function applyDelta(group, record, sign) {
      if (!record) return;
      if (record.vote === "ja") group.votes.ja = Math.max(0, group.votes.ja + sign);
      if (record.vote === "nee") group.votes.nee = Math.max(0, group.votes.nee + sign);
      if (record.vote === "nee" && record.survivalScenario) {
        const key = "m_" + record.survivalScenario;
        if (typeof group.votes[key] === "number") {
          group.votes[key] = Math.max(0, group.votes[key] + sign);
        }
      }
      if (record.topThemeId) {
        const cur = group.themes[record.topThemeId] || 0;
        const next = Math.max(0, cur + sign);
        if (next === 0) delete group.themes[record.topThemeId];
        else group.themes[record.topThemeId] = next;
      }
    }

    function castVote(payload) {
      const now = typeof payload.now === "number" ? payload.now : Date.now();
      const groupSlug = payload.groupSlug || state.activeGroup || "algemeen";
      const group = getGroup(groupSlug);

      // Anti-spam 1: Honeypot check
      if (payload.honeypot && String(payload.honeypot).trim().length > 0) {
        appendAudit("BLOCKED_HONEYPOT", group.slug, "Bot geblokkeerd via verborgen honeypot-veld");
        return { ok: false, code: "HONEYPOT", message: "Geautomatiseerde inzending geblokkeerd (honeypot)." };
      }

      // Validatie kernkeuze
      const vote = payload.vote;
      if (vote !== "ja" && vote !== "nee") {
        return { ok: false, code: "INVALID_VOTE", message: "Kies 'ja' of 'nee'." };
      }
      const allowedNuance = ["regie", "zoo", "mier"];
      const survivalScenario =
        vote === "nee" && allowedNuance.includes(payload.survivalScenario)
          ? payload.survivalScenario
          : null;
      const validTheme = THEMES.some((t) => t.id === payload.topThemeId)
        ? payload.topThemeId
        : null;

      const tokenHash = payload.voterTokenHash || hashToken(payload.voterToken || "anon");
      const existing = group.records[tokenHash];

      // Anti-spam 2: 24u-limiet + 10-minuten wijzigingsvenster bij tikfout
      if (existing) {
        const ageMs = now - existing.createdAt;
        if (ageMs > MODEL.editWindowMs && ageMs < MODEL.cooldownMs) {
          const hoursLeft = Math.ceil((MODEL.cooldownMs - ageMs) / (60 * 60 * 1000));
          appendAudit("BLOCKED_COOLDOWN", group.slug, `${tokenHash} al gestemd (<24u, buiten 10m venster)`);
          return {
            ok: false,
            code: "ALREADY_VOTED",
            message: `Je hebt al gestemd in '${group.title}'. Over ${hoursLeft}u kan je opnieuw stemmen.`
          };
        }
        if (ageMs <= MODEL.editWindowMs) {
          // Overschrijven binnen 10 min zonder dubbeltelling!
          applyDelta(group, existing, -1);
          const updated = {
            vote,
            survivalScenario,
            topThemeId: validTheme !== null ? validTheme : existing.topThemeId,
            createdAt: existing.createdAt,
            updatedAt: now
          };
          group.records[tokenHash] = updated;
          applyDelta(group, updated, +1);
          appendAudit("VOTE_UPDATED", group.slug, `${tokenHash} gewijzigd -> ${vote.toUpperCase()}${survivalScenario ? " (" + survivalScenario + ")" : ""}`);
          return {
            ok: true,
            mode: "updated",
            tokenHash,
            record: updated,
            remainingEditMs: Math.max(0, MODEL.editWindowMs - (now - updated.createdAt))
          };
        }
        // Ouder dan 24u -> nieuwe stem (oude blijft in totaal, record vernieuwd)
      }

      // Anti-spam 3: Zachte burst-beveiliging (max 60 stemmen / uur per groep, bypassbaar voor klas-sim)
      const oneHourAgo = now - 60 * 60 * 1000;
      group.recentTimestamps = group.recentTimestamps.filter((ts) => ts >= oneHourAgo);
      if (!payload.bypassBurst && group.recentTimestamps.length >= MODEL.burstMaxPerHour) {
        appendAudit("BLOCKED_BURST", group.slug, `Burst-limiet bereikt (${MODEL.burstMaxPerHour}/uur)`);
        return {
          ok: false,
          code: "BURST_LIMIT",
          message: `Zachte burst-limiet bereikt (${MODEL.burstMaxPerHour} stemmen/uur). Probeer straks opnieuw.`
        };
      }

      const record = {
        vote,
        survivalScenario,
        topThemeId: validTheme,
        createdAt: now,
        updatedAt: now
      };
      group.records[tokenHash] = record;
      group.recentTimestamps.push(now);
      applyDelta(group, record, +1);
      appendAudit("VOTE_CAST", group.slug, `${tokenHash} -> ${vote.toUpperCase()}${survivalScenario ? " (" + survivalScenario + ")" : ""}`);

      return {
        ok: true,
        mode: "created",
        tokenHash,
        record,
        remainingEditMs: MODEL.editWindowMs
      };
    }

    function simulateClassroomBatch(groupSlug, count, now) {
      const group = getGroup(groupSlug || state.activeGroup);
      const n = Math.max(1, Math.min(100, Number(count) || 10));
      const ts = typeof now === "number" ? now : Date.now();
      let addedJa = 0;
      let addedNee = 0;
      for (let i = 0; i < n; i++) {
        const isJa = Math.random() < 0.30;
        let nuance = null;
        if (!isJa) {
          const r = Math.random();
          nuance = r < 0.40 ? "regie" : r < 0.78 ? "zoo" : "mier";
        }
        const theme = THEMES[Math.floor(Math.random() * THEMES.length)].id;
        const fakeToken = `sim_${ts}_${i}_${Math.random().toString(36).slice(2, 7)}`;
        const res = castVote({
          groupSlug: group.slug,
          vote: isJa ? "ja" : "nee",
          survivalScenario: nuance,
          topThemeId: theme,
          voterToken: fakeToken,
          bypassBurst: true,
          now: ts
        });
        if (res.ok) {
          if (isJa) addedJa++;
          else addedNee++;
        }
      }
      return { addedJa, addedNee, total: addedJa + addedNee };
    }

    function getVoterStatus(groupSlug, tokenHash, now) {
      const group = getGroup(groupSlug || state.activeGroup);
      const rec = group.records[tokenHash];
      if (!rec) return { hasVoted: false, canEdit: true, remainingEditMs: 0, record: null };
      const t = typeof now === "number" ? now : Date.now();
      const ageMs = t - rec.createdAt;
      const canEdit = ageMs <= MODEL.editWindowMs;
      const isCoolingDown = ageMs > MODEL.editWindowMs && ageMs < MODEL.cooldownMs;
      return {
        hasVoted: true,
        canEdit,
        isCoolingDown,
        remainingEditMs: canEdit ? Math.max(0, MODEL.editWindowMs - ageMs) : 0,
        record: rec
      };
    }

    function getLaravelPayload(groupSlug, record, tokenHash) {
      const group = getGroup(groupSlug || state.activeGroup);
      return {
        endpoint: "POST /api/v1/votes",
        headers: {
          "Content-Type": "application/json",
          "X-Pdoom-Voter-Hash": tokenHash
        },
        body: {
          vote_group_slug: group.slug,
          vote: record ? record.vote : null,
          survival_scenario: record ? record.survivalScenario : null,
          top_theme_id: record ? record.topThemeId : null,
          voter_token_hash: tokenHash,
          honeypot: ""
        }
      };
    }

    return {
      getState: () => state,
      setState: (next) => { state = next; },
      reset: () => { state = createInitialState(); return state; },
      setActiveGroup: (slug) => { if (state.groups[slug]) state.activeGroup = slug; },
      getGroup,
      listGroups,
      createGroup,
      castVote,
      simulateClassroomBatch,
      getVoterStatus,
      getLaravelPayload
    };
  }

  return {
    MODEL,
    CURRENT_DRIVERS,
    THEMES,
    DEFAULT_GROUPS,
    Lambda0,
    lambda0,
    computeCox,
    computeBayes,
    getGovernanceLevel,
    betaQuantile,
    betaInterval90,
    hashToken,
    generateVoterToken,
    createInitialState,
    createVotingStore
  };
});
