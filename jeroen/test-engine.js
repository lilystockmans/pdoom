"use strict";

const assert = require("assert");
const E = require("./voting-engine.js");
const QR = require("./qr.js");

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`PASS: ${name}`);
}

// 1. Baseline check (Spec 01 sectie 2 & 5.5)
test("Baseline (z=0) geeft exact 35/22/18/25 en T50 = 6.60j", () => {
  const r = E.computeCox({ gov: 0, zoo: 0, mier: 0, doom: 0 });
  assert.ok(Math.abs(r.probs.regie - 0.35) < 1e-9);
  assert.ok(Math.abs(r.probs.zoo - 0.22) < 1e-9);
  assert.ok(Math.abs(r.probs.mier - 0.18) < 1e-9);
  assert.ok(Math.abs(r.probs.doom - 0.25) < 1e-9);
  assert.ok(Math.abs(r.t50 - 6.6025) < 0.01);
  assert.strictEqual(r.govLevel.code, "orange");
});

// 2. Kolmogorov invariant over 1000 random z-vectoren in [-3.5, +3.5]^4
test("Kolmogorov-som exact 1.0 (+/- 1e-9) over 1000 random driver-vectoren", () => {
  for (let i = 0; i < 1000; i++) {
    const z = {
      gov: (Math.random() * 7) - 3.5,
      zoo: (Math.random() * 7) - 3.5,
      mier: (Math.random() * 7) - 3.5,
      doom: (Math.random() * 7) - 3.5
    };
    const r = E.computeCox(z);
    const sum = r.probs.regie + r.probs.zoo + r.probs.mier + r.probs.doom;
    assert.ok(Math.abs(sum - 1.0) < 1e-9, `Som was ${sum}`);
    assert.ok(r.probs.regie > 0 && r.probs.zoo > 0 && r.probs.mier > 0 && r.probs.doom > 0);
  }
});

// 3. Bayes identity bij 0 stemmen (Spec 01 sectie 7 & Architectuur sectie 7)
test("Bayes posterior bij n_ja = n_nee = 0 is identiek aan nieuwsmodel", () => {
  const cox = E.computeCox(E.CURRENT_DRIVERS);
  const b = E.computeBayes(cox, { ja: 0, nee: 0, m_regie: 0, m_zoo: 0, m_mier: 0 }, 50);
  for (const k of ["regie", "zoo", "mier", "doom"]) {
    assert.ok(Math.abs(b.probs[k] - cox.probs[k]) < 1e-9, `Mismatch op ${k}`);
  }
  assert.ok(Math.abs(b.kolmogorovSum - 1.0) < 1e-9);
});

// 4. JA-stem verhoogt p(doom) vloeiend en houdt som = 1.0 + echte 90% Beta-BI
test("JA-stem verhoogt p(doom) en behoudt exacte 1.0 som & geldige 90% Beta-BI", () => {
  const cox = E.computeCox(E.CURRENT_DRIVERS);
  const before = E.computeBayes(cox, { ja: 96, nee: 246, m_regie: 92, m_zoo: 54, m_mier: 28 }, 50);
  const after = E.computeBayes(cox, { ja: 97, nee: 246, m_regie: 92, m_zoo: 54, m_mier: 28 }, 50);
  assert.ok(after.probs.doom > before.probs.doom);
  assert.ok(Math.abs(after.kolmogorovSum - 1.0) < 1e-9);
  for (const k of ["regie", "zoo", "mier", "doom"]) {
    const [lo, hi] = after.intervals[k];
    assert.ok(lo < after.probs[k] && after.probs[k] < hi, `BI faalde voor ${k}`);
  }
});

// 5. Anti-spam: 10-min edit window voorkomt dubbeltelling, >10m blokkeert 24u
test("Anti-spam: overschrijven binnen 10 min telt niet dubbel; buiten 10 min geblokkeerd", () => {
  const store = E.createVotingStore();
  const baseTime = 1700000000000;
  const g0 = store.getGroup("syntrapxl-fullstack");
  const startJa = g0.votes.ja;
  const startNee = g0.votes.nee;
  const tok = E.hashToken("student-1");

  const r1 = store.castVote({ groupSlug: "syntrapxl-fullstack", vote: "ja", voterTokenHash: tok, now: baseTime });
  assert.strictEqual(r1.ok, true);
  assert.strictEqual(r1.mode, "created");
  assert.strictEqual(g0.votes.ja, startJa + 1);

  // Wijzig binnen 3 min naar NEE (p-zoo): JA moet -1, NEE +1, m_zoo +1
  const r2 = store.castVote({
    groupSlug: "syntrapxl-fullstack",
    vote: "nee",
    survivalScenario: "zoo",
    voterTokenHash: tok,
    now: baseTime + 3 * 60 * 1000
  });
  assert.strictEqual(r2.ok, true);
  assert.strictEqual(r2.mode, "updated");
  assert.strictEqual(g0.votes.ja, startJa);
  assert.strictEqual(g0.votes.nee, startNee + 1);

  // Poging na 15 min moet geblokkeerd worden (24u cooldown)
  const r3 = store.castVote({
    groupSlug: "syntrapxl-fullstack",
    vote: "ja",
    voterTokenHash: tok,
    now: baseTime + 15 * 60 * 1000
  });
  assert.strictEqual(r3.ok, false);
  assert.strictEqual(r3.code, "ALREADY_VOTED");
});

// 6. Anti-spam: honeypot blokkeert bots + burst limiet blokkeert bij >60/uur
test("Anti-spam: honeypot en burst-limiet (60/uur) blokkeren correct", () => {
  const store = E.createVotingStore();
  const bot = store.castVote({ groupSlug: "algemeen", vote: "ja", voterTokenHash: "vt_bot", honeypot: "http://spam" });
  assert.strictEqual(bot.ok, false);
  assert.strictEqual(bot.code, "HONEYPOT");

  store.createGroup("Burst Test", "burst-test", 20);
  const t0 = 1700000000000;
  for (let i = 0; i < 60; i++) {
    const res = store.castVote({ groupSlug: "burst-test", vote: "nee", voterTokenHash: `vt_${i}`, now: t0 + i * 1000 });
    assert.strictEqual(res.ok, true);
  }
  const blocked = store.castVote({ groupSlug: "burst-test", vote: "ja", voterTokenHash: "vt_61", now: t0 + 61000 });
  assert.strictEqual(blocked.ok, false);
  assert.strictEqual(blocked.code, "BURST_LIMIT");
});

// 7. Offline QR encoder genereert geldige matrix & SVG
test("Offline QR generator bouwt geldige matrix & SVG voor p-doom.be URL", () => {
  const qr = QR.encode("https://p-doom.be/stem/syntrapxl-fullstack");
  assert.ok(qr.version >= 2 && qr.version <= 6);
  assert.strictEqual(qr.size, 17 + 4 * qr.version);
  // Finder pattern check linksboven (0..6, 0..6)
  assert.strictEqual(qr.modules[0][0], 1);
  assert.strictEqual(qr.modules[3][3], 1);
  assert.strictEqual(qr.modules[1][1], 0);
  const svg = QR.toSvg("https://p-doom.be/stem/syntrapxl-fullstack");
  assert.ok(svg.startsWith("<svg") && svg.endsWith("</svg>"));
});

console.log(`\nALL ${passed} TESTS PASSED.`);
