(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.PdoomSchema = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  // ---------- Themes & Source Tiers ----------

  const THEMES = [
    { id: "misalignment", name: "Misalignment & Scheming" },
    { id: "takeover", name: "Machtsovername & Afhankelijkheid" },
    { id: "capabilities", name: "Capabilities & Compute" },
    { id: "policies", name: "Beleid, Audits & Governance" },
    { id: "rsi", name: "Recursieve Zelfverbetering (RSI)" },
    { id: "lab_race", name: "AI-labs Competitie" },
    { id: "cybersecurity", name: "Cybersecurity & Gewichtendiefstal" },
    { id: "instrumental", name: "Doel Heiligt de Middelen" },
    { id: "cbrn", name: "Biologische & Militaire Wapens" }
  ];

  const THEME_IDS = THEMES.map(function (t) { return t.id; });
  const DRIVER_IDS = ["gov", "zoo", "mier", "doom"];

  const SOURCE_WEIGHTS = {
    official_policy: 1.0,
    research: 0.9,
    quality_press: 0.8,
    newsletter_blog: 0.5,
    social_media: 0.2
  };

  const SOURCE_LABELS = {
    official_policy: "Officieel beleid",
    research: "Paper arXiv",
    quality_press: "Kwaliteitspers",
    newsletter_blog: "Nieuwsbrief / Blog",
    social_media: "Sociale media"
  };

  const SOURCE_ALIASES = {
    official_policy: "official_policy",
    official: "official_policy",
    research: "research",
    paper: "research",
    quality_press: "quality_press",
    newsletter_blog: "newsletter_blog",
    blog_newsletter: "newsletter_blog",
    social_media: "social_media",
    social: "social_media"
  };

  // Map canonical keys and legacy docs/01 aliases to standard source categories.
  function normalizeSourceCategory(cat) {
    if (typeof cat !== "string") return "newsletter_blog";
    const key = cat.trim().toLowerCase();
    return SOURCE_ALIASES[key] || "newsletter_blog";
  }

  // ---------- Strict LLM Classification Schema ----------

  const LLM_CLASSIFICATION_SCHEMA = {
    name: "pdoom_event_classification_run",
    strict: true,
    schema: {
      type: "object",
      properties: {
        event_title: {
          type: "string",
          description: "Korte Nederlandse titel van de geclusterde gebeurtenis (max 120 tekens)."
        },
        theme: {
          type: "string",
          enum: THEME_IDS
        },
        scores: {
          type: "object",
          properties: {
            gov: { type: "integer", minimum: -2, maximum: 2 },
            zoo: { type: "integer", minimum: -2, maximum: 2 },
            mier: { type: "integer", minimum: -2, maximum: 2 },
            doom: { type: "integer", minimum: -2, maximum: 2 }
          },
          required: ["gov", "zoo", "mier", "doom"],
          additionalProperties: false
        },
        rationale: {
          type: "string",
          description: "Beknopte Nederlandse toelichting op de gekozen driver-scores."
        }
      },
      required: ["event_title", "theme", "scores", "rationale"],
      additionalProperties: false
    }
  };

  // Check whether value is a non-null plain object.
  function isPlainObject(val) {
    return val !== null && typeof val === "object" && !Array.isArray(val);
  }

  // Validate a single LLM classification run against the strict schema contract.
  function validateClassificationRun(obj) {
    const errors = [];
    const requiredTop = ["event_title", "theme", "scores", "rationale"];

    if (!isPlainObject(obj)) {
      return { valid: false, errors: ["Run payload moet een JSON-object zijn."] };
    }

    const topKeys = Object.keys(obj);
    for (let i = 0; i < requiredTop.length; i++) {
      if (!Object.prototype.hasOwnProperty.call(obj, requiredTop[i])) {
        errors.push("Ontbrekend verplicht veld: " + requiredTop[i]);
      }
    }
    for (let i = 0; i < topKeys.length; i++) {
      if (requiredTop.indexOf(topKeys[i]) === -1) {
        errors.push("Onbekend veld niet toegestaan: " + topKeys[i]);
      }
    }

    if (typeof obj.event_title !== "string" || obj.event_title.trim().length === 0) {
      errors.push("event_title moet een niet-lege string zijn.");
    } else if (obj.event_title.length > 120) {
      errors.push("event_title mag maximaal 120 tekens bevatten.");
    }

    if (typeof obj.theme !== "string" || THEME_IDS.indexOf(obj.theme) === -1) {
      errors.push("theme moet een van de 9 geldige thema-slugs zijn.");
    }

    if (!isPlainObject(obj.scores)) {
      errors.push("scores moet een JSON-object zijn.");
    } else {
      const scoreKeys = Object.keys(obj.scores);
      for (let i = 0; i < DRIVER_IDS.length; i++) {
        const drv = DRIVER_IDS[i];
        if (!Object.prototype.hasOwnProperty.call(obj.scores, drv)) {
          errors.push("Ontbrekende driver-score: scores." + drv);
        } else {
          const val = obj.scores[drv];
          if (!Number.isInteger(val) || val < -2 || val > 2) {
            errors.push("scores." + drv + " moet een geheel getal zijn tussen -2 en 2.");
          }
        }
      }
      for (let i = 0; i < scoreKeys.length; i++) {
        if (DRIVER_IDS.indexOf(scoreKeys[i]) === -1) {
          errors.push("Onbekende driver-sleutel niet toegestaan: scores." + scoreKeys[i]);
        }
      }
    }

    if (typeof obj.rationale !== "string" || obj.rationale.trim().length === 0) {
      errors.push("rationale moet een niet-lege string zijn.");
    }

    return { valid: errors.length === 0, errors: errors };
  }

  return {
    THEMES: THEMES,
    THEME_IDS: THEME_IDS,
    DRIVER_IDS: DRIVER_IDS,
    SOURCE_WEIGHTS: SOURCE_WEIGHTS,
    SOURCE_LABELS: SOURCE_LABELS,
    normalizeSourceCategory: normalizeSourceCategory,
    LLM_CLASSIFICATION_SCHEMA: LLM_CLASSIFICATION_SCHEMA,
    validateClassificationRun: validateClassificationRun
  };
});
