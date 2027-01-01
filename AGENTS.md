<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:ailaan-project-memory -->

# Ailaan — project memory

Civic flood-alert app for KPK (Pakistan). Goal: accessible to non-literate
users (color + icon + audio), real flood warnings, honest about data quality.

## Stack & setup
- Next.js 16.4.5 (App Router, Turbopack), React, Tailwind v4, `geist`,
  `lucide-react`. The tracked app's API lives in Route Handlers; keep one
  canonical flood-status contract. Add Express only for a clear ingestion or
  persistence role, not as a duplicate incompatible status API.
- **Package manager: npm** (decided with Jawad); `packageManager: npm@11.19.1`.
- Root `package.json` has `"type": "module"` so ESM sources load under
  `node --test`. Run `npm test` for the current test count — do not trust a
  number written here, it drifts.
- Commands: `npm run dev` / `build` / `start` / `lint` / `test`.

## Architecture
- `app/api/flood-status/route.js` — POST handler: validate district →
  rate-limit (per IP) → cached live fetch → labeled simulated fallback.
  Generic client errors only (no upstream internals).
- `lib/districts.js` — district centroids, bounding boxes, `isValidDistrict`
  (uses `Object.hasOwn`). 5 districts: nowshera, charsadda, peshawar, swat,
  mardan.
- `lib/liveStatusResolver.js` — `createLiveFetcher` (wrapped by
  `unstable_cache`; owns the #137 backoff bookkeeping) and
  `createResolveStatus` (request path + labelled fallback).
- `lib/floodStatus.js` — Google Flood Forecasting client, `severityToRisk`,
  `RISK_TO_SEVERITY`, `simulatedStatus`.
- `lib/rateLimit.js` — Upstash Redis REST limiter; in-memory per-instance
  fallback; fails open. `clientKeyFromHeaders` prefers the platform-set
  `x-real-ip`, else counts `TRUSTED_PROXY_HOPS` entries back from the right of
  `x-forwarded-for` (never the client-supplied left-most entry).
- `components/Hero.js` — all client UI: district chips, language
  toggle, TTS `speak()`, `handleSubscribe`; alert wording lives in
  `lib/alerts.js` (`buildAlert()`).
- `lib/assess.js` / `lib/ruleset.js` / `lib/conflictPolicy.js` — deterministic
  assessment: `assess()` picks a representative reading under the versioned
  (unapproved) ruleset, `resolveConflict()` applies most-severe-wins.
- `lib/goldenSet.js` + `test/fixtures/golden/assess-cases.json` — versioned
  golden assessment set. Bump the set's version when a case changes.
- `lib/sourceHealth.js` — per-source last success / last failure / fallback
  counts over a window. Observability only: it never affects risk.

## Data-honesty contract (critical)
Responses carry `source` (`"google-flood-forecasting"` | `"simulated"`) and
`simulated: true`. For a flood-warning product, never present simulated or
stale values as a live warning. This is the theme of #4, #9, #17 and #74.

## Portfolio direction (planned, not yet implemented)
- Evolve Ailaan beyond a request-time API wrapper with scheduled ingestion,
  source provenance, and explicit `issuedAt` / `fetchedAt` freshness.
- Keep risk thresholds and permitted actions deterministic, auditable, and
  based on approved data. An LLM may generate constrained multilingual wording
  from validated fields and retrieved official guidance; it must not set
  severity, invent numbers, or invent evacuation instructions.
- Build real, versioned evaluations for stale, missing, and conflicting data,
  schema validity, unsupported claims, and English / Pashto / Roman Pashto
  quality. Report measured results, not guarantees.
- Pilot in shadow mode with human or agency review before public delivery.
  WhatsApp/SMS delivery and claims of operational readiness are not implemented
  until the relevant data access, approvals, and tests exist.
- Keep the README, GitHub metadata, and portfolio claims explicit about what is
  shipped versus planned. Do not describe the current prototype as an official
  or dependable emergency-warning service.

## Deployment
Vercel. All env vars server-side — never `NEXT_PUBLIC_`. Uses
`GOOGLE_FLOOD_API_KEY`, `FLOOD_CACHE_SECONDS`, `UPSTREAM_TIMEOUT_MS`,
`UPSTASH_REDIS_REST_URL`/`TOKEN`, `RATE_LIMIT_MAX`, `GOOGLE_FLOOD_BASE_URL`
(see `.env.example`). See "Production caveats" below.

## Production caveats (#18)
- **Rate limiting:** `UPSTASH_REDIS_REST_URL`/`TOKEN` are **required in
  production** — the in-memory fallback is per-instance and ineffective on
  serverless. Verify with >`RATE_LIMIT_MAX` requests in a minute → expect `429`.
- **Vercel plan:** Hobby is **non-commercial** only. Move to Pro if Ailaan ever
  becomes commercial (payment/ads). Hobby caps function duration ~10 s.

## Workflow notes
- Use `gh` for GitHub operations when authenticated; verify current access,
  repository settings, and issue/PR state rather than relying on old session
  notes.
- Never put tokens in repository files, remote URLs, shell history, or logs.

## Work plan
The original ordered plan (#2, #3, #15, #17, #5, #6, #10, #11, #8, #14, #18) is
**complete** — all of those issues are closed and merged (PRs #16–#29). Keep
Hero.js edits serialized: it is one large client component.

Do not keep a backlog list here — it goes stale within days. Query the API for
the current one: `GET /repos/juwwad/ailaan/issues?state=open`, and check open
PRs before picking work, since most open issues already have a PR in flight.
#47 is the rolling Daily SDLC log issue, not work to implement.

## OpenHands and agent workflow
- Daily agent runs may inspect, test, and propose changes, but must not
  auto-deploy or send real alerts.
- Require human review for changes to data providers, freshness limits, risk
  rules, alert prompts/actions, or delivery channels. Use fixtures in agent
  tests; do not expose production credentials to agents.
- Keep concurrent edits to `components/Hero.js` serialized.
- The local `/backend` Express experiment is not the supported API and remains
  git-ignored. Do not wire it into the UI unless it has a clear ingestion or
  persistence role, the canonical response contract, and tests.

<!-- END:ailaan-project-memory -->
