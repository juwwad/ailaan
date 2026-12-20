# Ailaan — Flood-Alert Prototype for Khyber Pakhtunkhwa

Ailaan is an accessible civic-tech prototype exploring how flood information
could be presented to people in Khyber Pakhtunkhwa in English, Pashto, and Roman
Pashto. It is also being developed as an AI Engineering portfolio project,
with an emphasis on data provenance, deterministic safety rules, constrained
language generation, and measurable evaluations.

> **Current status:** this is a prototype, not an official or dependable
> emergency-warning service. Google Flood Forecasting data can be old even when
> the API request succeeds. The app marks stale readings and does not present
> them as current.

## What works today
- A Next.js App Router interface with district selection, accessible text,
  language switching, and browser text-to-speech.
- `POST /api/flood-status` requests Google Flood Forecasting data for five
  districts and normalizes its severity. The UI distinguishes live, stale,
  simulated, and unavailable states.
- A stale live reading is shown as a **previous reading** with its issue time
  in Pakistan time, alongside a prominent out-of-date notice. It remains
  neutral and is not spoken as a current flood status.
- If live data is unavailable, the route returns clearly labeled simulated
  sample data. Sample data must never be treated as a real warning.
- The WhatsApp form is a demo only: it validates a number and shows a
  confirmation, but does not send or store anything.

## Not implemented yet
- An NDMA, PDMA, or provincial irrigation data integration, or a guaranteed
  freshness level for the current Google feed.
- Scheduled ingestion, persistent storage of source readings, or a
  source-health dashboard.
- LLM-generated alerts, RAG, or a validated multilingual alert-generation
  pipeline.
- WhatsApp/SMS delivery, an agency pilot, or approval for operational alerts.

Do not use this prototype as the sole source for emergency decisions. Check
official channels. A successful HTTP response does not mean the underlying
flood reading is current.

## AI Engineering direction

These are planned capabilities, not claims about the current implementation:

1. Add scheduled provider ingestion with source provenance and separate
   `issuedAt` and `fetchedAt` timestamps. Evaluate authoritative local data
   access before relying on a single upstream provider.
2. Define a canonical alert schema. Keep severity thresholds and permitted
   actions deterministic, auditable, and grounded in approved data.
3. If an LLM is added, constrain it to multilingual wording from validated
   fields and retrieved official guidance. It must not choose severity, invent
   numbers, or create evacuation instructions.
4. Build versioned evaluations for stale, missing, and conflicting inputs,
   schema validity, unsupported claims, and English / Pashto / Roman Pashto
   clarity. Publish measured results rather than guarantees.
5. Start any pilot in shadow mode with human or agency review. Do not send
   public alerts until data access, operational approvals, and safety checks are
   in place.

The existing API is implemented as a Next.js Route Handler. Add a separate
service such as Express only if it has a clear role, such as scheduled
ingestion or persistent data processing.

## Stack and key files
- Next.js App Router, React, Tailwind CSS v4, Geist, and `lucide-react`.
- `app/api/flood-status/route.js` — request validation, rate limiting, and
  response handling.
- `lib/liveStatusResolver.js` — cached live lookup and labeled fallback.
- `lib/floodStatus.js` — Google client, severity normalization, and simulated
  sample values.
- `lib/alerts.js` — localized alert copy, freshness handling, and presentation
  helpers. It does not choose flood risk thresholds.
- `components/Hero.js` — district picker, alert card, language controls, and
  text-to-speech.

## Flood status API
`app/api/flood-status/route.js` is the tracked application's Next.js Route
Handler. It validates the district, applies rate limiting, caches successful
live results, and returns simulated data (flagged
`source: "simulated"`) when Google has no data.

### `POST /api/flood-status`
```json
{ "district": "nowshera", "coordinates": [] }
```
`district` must be one of `nowshera`, `charsadda`, `peshawar`, `swat`, `mardan`.
`coordinates` is accepted for backwards compatibility and ignored.

Every response carries `district`, `risk` (`high`, `medium`, `low`, or `null`
when the upstream severity is unrecognised), `severity`, `gaugeLocation`,
`issuedTime`, `forecastTrend`, `hasInundationMap` and `source`.

A live response sets `source: "google-flood-forecasting"`. A simulated response
sets `source: "simulated"`, `simulated: true`, and an illustrative `discharge`
(cusecs); it never carries a live `issuedTime`.

`source` and `simulated` are two independent labels and **either one saying
"not live" wins** — `lib/alerts.js:dataTier()` treats `simulated: true` as
decisive on its own, so a reading labelled simulated in one field is never
spoken as a live warning on the strength of the other. The UI must label
simulated responses rather than present them as a real warning. A live reading
whose `issuedTime` is missing, unparseable, or older than `MAX_READING_AGE_MS`
(`lib/alerts.js`, 6 h) is treated as `stale`. The last known risk and issue time
are shown only as a previous reading with an out-of-date warning; stale risk is
neutral and is never spoken as current (#74).

Errors: `400` unknown/missing district or malformed JSON, `413` request body
larger than 8 KB (the only field read is `district`, so anything bigger is not a
real request), `429` rate limited.

## Configuration
Copy `.env.example` to `.env.local` for local development. Except for
`NEXT_PUBLIC_SITE_URL`, all variables are **server-side**; never prefix the
others with `NEXT_PUBLIC_`.

| Variable | Purpose |
| --- | --- |
| `GOOGLE_FLOOD_API_KEY` | Enables live data. Restrict the key to the Flood Forecasting API in Google Cloud. |
| `FLOOD_CACHE_SECONDS` | Cache TTL for live results (default 300). Caching is what keeps Google usage low. |
| `FLOOD_FAILURE_CACHE_SECONDS` | How long a district backs off upstream after a failed live fetch (default 30). Stops an outage from making every request retry Google; the response stays the labelled simulated fallback. |
| `UPSTREAM_TIMEOUT_MS` | Google request timeout (default 10000). |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | Distributed rate limiting. Without these the limiter is in-memory and per-instance. |
| `RATE_LIMIT_MAX` | Requests per IP per minute (default 30). |
| `UPSTASH_TIMEOUT_MS` | Timeout for the Upstash REST call (default 1500). Past it the limiter falls back to the per-instance store instead of stalling the request. |
| `TRUSTED_PROXY_HOPS` | Number of trusted proxies appending to `x-forwarded-for` (default 1). The rate-limit key is taken this many entries from the right; the client-supplied left-most entry is never trusted. Only used off Vercel. |
| `VERCEL` | Set by Vercel itself (do not set it manually). When present, the limiter trusts `x-real-ip`, which Vercel sets to the true client and overwrites on every request. On any other host `x-real-ip` is attacker-controlled and is ignored. |
| `GOOGLE_FLOOD_BASE_URL` | Optional upstream override for staging/tests. |
| `NEXT_PUBLIC_SITE_URL` | Optional. Canonical origin for `metadataBase`, `robots.txt` and `sitemap.xml` (e.g. `https://ailaan.pk`). Falls back to `VERCEL_PROJECT_PRODUCTION_URL` on Vercel. |

## Deploying to Vercel
1. Import the repo. Vercel detects Next.js; no build config needed.
2. Add the environment variables above under **Settings → Environment Variables**.
   Set `UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN` — they are required in
   production, not optional (see below).
3. Optionally add Vercel Firewall / WAF rate-limit rules as a second layer.

## Production caveats

Two things behave differently in production than in local development.

### Rate limiting needs Upstash in production

`lib/rateLimit.js` falls back to an in-memory counter when the Upstash variables
are unset. That fallback is fine locally, but on serverless it is **not real
protection**: every function instance has its own memory, so the effective limit
becomes `RATE_LIMIT_MAX × the number of warm instances`. This endpoint spends
Google API quota, so `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` are
**required in production**, not recommended.

To confirm the distributed limiter is active after a deploy, send more than
`RATE_LIMIT_MAX` requests within a minute and check for `429`:

```bash
for i in $(seq 1 40); do
  curl -s -o /dev/null -w "%{http_code} " -X POST https://<your-domain>/api/flood-status \
    -H "Content-Type: application/json" -d '{"district":"nowshera"}'
done; echo
```

A Vercel Firewall / WAF rate-limit rule on `/api/flood-status` is worth adding as
a second layer so abuse is blocked before it reaches the function.

### Vercel plan

The project runs on the **Hobby** plan, which is licensed for **non-commercial
use only**. If Ailaan ever takes payment, runs ads, or is otherwise commercial,
the project must move to **Pro**. Hobby also has a lower function-duration cap
(~10 s default); the upstream timeout is `UPSTREAM_TIMEOUT_MS` (default 10 s).

## Run it
```bash
npm install
npm run dev
```


## Build
```bash
npm run build && npm start
```

## License

[MIT](LICENSE) © Jawad Ahmad

