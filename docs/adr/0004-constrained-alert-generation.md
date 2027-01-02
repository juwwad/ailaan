# ADR 0004 — Constrained alert-generation interface

**Status:** accepted (Phase 2); not wired into the UI
**Context:** the roadmap allows a model to phrase a flood warning, but a model
that could pick a risk level, invent a number or write an evacuation order would
break the data-honesty contract the app is built around.

## Decision
`lib/alertDraft.js` is the only place wording may be generated.

- **The model writes wording only.** A request carries the risk, severity,
  district facts and guidance ids from the deterministic core. The reply
  contract is exactly `{ en, ps, roman }`; there is no severity, risk, action or
  numeric field, so there is nothing for a model to set.
- **No risk, no draft.** `buildDraftRequest()` refuses an assessment whose risk
  is null (stale, missing or unknown data) and an unknown district. Wording is
  never generated for a warning the deterministic core did not make.
- **Strict schema, no repair.** A non-JSON reply, a fenced block, a missing
  language, a non-string or empty value, a control character, over-long text or
  any extra key is a rejected response. A partly valid draft is not a draft.
- **The settled fields come from the input.** `generateAlertDraft()` returns the
  request's `risk` and `severity`; the model's text cannot change them.
- **A failure is a failure.** A provider error yields no draft, so callers fall
  back to the template alert rather than showing invented wording.
- **No network here.** The provider is injected (`complete(prompt, request)`);
  tests use recorded replies in `test/fixtures/alert-drafts.json`.

## Human gate
A provider and model must be chosen and reviewed before this runs anywhere
operational, and the Pashto / Roman Pashto wording needs native review (#196).
The generated text is not claims-checked yet — that is #187, and until it lands
no draft may reach a user.

## Consequences
- The interface is testable offline, and the schema is the safety boundary.
- The draft is a `lib/` module only: no route, component or speech path imports
  it, so nothing shown or spoken changes.
