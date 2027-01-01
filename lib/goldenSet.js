// Golden assessment set (#185).
//
// A fixed, versioned set of inputs paired with the assessment each must
// produce. This is the regression floor for lib/assess.js: if a golden case
// starts failing, the assessment changed and someone must decide whether that
// was intended and bump the set's version.
//
// The runner takes the cases as plain data instead of reading a file, so the
// same set can be driven by `node --test` today and by the Phase 2 eval harness
// later. `GOLDEN_SET_FILE` is the one path both read.

import { assess } from "./assess.js";
import { createObservation } from "./observation.js";

/** Repo-relative path to the versioned dataset. */
export const GOLDEN_SET_FILE = "test/fixtures/golden/assess-cases.json";

/** The assessment fields a case's `expect` block may assert. */
const EXPECTED_FIELDS = ["risk", "severity", "freshness", "conflict", "rejected"];

/**
 * Turn a case's raw observation specs into observations.
 *
 * A spec that cannot be built (wrong shape, missing source, unparseable time)
 * is counted as rejected and dropped, exactly as ingestion would drop it. It is
 * never coerced into a reading: a payload we cannot read is not evidence of
 * anything, so it must not become an all-clear.
 *
 * @returns {{observations: Array, rejected: number}}
 */
export function buildObservations(rawSpecs = []) {
  const observations = [];
  let rejected = 0;
  for (const spec of Array.isArray(rawSpecs) ? rawSpecs : []) {
    if (!spec || typeof spec !== "object" || Array.isArray(spec)) {
      rejected += 1;
      continue;
    }
    try {
      observations.push(createObservation(spec));
    } catch {
      rejected += 1;
    }
  }
  return { observations, rejected };
}

/** Run one golden case and return the assessment it produced. */
export function runGoldenCase(caseSpec = {}) {
  const now = Date.parse(caseSpec.now);
  if (Number.isNaN(now)) {
    throw new TypeError(`golden case ${caseSpec.id ?? "(no id)"} needs a valid now`);
  }
  const { observations, rejected } = buildObservations(caseSpec.observations);
  const assessment = assess({
    district: caseSpec.district,
    observations,
    previousAssessment: caseSpec.previousAssessment ?? null,
    now,
  });
  return { id: caseSpec.id ?? null, rejected, assessment };
}

/**
 * Compare one golden case against its `expect` block.
 *
 * Only the fields the case declares are compared, so a case can assert the one
 * behaviour it exists to pin down without restating the whole assessment.
 */
export function checkGoldenCase(caseSpec = {}) {
  const { id, rejected, assessment } = runGoldenCase(caseSpec);
  const expected = caseSpec.expect ?? {};
  const actual = {
    risk: assessment.risk,
    severity: assessment.severity,
    freshness: assessment.freshness,
    conflict: assessment.conflict,
    rejected,
  };
  const mismatches = EXPECTED_FIELDS.filter(
    (field) => Object.hasOwn(expected, field) && expected[field] !== actual[field],
  ).map((field) => ({ field, expected: expected[field], actual: actual[field] }));
  return { id, ok: mismatches.length === 0, mismatches, actual };
}

/** Run a whole golden set and report per-case results. */
export function runGoldenSet(set = {}) {
  const cases = Array.isArray(set.cases) ? set.cases : [];
  const results = cases.map(checkGoldenCase);
  const failed = results.filter((result) => !result.ok);
  return {
    version: set.version ?? null,
    total: results.length,
    passed: results.length - failed.length,
    failed: failed.length,
    results,
  };
}

/**
 * Check the dataset itself before trusting its verdicts: it must be versioned,
 * non-empty, and free of duplicate ids, so a stale or half-edited set fails
 * loudly instead of quietly reporting fewer cases.
 */
export function validateGoldenSet(set = {}) {
  const errors = [];
  if (typeof set.version !== "string" || !set.version) {
    errors.push("version is required");
  }
  if (!Array.isArray(set.cases) || set.cases.length === 0) {
    errors.push("cases must be a non-empty array");
    return { ok: false, errors };
  }
  const seen = new Set();
  set.cases.forEach((caseSpec, index) => {
    const id = caseSpec?.id;
    if (typeof id !== "string" || !id) {
      errors.push(`cases[${index}] needs an id`);
    } else if (seen.has(id)) {
      errors.push(`duplicate case id ${id}`);
    } else {
      seen.add(id);
    }
    if (Number.isNaN(Date.parse(caseSpec?.now))) {
      errors.push(`cases[${index}] needs a valid now`);
    }
    if (!caseSpec?.expect || typeof caseSpec.expect !== "object") {
      errors.push(`cases[${index}] needs an expect block`);
    }
  });
  return { ok: errors.length === 0, errors };
}
