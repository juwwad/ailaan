// Constrained alert-generation interface (#186).
//
// A model may write wording and nothing else. The risk, the severity and every
// fact a warning may state are decided by the deterministic core (lib/assess.js)
// and passed in read-only; the model's only job is to phrase that same material
// in English, Pashto and Roman Pashto. Its reply is re-parsed as strict JSON
// with an exact key set, so a response that picks a risk, drops a language or
// adds a field is rejected outright instead of reaching a user.
//
// This module makes no network call and holds no provider credentials: a caller
// supplies the adapter. Nothing in the UI imports it yet — the draft is not a
// shown or spoken warning.
//
// TODO(#187): the wording itself is not claims-checked here. Numbers, places and
// times a model invents are caught by lib/claimsCheck.js, not by this schema.

import { DISTRICT_CONTENT, districtName, RISK_META } from "./alerts.js";

/** The three languages a draft must cover. */
export const DRAFT_LANGUAGES = Object.freeze(["en", "ps", "roman"]);

/**
 * The complete field set of a draft. There is deliberately no severity, risk,
 * action or numeric field, so a model cannot set one: anything outside these
 * keys is a rejected response, not an accepted extra.
 */
export const DRAFT_FIELDS = DRAFT_LANGUAGES;

/** Upper bound on one language's wording, in characters. */
export const MAX_DRAFT_CHARS = 400;

// C0 controls and DEL. A draft is one line for the card and the speech path.
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/**
 * Build the model request from an assessment.
 *
 * Returns `{ ok: false, errors }` instead of a request when it cannot be built
 * honestly — an unknown district, or an assessment with no risk (stale, missing
 * or unknown data). There is nothing to warn about in those states, so no
 * wording is generated for them; a model must never be asked to phrase a
 * warning the deterministic core did not make.
 *
 * @param {object} input
 * @param {object} input.assessment result of `assess()` (lib/assess.js)
 * @param {string[]} [input.guidanceIds] ids of retrieved official guidance
 * @returns {{ok: boolean, errors: string[], request: object|null}}
 */
export function buildDraftRequest({ assessment, guidanceIds = [] } = {}) {
  const errors = [];
  if (!isPlainObject(assessment)) {
    return { ok: false, errors: ["assessment is not an object"], request: null };
  }

  const district = assessment.district;
  if (typeof district !== "string" || !Object.hasOwn(DISTRICT_CONTENT, district)) {
    errors.push("assessment district is not a known district");
  }
  // hasOwn, not indexing: an inherited key ("constructor") would otherwise pass
  // as a known risk and get a warning drafted for data nobody assessed.
  if (!Object.hasOwn(RISK_META, assessment.risk)) {
    errors.push("assessment carries no risk; there is nothing to warn about");
  }
  if (
    !Array.isArray(guidanceIds) ||
    guidanceIds.some((id) => typeof id !== "string" || !id)
  ) {
    errors.push("guidanceIds must be an array of non-empty strings");
  }
  if (errors.length > 0) return { ok: false, errors, request: null };

  const content = DISTRICT_CONTENT[district];
  const facts = { name: districtName(district) };
  for (const field of ["river", "landmark", "window"]) {
    if (typeof content[field] === "string" && content[field]) facts[field] = content[field];
  }

  return {
    ok: true,
    errors: [],
    request: Object.freeze({
      district,
      risk: assessment.risk,
      severity: assessment.severity ?? null,
      freshness: assessment.freshness ?? null,
      rulesetVersion: assessment.rulesetVersion ?? null,
      facts: Object.freeze(facts),
      guidanceIds: Object.freeze([...guidanceIds]),
      languages: DRAFT_FIELDS,
    }),
  };
}

/** Instructions the provider is given. Built here so it is auditable, not by the model. */
export function draftPrompt(request) {
  const factLines = Object.entries(request?.facts ?? {})
    .map(([key, value]) => `- ${key}: ${value}`)
    .join("\n");
  const languages = DRAFT_FIELDS.join(", ");
  return [
    "Write one short flood-alert sentence, in each of these languages: " + languages + ".",
    "Use only these facts:",
    factLines,
    `The risk level is ${request?.risk ?? "unset"}; do not state any other risk level.`,
    request?.guidanceIds?.length
      ? `You may only quote guidance with these ids: ${request.guidanceIds.join(", ")}.`
      : "You may not quote any guidance.",
    "Do not add numbers, times, places or evacuation instructions that are not listed above.",
    `Reply with strict JSON only, no prose and no markdown: {"${DRAFT_LANGUAGES.join('":"')}":"..."} — ` +
      "every value is a single line, at most " +
      `${MAX_DRAFT_CHARS} characters.`,
  ].join("\n");
}

/**
 * Parse and schema-check one provider reply.
 *
 * Strict on purpose: non-JSON, a fenced block, a missing language, an empty
 * value, a non-string value, a control character or any extra key (such as
 * "risk" or "severity") is a violation. Nothing is repaired or coerced — a
 * partly valid draft is not a draft.
 *
 * @returns {{ok: boolean, errors: string[], draft: object|null}}
 */
export function parseDraftResponse(raw) {
  let value = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      return { ok: false, errors: ["response is not valid JSON"], draft: null };
    }
  }
  if (!isPlainObject(value)) {
    return { ok: false, errors: ["response is not a JSON object"], draft: null };
  }

  const errors = [];
  for (const key of Object.keys(value)) {
    if (!DRAFT_FIELDS.includes(key)) errors.push(`unexpected field "${key}"`);
  }

  const draft = {};
  for (const language of DRAFT_FIELDS) {
    if (!Object.hasOwn(value, language)) {
      errors.push(`missing language "${language}"`);
      continue;
    }
    const text = value[language];
    if (typeof text !== "string") {
      errors.push(`"${language}" is not a string`);
      continue;
    }
    const trimmed = text.trim();
    if (!trimmed) errors.push(`"${language}" is empty`);
    else if (trimmed.length > MAX_DRAFT_CHARS) {
      errors.push(`"${language}" is longer than ${MAX_DRAFT_CHARS} characters`);
    } else if (CONTROL_CHARS.test(trimmed)) {
      errors.push(`"${language}" contains a control character`);
    } else {
      draft[language] = trimmed;
    }
  }

  if (errors.length > 0) return { ok: false, errors, draft: null };
  return { ok: true, errors: [], draft: Object.freeze(draft) };
}

/**
 * Ask a provider for wording and accept it only if it satisfies the schema.
 *
 * The returned `risk`, `severity` and `district` are copied from the request,
 * never from the reply: the model's text cannot change what the assessment
 * decided. A provider failure yields no draft — there is no path here that
 * invents wording when generation fails, so a caller must fall back to the
 * template alert.
 *
 * @param {object} input
 * @param {object} input.request result of `buildDraftRequest()`
 * @param {{name?: string, complete: (prompt: string, request: object) => any}} input.provider
 * @returns {Promise<{ok: boolean, errors: string[], draft: object|null, risk: string|null, severity: string|null}>}
 */
export async function generateAlertDraft({ request, provider } = {}) {
  if (!isPlainObject(request) || typeof request.risk !== "string") {
    return {
      ok: false,
      errors: ["a built draft request is required"],
      draft: null,
      risk: null,
      severity: null,
    };
  }
  if (!provider || typeof provider.complete !== "function") {
    throw new TypeError("provider must implement complete(prompt, request)");
  }

  const settled = { risk: request.risk, severity: request.severity ?? null };
  let reply;
  try {
    reply = await provider.complete(draftPrompt(request), request);
  } catch {
    // Deliberately no error detail: a provider's message is not ours to surface.
    return { ok: false, errors: ["provider call failed"], draft: null, ...settled };
  }

  const { ok, errors, draft } = parseDraftResponse(reply);
  return { ok, errors, draft, ...settled };
}

/**
 * Reference adapter for recorded provider replies, used by tests and fixtures.
 *
 * A real adapter for a live model implements the same `complete(prompt,
 * request)` shape in its own module; keeping it out of this file is what lets
 * this module be tested with the network disabled.
 */
export function createRecordedProvider(name, replies = []) {
  const queue = [...replies];
  return Object.freeze({
    name,
    complete() {
      if (queue.length === 0) throw new Error("no recorded reply left");
      return queue.shift();
    },
  });
}
