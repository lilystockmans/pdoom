(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.PdoomCox = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  // ---------- Cox Competing-Risks Constants ----------

  const MODEL = {
    horizonYears: 10,
    baseYear: 2026,
    pRegie0: 0.35,
    shares: { zoo: 22 / 65, mier: 18 / 65, doom: 25 / 65 },
    betaK: 0.25,
    betaG: 0.20,
    priorN0: 50
  };

  const Lambda0 = -Math.log(MODEL.pRegie0) / MODEL.horizonYears;
  const lambda0 = {
    zoo: Lambda0 * MODEL.shares.zoo,
    mier: Lambda0 * MODEL.shares.mier,
    doom: Lambda0 * MODEL.shares.doom
  };

  // Map 5-year doom/zoo risk and median T50 to the 3-level governance status.
  function getGovernanceLevel(p5Doom, p5Zoo, t50) {
    if (p5Doom >= 0.20 || t50 < 5.0) {
      return { code: "red", label: "STATUS: ROOD · NOODREM / PAUZE" };
    }
    if (p5Doom >= 0.10 || p5Zoo >= 0.12) {
      return { code: "orange", label: "STATUS: ORANJE · AUDIT-PLICHT" };
    }
    return { code: "green", label: "STATUS: GROEN · WAAKZAAM" };
  }

  // Compute competing-risks scenario probabilities and T50 window from driver z-scores.
  function computeCox(z) {
    const lZoo = lambda0.zoo * Math.exp(MODEL.betaK * z.zoo - MODEL.betaG * z.gov);
    const lMier = lambda0.mier * Math.exp(MODEL.betaK * z.mier - MODEL.betaG * z.gov);
    const lDoom = lambda0.doom * Math.exp(MODEL.betaK * z.doom - MODEL.betaG * z.gov);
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
      lambdaTotal: L,
      t50: t50,
      t05: t05,
      t95: t95,
      p5Zoo: p5Zoo,
      p5Doom: p5Doom,
      govLevel: getGovernanceLevel(p5Doom, p5Zoo, t50)
    };
  }

  // ---------- Bayesian Public-Vote Posterior ----------

  // Approximate the 90% Beta credible interval using normal approximation on alpha/beta.
  function betaQuantile90(alpha, beta) {
    const total = alpha + beta;
    const mean = alpha / total;
    const sd = Math.sqrt((alpha * beta) / (total * total * (total + 1)));
    const z90 = 1.64485;
    return [
      Math.max(0.01, Math.min(0.99, mean - z90 * sd)),
      Math.max(0.01, Math.min(0.99, mean + z90 * sd))
    ];
  }

  // Update Cox scenario probabilities with public JA/NEE votes and optional nuances.
  function computeBayes(coxResult, votes, n0) {
    const prior = typeof n0 === "number" ? n0 : MODEL.priorN0;
    const v = votes || {};
    const nJa = v.ja || 0;
    const nNee = v.nee || 0;
    const sumVotes = nJa + nNee;
    const alphaTot = prior + sumVotes;

    const pDoomPost = (prior * coxResult.probs.doom + nJa) / alphaTot;
    const pNotDoomPost = 1 - pDoomPost;

    const mRegie = v.m_regie || 0;
    const mZoo = v.m_zoo || 0;
    const mMier = v.m_mier || 0;
    const mTot = mRegie + mZoo + mMier;
    const m0 = prior * (1 - coxResult.probs.doom);

    const probs = {
      regie: pNotDoomPost * (prior * coxResult.probs.regie + mRegie) / (m0 + mTot),
      zoo: pNotDoomPost * (prior * coxResult.probs.zoo + mZoo) / (m0 + mTot),
      mier: pNotDoomPost * (prior * coxResult.probs.mier + mMier) / (m0 + mTot),
      doom: pDoomPost
    };

    const intervals = {};
    const keys = ["regie", "zoo", "mier", "doom"];
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      const alphaEff = alphaTot * probs[k];
      intervals[k] = betaQuantile90(alphaEff, alphaTot - alphaEff);
    }

    const lambdaPost = -Math.log(Math.max(probs.regie, 0.001)) / MODEL.horizonYears;
    const t50 = Math.log(2) / lambdaPost;
    const t05 = -Math.log(0.95) / lambdaPost;
    const t95 = -Math.log(0.05) / lambdaPost;

    const loss10 = Math.max(1 - probs.regie, 1e-6);
    const loss5 = 1 - Math.exp(-lambdaPost * 5);
    const p5Zoo = (probs.zoo / loss10) * loss5;
    const p5Doom = (probs.doom / loss10) * loss5;

    return {
      probs: probs,
      intervals: intervals,
      lambdaTotal: lambdaPost,
      t50: t50,
      t05: t05,
      t95: t95,
      p5Zoo: p5Zoo,
      p5Doom: p5Doom,
      sumVotes: sumVotes,
      govLevel: getGovernanceLevel(p5Doom, p5Zoo, t50)
    };
  }

  // ---------- Event-Driven Driver Aggregation ----------

  // Compute current driver z-scores by adding 90d half-life-decayed non-seed events to baseline.
  function computeCurrentDriversFromEvents(events, baselineDrivers, referenceDateIso, seedIds) {
    const base = baselineDrivers || { gov: 0.2, zoo: 0.5, mier: 0.1, doom: 0.4 };
    const seedSet = seedIds instanceof Set
      ? seedIds
      : new Set(Array.isArray(seedIds) ? seedIds : []);

    let refMs = referenceDateIso ? new Date(referenceDateIso).getTime() : Date.now();
    if (Number.isNaN(refMs)) refMs = Date.now();

    const delta = { gov: 0, zoo: 0, mier: 0, doom: 0 };
    const list = Array.isArray(events) ? events : [];
    const msPerDay = 24 * 3600 * 1000;
    const sigmaMin = 1.5;

    for (let i = 0; i < list.length; i++) {
      const ev = list[i];
      if (!ev) continue;
      if (seedSet.has(ev.id) && ev.updatedFromSeed !== true) continue;

      const evMs = new Date(ev.published_at || ev.date).getTime();
      let ageDays = Number.isNaN(evMs) ? Infinity : (refMs - evMs) / msPerDay;
      if (ev.is_live === true && ageDays > 90) {
        const fetchedMs = ev.fetched_at ? new Date(ev.fetched_at).getTime() : NaN;
        ageDays = Number.isNaN(fetchedMs) ? 0 : (refMs - fetchedMs) / msPerDay;
        if (ageDays > 90) ageDays = 0;   // treat freshly ingested live article as current
      }
      if (ageDays > 90) continue;   // 90-day sliding window

      const decay = Math.pow(0.5, Math.max(0, ageDays) / 30);
      const confScore = ev.confidence && typeof ev.confidence.score === "number"
        ? ev.confidence.score
        : 1.0;
      const srcWeight = ev.source && typeof ev.source.weight === "number"
        ? ev.source.weight
        : 0.5;
      const scores = ev.scores || {};

      const drivers = ["gov", "zoo", "mier", "doom"];
      for (let j = 0; j < drivers.length; j++) {
        const d = drivers[j];
        const s = typeof scores[d] === "number" ? scores[d] : 0;
        delta[d] += s * confScore * srcWeight * decay;
      }
    }

    const out = {};
    const drivers = ["gov", "zoo", "mier", "doom"];
    for (let i = 0; i < drivers.length; i++) {
      const d = drivers[i];
      const raw = (typeof base[d] === "number" ? base[d] : 0) + delta[d] / sigmaMin;
      const clamped = Math.max(-3.5, Math.min(3.5, raw));
      out[d] = Math.round(clamped * 100) / 100;
    }

    return out;
  }

  return {
    MODEL: MODEL,
    Lambda0: Lambda0,
    lambda0: lambda0,
    getGovernanceLevel: getGovernanceLevel,
    computeCox: computeCox,
    betaQuantile90: betaQuantile90,
    computeBayes: computeBayes,
    computeCurrentDriversFromEvents: computeCurrentDriversFromEvents
  };
});
