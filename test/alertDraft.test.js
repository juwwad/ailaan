import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  DRAFT_FIELDS,
  DRAFT_LANGUAGES,
  MAX_DRAFT_CHARS,
  buildDraftRequest,
  createRecordedProvider,
  draftPrompt,
  generateAlertDraft,
  parseDraftResponse,
} from "../lib/alertDraft.js";
import { assess } from "../lib/assess.js";

const replies = JSON.parse(
  readFileSync(fileURLToPath(new URL("./fixtures/alert-drafts.json", import.meta.url)), "utf8"),
).replies;

const NOW = Date.parse("2026-08-01T06:00:00Z");

function assessmentFor({ severity = "SEVERITY_ALERT", risk, issuedAt = "2026-08-01T05:30:00Z" } = {}) {
  return assess({
    district: "nowshera",
    observations: [
      {
        district: "nowshera",
        source: "google-flood-forecasting",
        severity,
        risk,
        issuedAt,
        fetchedAt: "2026-08-01T05:31:00Z",
      },
    ],
    now: NOW,
  });
}

function requestFor(options) {
  const { ok, errors, request } = buildDraftRequest({ assessment: assessmentFor(options) });
  assert.equal(ok, true, `expected a request, got ${errors.join("; ")}`);
  return request;
}

function provider(name) {
  return createRecordedProvider("recorded", [replies[name]]);
}

test("the draft contract has wording fields only", () => {
  assert.deepEqual(DRAFT_FIELDS, ["en", "ps", "roman"]);
  for (const forbidden of ["risk", "severity", "action", "discharge", "cusecs"]) {
    assert.ok(!DRAFT_FIELDS.includes(forbidden), `${forbidden} must not be a draft field`);
  }
});

test("a request carries the deterministic facts and nothing the model may choose", () => {
  const request = requestFor();
  assert.equal(request.risk, "high");
  assert.equal(request.severity, "SEVERITY_ALERT");
  assert.equal(request.district, "nowshera");
  assert.equal(request.facts.name, "Nowshera");
  assert.equal(request.facts.river, "Kabul River");
  assert.deepEqual(request.languages, ["en", "ps", "roman"]);
  assert.deepEqual(request.guidanceIds, []);
  assert.throws(() => {
    "use strict";
    request.risk = "low";
  }, TypeError);
});

test("no request is built when the assessment carries no risk", () => {
  for (const options of [
    { severity: "SEVERITY_UNKNOWN" },
    { issuedAt: "2026-07-30T06:00:00Z" },
  ]) {
    const { ok, request, errors } = buildDraftRequest({ assessment: assessmentFor(options) });
    assert.equal(ok, false);
    assert.equal(request, null);
    assert.ok(errors.some((error) => error.includes("no risk")), errors.join("; "));
  }
});

test("no request is built for an unknown district or a malformed assessment", () => {
  assert.equal(buildDraftRequest({ assessment: { district: "atlantis", risk: "high" } }).ok, false);
  assert.equal(buildDraftRequest({ assessment: { district: "constructor", risk: "high" } }).ok, false);
  assert.equal(buildDraftRequest({}).ok, false);
  assert.equal(buildDraftRequest({ assessment: { district: "nowshera", risk: "high" }, guidanceIds: [1] }).ok, false);
});

test("the prompt states the facts and forbids inventing more", () => {
  const prompt = draftPrompt({ ...requestFor(), guidanceIds: ["guidance-2026-01"] });
  assert.match(prompt, /Kabul River/);
  assert.match(prompt, /risk level is high/);
  assert.match(prompt, /guidance-2026-01/);
  assert.match(prompt, /Do not add numbers, times, places or evacuation instructions/);
  assert.match(prompt, /strict JSON only/);
});

test("a valid recorded reply becomes a three-language draft", async () => {
  const result = await generateAlertDraft({ request: requestFor(), provider: provider("good") });
  assert.deepEqual(result.errors, []);
  assert.equal(result.ok, true);
  assert.deepEqual(Object.keys(result.draft), ["en", "ps", "roman"]);
  for (const language of DRAFT_LANGUAGES) {
    assert.equal(typeof result.draft[language], "string");
    assert.ok(result.draft[language].length > 0);
  }
  assert.throws(() => {
    "use strict";
    result.draft.en = "rewritten";
  }, TypeError);
});

test("the result's risk and severity come from the assessment, never the reply", async () => {
  const request = requestFor();
  const result = await generateAlertDraft({
    request,
    provider: createRecordedProvider("recorded", [replies["risk-field"]]),
  });
  // The reply adds a "risk" field: rejected, and the settled risk is unchanged.
  assert.equal(result.ok, false);
  assert.equal(result.risk, "high");
  assert.equal(result.severity, "SEVERITY_ALERT");
  assert.equal(result.draft, null);
});

test("a reply that adds fields, including severity, is rejected", () => {
  for (const name of ["extra-field", "risk-field"]) {
    const { ok, errors, draft } = parseDraftResponse(replies[name]);
    assert.equal(ok, false, `${name} should be rejected`);
    assert.equal(draft, null);
    assert.ok(errors.some((error) => error.startsWith("unexpected field")), errors.join("; "));
  }
});

test("out-of-schema replies are rejected", () => {
  const expected = {
    "missing-language": 'missing language "roman"',
    "not-json": "response is not valid JSON",
    "markdown-fenced": "response is not valid JSON",
    "empty-language": '"ps" is empty',
    "number-value": '"ps" is not a string',
    array: "response is not a JSON object",
    "two-lines": '"ps" contains a control character',
  };
  for (const [name, message] of Object.entries(expected)) {
    const { ok, errors, draft } = parseDraftResponse(replies[name]);
    assert.equal(ok, false, `${name} should be rejected`);
    assert.equal(draft, null);
    assert.ok(errors.includes(message), `${name}: ${errors.join("; ")}`);
  }
});

test("over-long wording is rejected and blank values are not trimmed into a draft", () => {
  const long = "a".repeat(MAX_DRAFT_CHARS + 1);
  const { ok, errors } = parseDraftResponse(
    JSON.stringify({ en: long, ps: "ok", roman: "ok" }),
  );
  assert.equal(ok, false);
  assert.ok(errors.includes(`"en" is longer than ${MAX_DRAFT_CHARS} characters`));
  assert.equal(parseDraftResponse(JSON.stringify({ en: "  x  ", ps: "y", roman: "z" })).draft.en, "x");
});

test("a provider failure yields no draft instead of invented wording", async () => {
  const result = await generateAlertDraft({
    request: requestFor(),
    provider: { name: "broken", complete() { throw new Error("upstream 500 for key sk-live"); } },
  });
  assert.equal(result.ok, false);
  assert.equal(result.draft, null);
  assert.deepEqual(result.errors, ["provider call failed"]);
  assert.equal(result.risk, "high");
});

test("an exhausted recorded provider is a failure, not a fallback", async () => {
  const result = await generateAlertDraft({ request: requestFor(), provider: createRecordedProvider("empty") });
  assert.equal(result.ok, false);
  assert.equal(result.draft, null);
});

test("a provider without complete() is a programming error", async () => {
  await assert.rejects(
    generateAlertDraft({ request: requestFor(), provider: { name: "noop" } }),
    TypeError,
  );
  assert.equal((await generateAlertDraft({ provider: provider("good") })).ok, false);
});
