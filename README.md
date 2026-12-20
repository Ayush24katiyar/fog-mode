# Fog Mode

**A connection-risk companion for Indian Railways winter travel — it warns you before you know, and it tells you when it doesn't know.**

> Status: revamped to Python 3.12 + uv (FastAPI via Mangum on Lambda; Next.js 16 static export on S3 + CloudFront). Engine, fixtures, SAM template and the static site are in place; the service layer (API/adapters/workers) is being completed concurrently. Hackathon deadline: Sun 20 Dec 2026, midnight IST.
> Built for **WeMakeDevs Winter Hacks** (Bharat Builds Tour Event 03, in collaboration with AWS Builder Center).

## The brief

Official idea: *"You're taking two trains home and your first train is running late. Enter both legs of the trip and get a heads-up if your connection is at risk, with the next service you could take. The hard part: deciding when to send an alert when train updates are patchy and the time it takes to change platforms varies."* — Stack: EventBridge, Lambda, DynamoDB, SNS.

Theme: winter and the festive season. Rules: new work built Dec 17–20, must use AWS and show it in the demo, submission = public repo + <=3 min YouTube video + short writeup, no live demo. Judging: idea & impact, built on AWS, design & usability, execution ("one feature that runs beats five that almost do"), demo video.

## The edge, in one line

Everyone else will ship "train late -> you'll miss it". Fog Mode ships **epistemic honesty at the decision boundary**: probability of making the connection with uncertainty that grows as the feed goes silent, a station-specific platform-change model, a wired winter-fog prior (the winter delay prior is shown as measured context only — not an input to pMake or σ), hysteresis so it never spams, an explicit "I don't know yet" state, and code-decided wording. Features are copyable; a calibrated decision table + tests + replay + honest limits are the moat.

## Competition snapshot (measured 2026-12-19)

- **Base rates:** First Commit had 1,085 project entries, Environmental Hacks 874; Winter Hacks showed 25,125 registered on the event page. Top 8 projects win AWS credits; top 10 students get Amazon fast-track interviews. Fog Mode is one of six official ideas.
- **Public GitHub repos:** `fog-mode in:name created:>=2026-12-15` = 77; `fogmode in:name` = 10; `fog mode created:>=2026-11-01` = 114; `winter hacks created:>=2026-11-01` = 331 (wemakedevs = 552 is inflated by the parallel Night Shift event). Other ideas: blanket run 138, andaaz se 74, shaadi seating 47, secret santa sorted 37, clear air window 30. Estimate: ~100 public Fog Mode repos = ~80–90 unique teams (a floor; private repos are invisible).
- **Strongest rivals seen:** `Suhas1010/fog-mode` (deployed, Cognito, Web Push, 48 tests), `101Vaibhav04/fog-mode` + `KAILASH-SOU/railGuard` (Phi model, hysteresis, confidence gate, 400-night / 4,000-trip benchmarks, Brier), `Sarcastic-Soul/fog-mode` (NTES recordings, 599-point backtest), `pareek-ankur-a1/FogMode` (real Finnish data, staleness policy, 10 test files), `KartikeyaSorout/fog-mode` (EventBridge + SQS + DLQ, 8,990 stations), `shaswatmishra346-web/FogMode` (miss probability + WhatsApp/SMS dispatcher).
- **Table stakes (most rivals have):** two-leg input, slack arithmetic, stale band, next-service list, SNS/email alert, Lambda + DynamoDB + EventBridge, replay/demo mode, architecture diagram.
- **White space (almost none have):** labelled REPLAY fixtures with ground truth + provenance + honesty table; number-checked code-decided wording; sourced station platform-change fixture (min/typical/max); explicit stale state rule (stale never raises AT_RISK; an existing AT_RISK is held until fresh evidence); hysteresis enter/exit visualised; public no-sign-in demo with instant replay; fog prior wired into the decision (walk, σ_walk, earlier-service line) and a winter delay prior labelled as measured context only — not an input to pMake or σ; counterfactual close in every alert.

## Edge v2 — what we ship that rivals don't

1. **Stale rule + evidence-only clearing, shown:** stale data never raises AT_RISK (raw AT_RISK capped to WATCH; an existing AT_RISK stays AT_RISK until fresh evidence; exception: a timetable-infeasible plan may still raise AT_RISK/MISSED) — shown as a banner and gauge.
2. **Labelled REPLAY with provenance:** every number carries measured / inferred / guessed + source + age; fixtures ship with ground truth; one honesty table. Repo fixtures are synthetic or railgrid-derived — no NTES copies.
3. **Code decides, number-checked wording + audit strip:** rules produce the alert; a test extracts every number from the rendered sentence and asserts it equals engine output; UI shows rule id -> margin -> sentence.
4. **Sourced platform-change fixture + provenance chips:** 15 stations, min/typical/max, formula and P(change) = 1 - 2/P; chips `PF 12` observed, `PF 12*` tentative, `PF ?` unknown; slider shows sensitivity.
5. **Wired fog prior + measured winter context:** the fog prior (station × month × hour-band, IEM ASOS METAR climatology) IS wired into the decision — combined with live Open-Meteo visibility and dew-point depression into `fogRisk`, which stretches the platform-change walk and `σ_walk`, adds `round(25 × fogRisk)` minutes of buffer, and at `fogRisk ≥ 0.30` suggests booking one earlier service (example Patna 07:00: .517 × .65 × 1.0 = 0.336 → +8 min buffer + earlier service), labelled "winter-fog estimate". The winter delay prior (pjay-in/indian-railways-delays, CC BY 4.0, 28.5M rows Feb 2025–Feb 2026, only 3 winter days sampled, upstream Kaggle MIT) is **measured context only — not an input to pMake or σ (fog prior is wired; delay prior is not)**: it shows how severe winter delays get by train class.
6. **Public no-sign-in demo + instant replay + invariant footer:** 5 preset trips, one-click "make my connection late", footer prints the four invariants (stale feed data never raises AT_RISK, AT_RISK clears only on fresh evidence, screen colour is never the only signal, every number in this text comes from the engine).
7. **Counterfactual close in every alert:** "If you're on platform 5 by 21:48, you make it." (reach-by = depEst − 120 s). Data age always visible ("Latest update 22 min ago").

## Layer 1 — Data moat (measured 2026-12-19)

| Source | What it gives | Cost / quota | Use in Fog Mode |
|---|---|---|
| **RailRadar** (primary live adapter) | 28 endpoints. `/v1/trains/{no}/live`: `delayMinutes`, `lastUpdatedAt`, per-stop `actualArrival/Departure`, `platform`, `provenance` (`observed`), `trackingMode`, `exceptions[]`. Station board: `live.type` = `at-station / upcoming / not-started / departed / cancelled / scheduled` (scheduled = timetable only). `between/{from}/{to}` for next services; delay report cached 12h | Free key, **500/month, 30/min** | Cache schedule/lookup/between in DynamoDB; poll live only inside the 3h window -> **<100 calls/demo day**; `authoritative=true` only in the final hour |
| **NTES** (not used by Fog Mode; manual one-shot only — never committed) | Personal-enquiry portal only; **ToS: personal use only, no storage elsewhere, no systematic collection → red for a public repo**. Capture mechanics are intentionally omitted from the public repo; any optional manual local capture stays outside the repo and is never committed, redistributed, or used in fixtures/tests/build; public fixtures are synthetic or railgrid-derived | Free, manual | Not used at runtime or in the build; never in the public repo |
| **eRail.in public JSON** (hidden) | Unauthenticated internal endpoints from public JS; fields unverified | No key; throttled after repeats | Avoid: no usable terms; not used |
| **indianrailapi.com** | 36+ endpoints: live status, station arrivals/departures, cancellations | **50 req/day free** (non-commercial) | Emergency backup |
| **irctc.dev** | 14 endpoints; station board with platform hints; no `lastUpdatedAt` documented | **10,000 free credits**, then Rs 99/100k | Secondary platform-hint source |
| **railgrid-india** (GitHub, MIT) | Snapshot 2026-12-15: 9,915 stations, 17,551 trains, 338,070 stops; routes: `seq, code, arr, dep, day, dep_day, halt`; stations include lat/lon, zone, category; `routes.json.gz` 4.18 MB | Free | Timetable base for "next service" |
| **OSM Overpass** (ODbL) | Real platform refs: NDLS 10 island ways covering platforms 1-16, 24 footbridges, 50 steps; CNB 6 ways 1-10, 3 footbridges; PRYJ 6 ways 1-10. Lifts under-mapped | Free | Geometry sanity check for demo junctions |
| **Open-Meteo + airport METAR + Ogimet** | `hourly=visibility` (metres, no key); METAR for VIDP/VIAR/VILK/VEPT (`aviationweather.gov/api/data/metar?...&format=json`) with `visib`, `fltCat`; Ogimet METAR history | Free, no key | Wired fog input: Open-Meteo visibility + dew point (METAR history feeds the prior; live METAR `fltCat` cross-check is P1, not wired) |
| **Fog climatology** (IEM ASOS METARs) | Dec 2025 hours < 1 km: Delhi 33.7%, Lucknow 34.7%, Patna 27.5%, Amritsar 53.2% (Jan 2026: 25.6 / 19.3 / 19.0 / 54.8%); worst band at every station-month is 06–09 IST (hourly peak 07–08); Feb collapses except Amritsar | Free, credit | Hour-band fog prior JSON (station × month × band), wired into the engine with live Open-Meteo visibility × dew-point depression (METAR `fltCat` cross-check is P1, not wired) |
| **Punctuality / delay** | National Mail/Express punctuality **77.12%** (2024-25, Year Book); RSTGCN dataset (Sept 2024, 4,735 stations); `pjay-in/indian-railways-delays` parquet (CC-BY) | Free | Reference only for punctuality context; label absence of winter train-level data |
| **Winter delay prior** (pjay-in/indian-railways-delays, HuggingFace, CC-BY-4.0) | 28,533,994 rows, Feb 2025–Feb 2026, stop-level arrival/departure delay. Measured: winter p50 16–21 / p80 47–61 / p90 80–113 min vs baseline 12–13 / 40–45 / 73–85; >15 min late 48–54% in winter; winter p90 by category: MEX 95, SUF 156, RAJ 289, SHT 123, VNDB 70, PAS 89 | Free | **Measured context only — not an input to pMake or σ (fog prior is wired; delay prior is not).** Ships as `fixtures/winter-delay-prior.json` (category × season p50/p80/p90/share>15/share>60) shown as context for how severe winter delays get by train class; the RailRadar delay-report shift is not wired |
| **ConfirmTkt search** | `api.confirmtkt.com/api/trains/search?text=12627` -> train number/name | Free, no key | Train-name resolution |

**Avoid:** railwayapi.com (dead), pyinrail (stale, CAPTCHA OCR), RailYatri / ixigo / Where is my Train (no public API, ToS risk), NTES systematic polling (ToS), PNR endpoints (CAPTCHA), Reddit/X scraping, data.gov.in API (403 today; timetable is 2017), Rail Drishti (permission, morning-synced).

**On "public data should be free":** a licence audit (2026-12-19) found NTES terms are red for a public repo (personal use only, no copies stored elsewhere, no systematic download), and eRail.in / ConfirmTkt endpoints have no usable terms -> avoid. RailRadar is the clean live adapter (non-commercial, credited, live calls only, no bulk cache). Static data: railgrid-india (MIT), OSM (ODbL), Open-Meteo (CC BY 4.0 data; free API tier non-commercial), NOAA METAR (public domain), pjay-in delays (CC BY 4.0; upstream Kaggle, MIT). Details and attribution block: [docs/DATA.md](docs/DATA.md).

## Layer 2 — Algorithm moat

### Risk engine

Inputs: scheduled arr/dep of both legs, `expArr/expDep`, delay, platforms, `lastUpdatedAt`, feed cadence, station params, optional fog risk, next services, injected `now`.

- `slack = depEst - arrEst - walk` (seconds); `walk` EXCLUDES the 120 s boarding buffer
- `walk = median(plat1->plat2) * (1 + 0.5*fog)`, `sigma_walk = (p90 - median)/1.28`
- `stalenessSec = now - observedAt` (`parts.staleSec`); stale iff `stalenessSec > 600`
- `sigma_stale = min(360, hypot(60, 0.5*stalenessSec))`
- Wire the stale sigma in: `sigma_arr_eff = stale ? sigma_stale : sigma_arr`, `parts.sigmaArr = sigma_arr_eff`, and `sigma = max(60, hypot(sigma_arr_eff, sigma_walk, sigma_dep))` (sigma floor 60 s)
- `pMake = Phi(slack/sigma)`, `pLow = Phi(slack/sigma - 1.28)` (one-sided 90% lower bound)

State machine (hysteresis in pLow; `pLow = Φ(slack/σ − 1.28)`; pMake equivalents in brackets):

- SAFE → AT_RISK when `pLow < 0.40` [`pMake < 0.848`]; SAFE → WATCH when `0.40 ≤ pLow < 0.50` [`pMake < 0.900`]
- WATCH → AT_RISK when `pLow < 0.40`; WATCH → SAFE when `pLow > 0.60` [`pMake > 0.937`]
- AT_RISK → WATCH when `pLow > 0.50` [`pMake > 0.900`]; otherwise it stays AT_RISK
- Hysteresis gap 0.10 in pLow on each boundary (no flapping in `pLow ∈ (0.40, 0.50)`: previous AT_RISK stays AT_RISK, previous WATCH stays WATCH).
- Transition rule ids: `AT_RISK_EXIT`, `WATCH_ENTER`, `WATCH_EXIT`. These replace the earlier draft thresholds, which overlapped under `pLow = Φ(z − 1.28)` (WATCH entry at `pMake < 0.75` sat inside the AT_RISK band; AT_RISK exit at `pMake > 0.60` re-escalated next tick).
- **Stale state rule:** compute the raw state with the normal thresholds + hysteresis. If stale: a previous AT_RISK stays AT_RISK (`STALE_HOLD_AT_RISK`) — stale evidence never clears AT_RISK — unless data is missing (→ UNKNOWN); otherwise a raw AT_RISK is capped to WATCH (`STALE_CAP_WATCH`); raw SAFE stays SAFE, raw WATCH stays WATCH. **Stale feed data never raises AT_RISK · AT_RISK clears only on fresh evidence** — except when the timetable itself makes the plan infeasible (e.g. the last service already gone per timetable, independent of the feed), which may still raise AT_RISK/MISSED while stale. UNKNOWN is only for missing/insufficient data.
- **Clear only on evidence:** an AT_RISK survives stale silence; only fresh data downgrades it
- **Consequence scaling:** if the next service is the last of the day, alert earlier (`p < 0.55`)
- **MISSED** when `now >= depEst` and `arrEst > depEst`
- Alerts only on transitions, 10-min cooldown, escalation bypasses it; `nextCheck` backs off while stale
- `nextService` = earliest catchable service: departure >= `arrEst + walk + 120 s` (the 120 s boarding buffer is added on top of walk here only), with day-rollover handling; `alternatives` = up to 3 later candidates. Multi-station alternates are P1 / cuttable, not core: the fixture alternates (KOTA, SWM, BPL, ET, NGP, FZR) currently carry P only (no F / step-free / chg → no walk estimate yet)
- Counterfactual: reach-by = `depEst - 120 s`; "If you're on platform {P} by {HH:MM IST}, you make it." (omit the platform clause if unknown)

**Detail to name in the demo:** *pLow-gated 0.40/0.50/0.60 hysteresis with evidence-only clearing.*

### Why it beats the naive rule (naive = `expArr + 7 min > dep`)

| Scenario | Naive | Fog Mode |
|---|---|---|
| Feed silent 25 min after +4 | keeps crying AT_RISK | band widens, capped WATCH, no new alert, backs off |
| Delay flaps 8 -> 6 -> 8 -> 0 | alert/clear repeatedly | AT_RISK once; leaves AT_RISK only when `pLow > 0.50`, all-clear (SAFE) only when `pLow > 0.60` |
| Arr 21:50, dep 21:58, platform 1 -> 3 | SAFE (8 > 7) | pLow 0.31 -> AT_RISK; same platform -> SAFE |
| Stale 20 min, then fresh +6 | alarms at both | WATCH (stale cap) -> AT_RISK (pLow 0.02) |
| Leg 2 also delayed +12 | AT_RISK | recomputed -> SAFE, silent |
| Leg 2 is 00:05 last service | date bug / no suggestion | correct rollover, earlier alert, "last service" |

### Station-specific platform-change fixture

`change = clamp(ceil((4 + 0.40*d*D + V)*M), 6, 25)` with `d = (P-1)/3`, `D = 1 + 0.25*max(0, 2-F)`, `V = 6 stairs-only / 4 step-free / 5 unknown`, `M = 1.15 if P>=10`. Same island = 3 min. `P(change) = 1 - 2/P`; expected buffer = `2/P*3 + (1-2/P)*change`.

| Station | P | F | Step-free | chg (min) |
|---|---|---|---|---|
| NDLS | 16 | 3 | y | 12 |
| GZB | 6 | 2 | y | 9 |
| ALJN | 7 | 2 | y | 9 |
| TDL | 7 | 1 | u | 10 |
| CNB | 10 | 3 | y | 11 |
| PRYJ | 10 | 3 | u | 12 |
| JHS | 8 | 2 | y | 9 |
| LDH | 7 | 2 | u | 10 |
| BSB | 12 | 2 | y | 11 |
| DDU | 8 | 2 | u | 10 |
| PNBE | 10 | 4 | y | 11 |
| BJU | 9 | 2 | u | 11 |
| MTJ | 14 | 2 | u | 13 |
| AGC | 6 | 2 | u | 10 |
| UMB | 7 | 2 | u | 10 |
| KOTA | 6 | — | — | — |
| SWM | 4 | — | — | — |
| BPL | 6 | — | — | — |
| ET | 7 | — | — | — |
| NGP | 8 | — | — | — |
| FZR | 6 | — | — | — |

P = measured (Wikipedia infoboxes; OSM refs corroborate NDLS/CNB/PRYJ). F, step-free and formula = inferred/calibrated guesses; label as configurable heuristic.

TDL recomputed with the formula: 10 min.

Expected platform buffers (formula above): NDLS 10.875, CNB 9.400, GZB 7.000, PRYJ 10.200 min.

### Winter-fog prior (theme layer)

- Fog protocol runs **Dec 1 - Feb 28**; worst corridors: Delhi-Howrah/Prayagraj, Delhi-Patna/Bihar, Delhi-Punjab/UP. On **Dec 17, 2026**, Delhi's first dense fog: 42 trains late by 8 am.
- Measured at IGI (airport proxy), IEM hourly METARs: **Dec 2025 - 33.7% of hours < 1 km (23 fog days)**. The 06–09 IST band is the worst at every one of the 12 station-months; 00–09 covers most low-visibility hours, with a smaller 09–12 tail at Delhi and Amritsar.
- Wiring (wired into the decision): when the evaluate worker assesses a live trip it fetches Open-Meteo visibility + dew-point depression; `fogRisk = clamp01(P1k × V(vis) × D(T-Td))` stretches the platform-change walk (`walk = median × (1 + 0.5·fog)` and `σ_walk`), adds `round(25 × fogRisk)` minutes of buffer, and at `fogRisk ≥ 0.30` suggests booking one earlier service (Patna 07:00 = 0.336 → +8 min buffer + earlier service), labelled "winter-fog estimate". A live METAR `fltCat` cross-check is P1 / not wired. Never presented as train delay.

### Winter priors (measured) — fog prior wired, delay prior context only

Delay prior — pjay-in/indian-railways-delays (HF, CC-BY-4.0, 28,533,994 rows, Feb 2025–Feb 2026), all-stop arrival delay (min):

| Season | p50 | p80 | p90 | >15 min | >60 min |
|---|---|---|---|---|---|
| Baseline (Jun / Sep 2025) | 12–13 | 40–45 | 73–85 | 41–42% | 12–14% |
| Winter (20 Dec 2025, 10 + 15 Jan 2026) | 16–21 | 47–61 | 80–113 | 48–54% | 14–19% |

Winter by category (p50 / p80 / p90): MEX 20/51/95, SUF 23/70/156, RAJ 26/111/289, SHT 23/94/123, VNDB 13/37/70, PAS 16/54/89. **Measured context only — not an input to pMake or σ (the fog prior is wired; the delay prior is not).** It is shown as context for how severe winter delays get by train class and ships as `fixtures/winter-delay-prior.json` = `{category, season, p50, p80, p90, share_gt15, share_gt60}`. The earlier draft's runtime shift from RailRadar's delay report (`leg_arrival_prior = max(...)`) is not wired. Only 3 sampled winter days (20 Dec 2025, 10 + 15 Jan 2026) — this is a prior, not a prediction.

Fog prior — IEM ASOS METARs, % of hours < 1 km (fog days in brackets):

| Station | Dec 2025 | Jan 2026 | Feb 2026 |
|---|---|---|---|
| VIDP Delhi | 33.7% (23) | 25.6% (24) | 5.4% (5) |
| VILK Lucknow | 34.7% (26) | 19.3% (21) | 4.3% (6) |
| VEPT Patna | 27.5% (18) | 19.0% (20) | 1.4% (2) |
| VIAR Amritsar | 53.2% (29) | 54.8% (24) | 24.5% (22) |

Worst band at every station-month: **06–09 IST** (hourly peak 07–08; VIAR 08h = 93% in Dec). Hour-band prior (fraction < 1 km for 00–03 / 03–06 / 06–09 / 09–12 / 12–24): VIDP Dec .411 .461 .600 .494 .183; VIDP Jan .278 .433 .667 .500 .042; VILK Dec .511 .547 .636 .455 .160; VILK Jan .303 .349 .506 .267 .034; VEPT Dec .385 .378 .517 .352 .142; VEPT Jan .270 .411 .557 .156 .033; VIAR Dec .600 .775 .857 .596 .352; VIAR Jan .633 .722 .767 .600 .415; VIAR Feb .321 .630 .679 .272 .015; VIDP Feb .062 .099 .160 .086 .006; VILK Feb .025 .051 .171 .086 .003; VEPT Feb 0 .049 .062 0 0.

`fogRisk = clamp01(P1k[station][month][band(hour)] * V(vis) * D(T-Td))` with V: 1.0 <=500 m, 0.9 <=1 km, 0.65 <=2 km, 0.35 <=5 km, 0.15 <=10 km, else 0.05; D = exp(-0.18 * max(0, depression - 1)). Buffer += round(25 * fogRisk); fogRisk >= 0.30 books one earlier service. Example Patna 07:00: .517 * .65 * 1.0 = 0.336 -> +8 min buffer + earlier service. This fog prior **is wired into the decision** (fogRisk → walk buffer, σ_walk, earlier-service recommendation). Constants are estimates; visibility is not delay minutes. Fog protocol Dec 1–Feb 28; ECR 20 trains cancelled + 26 frequency-cut (press report, ET 30 Nov 2026); 25 NR Delhi local services suspended (press report); no primary PDF verified.

### Domain rules to encode

Pre-dawn risk flag 03:00-09:00; show "last reported station + timestamp", never a bare ETA; **never cache platform numbers**; buffers ~25 min same platform / 45 min large junction / +10 per platform change (defaults, user-adjustable); at 3h delay switch to TDR/refund guidance; **same PNR vs separate PNR playbook**; search all metro stations before saying "next day"; check partial cancellation/curtailment, not just running status.

### White space (measured)

No Indian rail product found pre-warns on a two-leg connection; IRCTC's TDR list includes "Train Missed As Connecting Train Was Late". Global patterns worth copying: minimum connection time as a first-class user-adjustable input (National Rail UK), through vs combined contract explanation (Trainline), "likely to miss" never "you will miss", next 2-3 services, warn -> advise -> recovery ladder.

## Layer 3 — AWS stack (actual, ap-south-1)

- **Backend:** Python 3.12 (uv) — FastAPI app (`app/main.py`) behind Mangum (`app/api/lambda_handler.py`, handler `app.api.lambda_handler.handler`), pydantic v2, httpx, boto3 (runtime-provided in Lambda; pruned from the bundle). Pure engine in `app/engine/{types,stats,time,platform,fog,risk,next_service,explain,evaluate}.py`; adapters in `app/adapters/{railradar,replay,timetable,weather,errors}.py`; workers in `app/worker/{evaluate,alert}.py`; service modules `app/{config,fixtures,store,trips,alerts}.py`.
- **Infra (`infra/template.yaml`, SAM, 20 resources / 8 parameters / 10 outputs):** HTTP API (throttle burst 50 / rate 25) -> `ApiFunction`; EventBridge Scheduler `rate(1 minute)` (conditional `EnableScheduler`) -> `EvaluateWorkerFunction`; `AlertFunction` -> SNS email only (`AlertEmail` parameter); SQS DLQ + Lambda `EventInvokeConfig`; DynamoDB on-demand single table + GSI1; CloudWatch log groups with 7-day retention. Three Lambdas on python3.12 arm64 256 MB (handlers `app.api.lambda_handler.handler`, `app.worker.evaluate.handler`, `app.worker.alert.handler`, CodeUri `../dist-lambda`, timeouts 10 / 30 / 30 s).
- **Web:** private S3 `WebBucket` + CloudFront `WebDistribution` (OAC, default `PriceClass_200`) + `WebUrlRewrite` CloudFront Function (`cloudfront-js-2.0`, viewer-request, appends `index.html` for directory URIs) + bucket policy. The Next.js 16 static export (`web-next/out/`) is synced to the bucket.
- **Scripts:** `scripts/build-lambda.ps1` (uv export `--frozen --no-dev --no-emit-project --no-hashes`, prunes boto3/botocore, installs `aarch64-unknown-linux-gnu` / Python 3.12 wheels, copies `app\`) and `scripts/deploy.ps1` (preflight uv/node/npm/aws/sam -> `uv run pytest -q` unless `-SkipTests` -> build-lambda -> `sam validate`/`sam deploy` from `infra\` -> outputs `ApiUrl`/`WebBucketName`/`WebDistributionId`/`WebUrl` -> bakes `NEXT_PUBLIC_API_BASE`/`NEXT_PUBLIC_SITE_URL` -> `npm install` + `npm run build` in `web-next\` -> `aws s3 sync out s3://bucket --delete` -> CloudFront invalidation `/*`). Region `ap-south-1`.
- **Optional extras, not in the deployed stack:** Bedrock Nova Micro "why this alert" explainer, CloudWatch dashboard + Powertools EMF metrics, Polly Hindi voice alert, Telegram.
- **Skip:** Location Service, Cognito, X-Ray, Step Functions (unless core is done early).

## Layer 4 — Proof and presentation

- REPLAY / SIMULATED / LIVE badge everywhere; demo plays a recorded real evening.
- Public no-sign-in demo (5 preset trips); the replay runner runs production engine code on fixtures (`uv run fastapi dev app/main.py` for the local API; `cd web-next; npm run dev` for the static-site dev server).
- Honesty table (does / does not / limits) + per-day SNS cap + kill switch.
- Invariant tests on screen: "stale => never raises AT_RISK (raw AT_RISK capped to WATCH)", "AT_RISK clears only on fresh evidence (existing AT_RISK held while stale)", "screen colour is never the only signal", "every number in this text comes from the engine"; 5 golden-timeline scenarios (`fog-morning-ndls`, `tight-change-howrah`, `last-train-home`, `stale-feed`, `both-legs-late`).
- README: architecture diagram, service->job table, sources with access dates; short Builder Center blog.
- Positioning: *"Fog Mode is the only trip companion that tells you when it does not know whether your connection is safe."*
- Video hook: *"Two trains, one junction, eight minutes - and the platform just changed. Fog Mode told you before the announcement did."* (say "can tell you", not a live-accuracy claim).

## 24h build order (edge-first)

Details, data model, API, DoD and cut order: [docs/PLAN.md](docs/PLAN.md). Edge-case catalog: [docs/EDGE-CASES.md](docs/EDGE-CASES.md). Copy deck: [docs/COPY-DECK.md](docs/COPY-DECK.md). Data playbook: [docs/DATA.md](docs/DATA.md).

| # | Slice | Time | Proof |
|---|---|---|---|
| 1 | Risk engine (pure Python functions) + 5-scenario golden fixtures + platform/fog/delay-prior fixtures | 3h | tests green |
| 2 | REPLAY fixtures + Next.js static pages/demo UI: trip entry, timeline, arithmetic card, badge | 3h | local demo |
| 3 | SAM backend: DynamoDB single table, HTTP API (FastAPI + Mangum), Evaluate/Alert Lambdas, EventBridge Scheduler, SNS email; public demo route | 3h | live URL + real alert |
| 4 | RailRadar adapter + railgrid next-service query (+ multi-station alternates only if ahead: P1 / cuttable) | 2h | real fetch shown |
| 5 | Code-decides composer (+ Bedrock explainer if access works) + Polly voice if time | 2h | hallucinated-number test |
| 6 | README, honesty table, architecture diagram, blog, 3-min video, submit | 5h | submitted before midnight IST |

**Do not spend time on:** auth/accounts, native app, maps, live NTES polling, PNR, SMS, Step Functions before core, overclaiming. Freeze features ~6h before deadline.

## Honesty and limits

- RailRadar ToS: non-commercial, no resale/bulk redistribution/competing service; live calls only, credited in-app. RailRadar coverage is crowdsourced GPS.
- NTES terms are red for a public repo (personal use only, no copies stored elsewhere, no systematic download) -> local demo capture only, never committed.
- eRail.in fields unverified and terms missing; indianrailapi.com free tier is 50 req/day; avoid ConfirmTkt/eRail/pyinrail.
- The 77.12% punctuality figure could not be re-verified this session — treat as unverified.
- Fog-season notices are press reports; fog priors are airport-proxy METAR estimates; fogRisk constants uncalibrated. The fog prior IS wired into the decision (walk buffer, σ_walk, earlier-service recommendation).
- Platform F / step-free values and formula are inferred; TDL corrected to 10.
- Bedrock / CloudFront may be on new-account verification hold.
- No open winter train-level delay data beyond the pjay-in dataset; the delay prior is sampled from 3 winter days and is measured context only — not an input to pMake or σ (fog prior is wired; delay prior is not).
- Open-Meteo visibility history is unreliable before 2025.

## Sources

All facts above were measured on 2026-12-19 from: railradar.in/docs and /docs/rate-limits; irctc.dev/docs; enquiry.indianrail.gov.in (NTES) public pages; raildrishti.indianrailways.gov.in sitemap; data.gov.in; github.com/134shubhamyadav/railgrid-india; github.com/reclaimchennai/India_GTFS; overpass-api.de; open-meteo.com/en/docs; aviationweather.gov API; ogimet.com; Indian Railways Year Book 2024-25; github.com/KoyenaChowdhury/RSTGCN; huggingface.co/datasets/pjay-in/indian-railways-delays (upstream kaggle.com/datasets/rxydenxd/indian-railways-delay-dataset); wemakedevs.org/aws/winter, /aws/winter/rules, /aws/first-commit/projects, /aws/env/projects; winner repos github.com/harshendram/firstcommit-hack, github.com/Prashant-thakur77/Beacon, github.com/hrsh-kr/the-vayu-project, github.com/varad-oss/wristheat, github.com/Girish-Garg/JunkSnap; AWS pricing/docs pages for Bedrock, Polly, EventBridge, Step Functions, CloudFront, Cognito, Budgets.

## Docs

- [Build plan & edge-case coverage](docs/PLAN.md)
- [Edge-case catalog](docs/EDGE-CASES.md)
- [Copy deck & UX system](docs/COPY-DECK.md)
- [Data playbook: recipes, priors, licences](docs/DATA.md)

## Data sources & licences

- OpenStreetMap / Overpass: © OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright). Derived databases are ODbL.
- Open-Meteo: CC BY 4.0 data (attribution: Weather data by Open-Meteo.com); the free API tier is non-commercial, ≤10,000 calls/day.
- NOAA Aviation Weather Center (METAR): US Government public-domain data.
- RailGrid India (github.com/134shubhamyadav/railgrid-india): MIT; individual data sources as listed in its data-sources.json.
- Indian Railways delays (pjay-in/indian-railways-delays, Hugging Face, CC BY 4.0; upstream Kaggle rxydenxd/indian-railways-delay-dataset, MIT).
- Ogimet: (c) Ogimet, https://www.ogimet.com
- RailRadar / IndianRailAPI: used live at runtime, credited in-app; no data is redistributed.
Our code: MIT.
