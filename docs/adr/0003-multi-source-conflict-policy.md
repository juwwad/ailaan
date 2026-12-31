# ADR 0003 — Multi-source conflict policy

**Status:** accepted as a default (Phase 1); precedence unapproved
**Context:** a district can be covered by more than one source. Google Flood
Forecasting and a PDMA bulletin may disagree, and the app has to answer with
one risk without hiding that the sources disagreed.

## Decision
`lib/conflictPolicy.js` is the single place that resolves disagreement:

- **Most severe wins.** The worst fresh risk reported for the district is the
  risk returned. A milder source can never overwrite a more severe one.
- **The conflict is explicit.** When the sources report more than one known
  risk, the result carries `conflict: true` and a `reason` that says so.
- **Contributors are listed.** `sources` names each source with the risk,
  severity and issue time it reported, worst first, then newest, then source
  name. One source is one voice: several gauges from the same source collapse
  to that source's worst reading.
- **Stale readings are provenance, not a warning.** Only fresh readings (under
  `MAX_READING_AGE_MS`) are contributors. If every reading is stale the result
  is `risk: null` with `freshness: "stale"`.
- **Unknown is not low.** A source with no recognised risk contributes no risk;
  when nothing known is left the result is `risk: null`, never `low`.

The policy object carries `version` and `approved: false`, like the Phase 1
ruleset. It holds no flood thresholds.

## Human gate
PDMA decides precedence when Google and PDMA disagree, and approves the policy
version. Until then the default above applies and every result is a draft.
A native reviewer must also confirm how a bulletin's own level maps to
severity (`lib/ingestPdma.js`).

## Consequences
- Conflict handling is testable without a network, a database or a clock.
- The assessment core (#183) and the golden dataset (#185) can read the
  contributor list instead of re-deriving precedence.
- No caller shows a conflict as an all-clear: the flag is part of the result.
