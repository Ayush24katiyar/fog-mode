# Fog Mode — web-next

The Fog Mode frontend: a Next.js 16 App Router site exported as static HTML, CSS and JS to `out/` and hosted on
AWS Amplify Hosting. Users enter two trains, the change station and dates, and get a live connection verdict from
the Fog Mode FastAPI backend (RailRadar live running status, Open-Meteo fog, measured platform-change fixture).

## Product

- `/` — landing page with the real connection form (`#check`), verdict signals, honesty notes, FAQ and
  structured data.
- `/trip/` — live result UI: verdict card, be-on-platform-by time, next trains you can catch, sources and age,
  "why this call", history, polling, in-page escalation alerts and saved trips. With no `RAILRADAR_KEY` on the
  server it shows the friendly "Live data isn't connected yet" card.
- `/how-it-works/` — the method, exact thresholds, staleness rule, fog prior, platform fixture, limits and credits.
- 404 — not-found page linking home and `/how-it-works/`.

No sign-in, no accounts and no server-side storage: a trip lives in its query string and optional saved trips stay
in the browser under `localStorage` key `fogmode:trips`.

## Stack

- Next.js 16 (`output: "export"`, `trailingSlash: true`, images unoptimized)
- React 19, TypeScript strict
- Plain CSS in `app/globals.css` (dark "winter-night" tokens, Space Grotesk + Inter via `next/font`)
- Three.js fog backdrop in the hero, lazy-imported in `components/night/FogScene.tsx`
- No Tailwind, no UI kit

## Run it

```powershell
cd web-next
npm install
$env:NEXT_PUBLIC_SITE_URL = "http://localhost:3000"
$env:NEXT_PUBLIC_API_BASE = "http://127.0.0.1:8000"
npm run dev        # http://localhost:3000
npm run typecheck  # tsc --noEmit
npm run build      # static export -> out/
npm run check:seo  # verifies out/ against NEXT_PUBLIC_SITE_URL
```

Regenerate the station autocomplete list (needs network access; output is committed):

```powershell
node scripts/gen-stations.mjs   # fetches DataMeet railways stations -> public/stations.json
```

## Environment

Both variables are `NEXT_PUBLIC_*` and inlined at build time; rebuild after changing them. See `.env.example`.

| Variable | Default | Live build value | Meaning |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_SITE_URL` | `https://fogmode.example` | `https://main.d23lc6q4s9bb9q.amplifyapp.com` | Public origin (no trailing slash) for canonical URLs, Open Graph, `sitemap.xml`, `robots.txt` and JSON-LD. Run `check:seo` with the same value. |
| `NEXT_PUBLIC_API_BASE` | empty | `https://6307ftzft1.execute-api.ap-south-1.amazonaws.com` | Base URL of the Fog Mode API (API Gateway HTTP API), no trailing slash. Empty means same-origin `/api/*`. |

## Deploy on AWS Amplify Hosting

Live app: **fog-mode-web** (Amplify app id `d23lc6q4s9bb9q`), branch `main`,
<https://main.d23lc6q4s9bb9q.amplifyapp.com/>. Deployments are manual zip uploads of the static export:

```powershell
cd web-next
npm install
$env:NEXT_PUBLIC_SITE_URL = "https://main.d23lc6q4s9bb9q.amplifyapp.com"
$env:NEXT_PUBLIC_API_BASE = "https://6307ftzft1.execute-api.ap-south-1.amazonaws.com"
npm run build

$zip = Join-Path $env:TEMP "fog-mode-web.zip"
if (Test-Path $zip) { Remove-Item $zip }
Compress-Archive -Path out\* -DestinationPath $zip

$job = aws amplify create-deployment --app-id d23lc6q4s9bb9q --branch-name main --region ap-south-1 | ConvertFrom-Json
Invoke-WebRequest -Method Put -Uri $job.zipUploadUrl -InFile $zip -ContentType application/zip
aws amplify start-deployment --app-id d23lc6q4s9bb9q --branch-name main --job-id $job.jobId --region ap-south-1
```

Zip the contents of `out/` (so `index.html` is at the zip root). The export is static; no Next.js server is
required. Exact infra commands and account notes are in [../infra/README.md](../infra/README.md).

## Files

```
app/
  layout.tsx            metadata, viewport, dark theme, header + footer shell
  page.tsx              / landing (hero, form, signals, honesty, trips, FAQ, JSON-LD)
  trip/page.tsx         /trip/ shell (noindex) that mounts TripApp
  how-it-works/page.tsx method + honesty article
  not-found.tsx         404
  sitemap.ts, robots.ts, manifest.ts
  globals.css           night design system + page styles
components/
  SiteHeader.tsx, SiteFooter.tsx, JsonLd.tsx
  night/FogScene.tsx    Three.js hero backdrop (async chunk)
  landing/              CheckConnectionForm, StationAutocomplete, RecentTrips
  trip/                 TripApp, VerdictCard, TripPanels, RouteHero, StateGlyph
lib/
  site.ts, seo.ts, content.ts, types.ts, format.ts
  api/client.ts         fetch client for the Fog Mode API
  api/errors.ts         API/unavailable error types
public/
  og.png, icon.svg, stations.json
scripts/
  check-seo.mjs         dependency-free export verifier
  gen-stations.mjs      regenerates public/stations.json
```
