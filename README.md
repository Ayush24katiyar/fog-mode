# Fog Mode

**Will you make your connecting train?** Fog Mode tells you before you sprint — and says honestly when it doesn't know yet.

Fog Mode is a live connection-risk companion for two-leg Indian Railways journeys. Enter both trains, the change
station and the dates, and it turns live running status, platform-change times and winter fog into one verdict:
**SAFE / WATCH / AT_RISK / MISSED / UNKNOWN**, the probability you make it (`pMake`), a 90% worst case (`pLow`),
the time you need to be on the platform by, the next trains you can still catch, and why it made the call.

- Enter both legs — train 1, change station, train 2, with dates. No account, no sign-in.
- Read the verdict — state, `pMake`, `pLow`, be-on-platform-by time, next trains you can catch (marked catchable or
  not, with the time you'd need to reach the platform), source and age of every input, and "why this call".
- Get an in-page heads-up — the open trip page polls and shows an alert when the state escalates.
- Keep trips — recent trips stay in your browser under `localStorage` key `fogmode:trips`; nothing is stored on a server.
- Live data missing — with no `RAILRADAR_KEY` the API returns `503 LIVE_DATA_NOT_CONFIGURED` and the trip page shows a
  friendly "Live data isn't connected yet" card.

## Live

- Site: <https://main.d23lc6q4s9bb9q.amplifyapp.com/>
- API health: <https://6307ftzft1.execute-api.ap-south-1.amazonaws.com/api/health>

The API exposes `GET /api/health`, `GET /api/meta` and `POST /api/assess` at base URL
`https://6307ftzft1.execute-api.ap-south-1.amazonaws.com`.

## How it decides

The full method, exact formulas and limits are on the site at `/how-it-works/`. In short:

- **Slack:** `slack = depEst − arrEst − walk` (seconds); `walk` excludes the 120-second boarding buffer, which is
  added only to next-service catchability (`dep ≥ arrEst + walk + 120 s`) and reach-by (`depEst − 120 s`).
- **Probabilities:** `pMake = Φ(slack / σ)`, `pLow = Φ(slack / σ − 1.28)` (one-sided 90% worst case), where
  `σ = max(60 s, hypot(σ_arr_eff, σ_walk, σ_dep))` and `σ_walk = (p90 − median) / 1.28`. No separate confidence figure.
- **Walk:** same-platform or same-island change is 3 minutes; otherwise it comes from the station's platform count,
  footbridges and step-free access. Fog stretches the walk (up to +50%) and adds `round(25 × fogRisk)` minutes;
  at `fogRisk ≥ 0.30` Fog Mode suggests booking one earlier service.
- **States and hysteresis (in `pLow`):** AT_RISK enters below 0.40 and exits to WATCH only above 0.50; WATCH exits
  to SAFE only above 0.60; the 0.10 gap prevents flapping. `MISSED` when `now ≥ depEst` and `arrEst > depEst`.
  `UNKNOWN` is only for missing or insufficient data.
- **Staleness:** an observation older than 600 s is stale; `σ_arr` becomes
  `σ_stale = min(360 s, hypot(60 s, 0.5 × stalenessSec))`. Stale evidence never raises AT_RISK: raw AT_RISK is
  capped at WATCH (`STALE_CAP_WATCH`) and an existing AT_RISK is held (`STALE_HOLD_AT_RISK`) until fresh evidence.
  A timetable-infeasible plan (for example the last service already gone) may still escalate.
- **Platform layout:** a measured fixture covers 15 stations (platform counts measured, corroborated with
  OpenStreetMap refs; footbridge counts, step-free flags and change minutes inferred). Six alternate stations carry
  platform counts only; any other station falls back to a conservative 12-minute change, labelled guessed.
- **Provenance:** every source is labelled measured, inferred or guessed, with its age. Platform numbers are never
  cached or invented; a tentative `*` platform is not treated as a number.

## Architecture

```
browser
  ├─ static site: Next.js 16 static export on AWS Amplify Hosting
  │    https://main.d23lc6q4s9bb9q.amplifyapp.com/
  └─ POST /api/assess ──► API Gateway HTTP API FogModeLiveHttpApi (id 6307ftzft1)
                           $default stage, $default route → AWS_PROXY (payload v2), throttle burst 50 / rate 25
                                   ▼
                          Lambda fog-mode-live-api (python3.12, arm64, 512 MB, 29 s)
                          app.api.lambda_handler.handler — FastAPI + Mangum
                                   ├─► RailRadar free API (schedules, live status, trains-between)
                                   └─► Open-Meteo (visibility, dew point; airport proxy)

artifacts: S3 s3://fog-mode-artifacts-516885648924/fog-mode-api/lambda.zip
fixtures:  fixtures/ (platform-change, fog-prior, winter-delay-prior) bundled into the Lambda zip;
           the web app carries the station and fog-prior tables in web-next/lib/content.ts
```

- **Frontend:** Next.js 16 static export on AWS Amplify Hosting — app `d23lc6q4s9bb9q` ("fog-mode-web"), branch
  `main`, manual zip deploy of `web-next/out`, built with `NEXT_PUBLIC_SITE_URL=https://main.d23lc6q4s9bb9q.amplifyapp.com`
  and `NEXT_PUBLIC_API_BASE=https://6307ftzft1.execute-api.ap-south-1.amazonaws.com`.
- **Backend:** FastAPI + Pydantic on AWS Lambda `fog-mode-live-api` (`ap-south-1`, python3.12, arm64, 512 MB,
  timeout 29 s, handler `app.api.lambda_handler.handler`, Mangum) behind API Gateway HTTP API `FogModeLiveHttpApi`
  (`$default` stage, auto-deploy, `$default` route to AWS_PROXY integration). Role `fog-mode-api-role` with
  `AWSLambdaBasicExecutionRole`; log group `/aws/lambda/fog-mode-live-api` (7-day retention).
- **Code artifact:** `scripts/build-lambda.ps1` builds `dist-lambda/` (app + fixtures + Linux arm64 wheels); the
  zipped bundle is uploaded to S3 bucket `fog-mode-artifacts-516885648924` under key `fog-mode-api/lambda.zip`.
- **Environment (live):** `RAILRADAR_KEY` (currently empty — add the free key from railradar.in/developers when
  available), `ALLOWED_ORIGINS=https://main.d23lc6q4s9bb9q.amplifyapp.com`, `RAILRADAR_MONTHLY_BUDGET=450`,
  `RAILRADAR_PER_MINUTE_BUDGET=25`, `FOGMODE_ENV=prod`, `EVAL_LOOKAHEAD_MIN=180`. CORS is handled inside the
  FastAPI app, not by API Gateway.
- **No database:** per-trip hysteresis memory, caches and budget counters live in Lambda process memory and reset
  on cold start. The HTTP API is stateless.
- **Data:** RailRadar free API (₹0 plan, 500 requests/month, 30/min; Bearer key starting `rg_`) for schedules, live
  status and trains-between; Open-Meteo (no key) for fog; DataMeet station list bundled at
  `web-next/public/stations.json` (8,958 stations); `fixtures/` holds platform-change, fog-prior and delay-prior.
- **Budget guard and caches:** `RAILRADAR_MONTHLY_BUDGET=450` (below the free-tier 500) and
  `RAILRADAR_PER_MINUTE_BUDGET=25` (below 30/min). Caches: live 240 s, schedule 24 h, between 4 h; identical
  `/api/assess` requests 180 s unless `force: true` is sent.
- **CloudFormation note:** `infra/template.yaml` is a plain CloudFormation reference matching the deployed
  resources. CloudFormation provisioning is currently blocked on this account, so the live resources were created
  with the AWS CLI. See [infra/README.md](infra/README.md).

## Repo layout

```
.
├── app/
│   ├── api/            FastAPI routes, CORS middleware, errors, Lambda handler (Mangum)
│   ├── engine/         pure risk engine (risk, stats, platform, fog, next service, explain, evaluate)
│   ├── adapters/       RailRadar client (budget guard + TTL cache), Open-Meteo fog adapter
│   ├── assess.py       POST /api/assess orchestration, in-process caches and hysteresis memory
│   ├── config.py       env helpers (read at call time)
│   ├── fixtures.py     fixture loader (fixtures/ or FOGMODE_FIXTURES_DIR)
│   ├── schedule.py     date/time parsing and schedule resolution
│   └── main.py         FastAPI app factory
├── fixtures/           platform-change.json, fog-prior.json, winter-delay-prior.json
├── scripts/build-lambda.ps1   builds the arm64 Lambda bundle in dist-lambda/
├── infra/              template.yaml (plain CloudFormation reference) + README.md (resources, deploy commands)
├── web-next/           Next.js 16 static export (landing, /trip/, /how-it-works/, 404)
├── tests/              pytest suite (194 tests)
├── docs/               DATA.md (sources, priors, licences), EDGE-CASES.md (engine edge cases)
└── pyproject.toml      Python 3.12 project (FastAPI, Mangum, Pydantic, httpx)
```

## Local development

Backend (Python 3.12, `uv`):

```powershell
uv sync
# optional: copy .env.example to .env and load it into your shell, or set variables directly
$env:RAILRADAR_KEY = "rg_..."        # free key from https://railradar.in/developers
uv run fastapi dev app/main.py       # http://127.0.0.1:8000
# or: uv run uvicorn app.main:app --reload --port 8000
```

The app reads environment variables at call time (`app/config.py`); `ALLOWED_ORIGINS` defaults to `*` when unset.
Without `RAILRADAR_KEY`, `/api/health` reports `liveConfigured: false` and `/api/assess` returns
`503 LIVE_DATA_NOT_CONFIGURED`.

Frontend (Node + npm):

```powershell
cd web-next
npm install
$env:NEXT_PUBLIC_API_BASE = "http://127.0.0.1:8000"
$env:NEXT_PUBLIC_SITE_URL = "http://localhost:3000"
npm run dev                          # http://localhost:3000
```

## Tests and checks

```powershell
uv run pytest -q                     # 194 passed
uv run ruff check app tests          # All checks passed
cd web-next
npx tsc --noEmit                     # clean
$env:NEXT_PUBLIC_SITE_URL = "https://main.d23lc6q4s9bb9q.amplifyapp.com"
$env:NEXT_PUBLIC_API_BASE = "https://6307ftzft1.execute-api.ap-south-1.amazonaws.com"
npm run build                        # static export to out/
npm run check:seo                    # PASS, 97 checks, 0 failures (use the same NEXT_PUBLIC_SITE_URL)
```

## Deployment

Full commands and account notes are in [infra/README.md](infra/README.md). In brief:

- **API code:** `.\scripts\build-lambda.ps1`, zip the contents of `dist-lambda/`, upload the zip to
  `s3://fog-mode-artifacts-516885648924/fog-mode-api/lambda.zip`, then
  `aws lambda update-function-code --function-name fog-mode-live-api --s3-bucket fog-mode-artifacts-516885648924 --s3-key fog-mode-api/lambda.zip`.
- **API configuration:** set `RAILRADAR_KEY` and the other variables with
  `aws lambda update-function-configuration --function-name fog-mode-live-api --environment "Variables={...}"`;
  the `Variables` map replaces the existing environment, so include every variable.
- **Frontend:** build with the live `NEXT_PUBLIC_SITE_URL` and `NEXT_PUBLIC_API_BASE`, zip the contents of
  `web-next/out/`, and deploy to Amplify app `d23lc6q4s9bb9q` (branch `main`) with `amplify create-deployment`,
  upload the zip to the returned URL, then `amplify start-deployment`.

## Data sources and credits

- **RailRadar** (<https://railradar.in>) — live schedules, running status, platform evidence and trains-between via
  the free API (key required, non-commercial, credited in-app, no bulk redistribution).
- **Open-Meteo** (<https://open-meteo.com>) — hourly visibility, temperature and dew point at the airport proxy
  nearest the change station (CC BY 4.0 data; free API non-commercial).
- **DataMeet railways** station list — codes, names and states for autocomplete (`web-next/public/stations.json`,
  8,958 stations; regenerate with `node scripts/gen-stations.mjs`).
- **Measured platform-change fixture** — 15 stations; platform counts measured from public Wikipedia infoboxes and
  corroborated with OpenStreetMap refs (ODbL 1.0, © OpenStreetMap contributors); footbridge counts, step-free flags
  and change minutes inferred.
- **Fog prior** — IEM ASOS hourly METARs at Delhi (VIDP), Lucknow (VILK), Patna (VEPT) and Amritsar (VIAR),
  Dec 2025–Feb 2026, aggregated by month and IST hour band.
- **Winter delay prior** — `pjay-in/indian-railways-delays` (CC BY 4.0; only 3 winter days sampled). Measured
  context only; not an input to `pMake` or `σ`.

Independent project. Not affiliated with Indian Railways, CRIS, IRCTC or NTES.

Fog Mode is a decision aid, not a guarantee. Data can be late or missing; platforms change; fog constants are
uncalibrated estimates and airport visibility is a proxy for line-side fog. Always check station displays.

Code: MIT.
