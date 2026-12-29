# Fog Mode — AWS infrastructure (live)

The live backend is **one Lambda** (FastAPI via Mangum) behind an **API Gateway HTTP API** in `ap-south-1`, with
the Lambda code stored in **one S3 artifact bucket**. The Next.js static export is hosted on **AWS Amplify Hosting**.
There is no database, no queue, no scheduler and no email topic in this stack.

## What is deployed

| Resource | Live value |
|---|---|
| Region | `ap-south-1` (Mumbai), account `516885648924` |
| Lambda function | `fog-mode-live-api` — python3.12, arm64, 512 MB, timeout 29 s, handler `app.api.lambda_handler.handler` |
| Lambda code | S3 `fog-mode-artifacts-516885648924`, key `fog-mode-api/lambda.zip` (about 16 MB zip) |
| Execution role | IAM role `fog-mode-api-role` with managed policy `AWSLambdaBasicExecutionRole` |
| HTTP API | `FogModeLiveHttpApi` — id `6307ftzft1` |
| API stage / route | `$default` stage, auto-deploy, `$default` route → AWS_PROXY integration (payload v2, 29 s), throttle burst 50 / rate 25 |
| API base URL | `https://6307ftzft1.execute-api.ap-south-1.amazonaws.com` |
| Lambda invoke permission | `lambda:InvokeFunction` for `apigateway.amazonaws.com`, source `arn:aws:execute-api:ap-south-1:516885648924:6307ftzft1/*` |
| Log group | `/aws/lambda/fog-mode-live-api`, 7-day retention |
| Frontend host | Amplify Hosting app `d23lc6q4s9bb9q` ("fog-mode-web"), branch `main`, manual zip deploy of `web-next/out` |
| Site URL | `https://main.d23lc6q4s9bb9q.amplifyapp.com` |

Routes: `GET /api/health`, `GET /api/meta`, `POST /api/assess`. Error bodies are `{field?, code, message}`; the
RailRadar key is never logged or echoed.

Lambda environment variables (live):

| Variable | Live value |
|---|---|
| `RAILRADAR_KEY` | empty for now (the free RailRadar key has not been supplied yet); without it `/api/assess` returns `503 LIVE_DATA_NOT_CONFIGURED` and `/api/health` reports `liveConfigured: false` |
| `ALLOWED_ORIGINS` | `https://main.d23lc6q4s9bb9q.amplifyapp.com` |
| `RAILRADAR_MONTHLY_BUDGET` | `450` |
| `RAILRADAR_PER_MINUTE_BUDGET` | `25` |
| `FOGMODE_ENV` | `prod` |
| `EVAL_LOOKAHEAD_MIN` | `180` |

## Architecture

```
Amplify Hosting (static Next.js 16 export, d23lc6q4s9bb9q / main)
        │  POST /api/assess  (CORS handled inside FastAPI via ALLOWED_ORIGINS)
        ▼
API Gateway HTTP API FogModeLiveHttpApi (6307ftzft1, $default stage)
        │  $default route → AWS_PROXY, payload format v2, 29 s timeout
        │  throttle: burst 50 / rate 25
        ▼
Lambda fog-mode-live-api (python3.12, arm64, 512 MB, 29 s, threaded/in-process state)
        │  app.api.lambda_handler.handler → FastAPI + Mangum
        ├─► RailRadar free API (schedules, live status, trains-between)
        └─► Open-Meteo (visibility + dew point, airport proxy)
        │
        ▼
CloudWatch Logs /aws/lambda/fog-mode-live-api (7-day retention)

S3 fog-mode-artifacts-516885648924 / fog-mode-api/lambda.zip  ← code artifact built by scripts/build-lambda.ps1
```

CORS is handled by the FastAPI middleware, not by API Gateway: the HTTP API has no `CorsConfiguration`, and
preflight `OPTIONS` requests reach the Lambda through the `$default` route.

The Lambda has **no persistent state**: per-trip hysteresis memory, RailRadar caches and budget counters live in
process memory and reset on every cold start; concurrent execution environments do not share them. With low
traffic that is acceptable, but see the caveats under *Budget and limits*.

## How it was deployed

**CloudFormation/SAM was not used for the live resources.** On this AWS account, CloudFormation currently fails to
provision resources (every resource creation fails with "The security token included in the request is invalid",
and CloudFormation cannot read templates from S3), while direct AWS CLI calls work. Every live resource was
therefore created directly with the AWS CLI, as below. `infra/template.yaml` is a plain CloudFormation reference
that describes the same stack; it is not a SAM template and `sam deploy` has not been run successfully.

Run from the repo root in PowerShell (replace `<ACCOUNT_ID>`, `<API_ID>` and `<INTEGRATION_ID>` with the values
returned by the commands; the live values are in the table above).

### 1. Build the bundle, upload it to S3

The artifact bucket exists in the account (create it once if rebuilding from scratch with
`aws s3 mb s3://fog-mode-artifacts-516885648924 --region ap-south-1`).

```powershell
.\scripts\build-lambda.ps1
$zip = Join-Path $env:TEMP "fog-mode-api.zip"
if (Test-Path $zip) { Remove-Item $zip }
Compress-Archive -Path dist-lambda\* -DestinationPath $zip
aws s3 cp $zip s3://fog-mode-artifacts-516885648924/fog-mode-api/lambda.zip --region ap-south-1
```

Zip the **contents** of `dist-lambda\` (not the `dist-lambda` folder itself) so `app/api/lambda_handler.py` sits at
the zip root. The bundle is about 16 MB zipped and well over Lambda's 50 MB direct-upload limit unzipped, so the
code is referenced from S3.

### 2. Execution role

```powershell
@'
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Principal": { "Service": "lambda.amazonaws.com" },
      "Action": "sts:AssumeRole"
    }
  ]
}
'@ | Set-Content -Path trust.json -Encoding ascii

aws iam create-role --role-name fog-mode-api-role `
  --assume-role-policy-document file://trust.json
aws iam attach-role-policy --role-name fog-mode-api-role `
  --policy-arn arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole
```

### 3. Lambda function and log group

```powershell
aws lambda create-function --function-name fog-mode-live-api --region ap-south-1 `
  --runtime python3.12 --architectures arm64 --memory-size 512 --timeout 29 `
  --handler app.api.lambda_handler.handler `
  --role arn:aws:iam::<ACCOUNT_ID>:role/fog-mode-api-role `
  --code S3Bucket=fog-mode-artifacts-516885648924,S3Key=fog-mode-api/lambda.zip `
  --environment "Variables={RAILRADAR_KEY=,ALLOWED_ORIGINS=https://main.d23lc6q4s9bb9q.amplifyapp.com,RAILRADAR_MONTHLY_BUDGET=450,RAILRADAR_PER_MINUTE_BUDGET=25,FOGMODE_ENV=prod,EVAL_LOOKAHEAD_MIN=180}"

aws logs create-log-group --log-group-name /aws/lambda/fog-mode-live-api --region ap-south-1
aws logs put-retention-policy --log-group-name /aws/lambda/fog-mode-live-api `
  --retention-in-days 7 --region ap-south-1
```

### 4. HTTP API, integration, route, stage, throttle, invoke permission

```powershell
$API_ID = aws apigatewayv2 create-api --name FogModeLiveHttpApi --protocol-type HTTP `
  --region ap-south-1 --query ApiId --output text

$INTEGRATION_ID = aws apigatewayv2 create-integration --api-id $API_ID --region ap-south-1 `
  --integration-type AWS_PROXY --payload-format-version 2.0 --timeout-in-milliseconds 29000 `
  --integration-uri "arn:aws:apigateway:ap-south-1:lambda:path/2015-03-31/functions/arn:aws:lambda:ap-south-1:<ACCOUNT_ID>:function:fog-mode-live-api/invocations" `
  --query IntegrationId --output text

aws apigatewayv2 create-route --api-id $API_ID --region ap-south-1 `
  --route-key '$default' --target "integrations/$INTEGRATION_ID"

aws apigatewayv2 create-stage --api-id $API_ID --region ap-south-1 `
  --stage-name '$default' --auto-deploy

aws apigatewayv2 update-stage --api-id $API_ID --region ap-south-1 `
  --stage-name '$default' `
  --default-route-settings '{"ThrottlingBurstLimit":50,"ThrottlingRateLimit":25}'

aws lambda add-permission --function-name fog-mode-live-api --region ap-south-1 `
  --statement-id apigateway-invoke --action lambda:InvokeFunction `
  --principal apigateway.amazonaws.com `
  --source-arn "arn:aws:execute-api:ap-south-1:<ACCOUNT_ID>:${API_ID}/*"
```

The API base URL is `https://${API_ID}.execute-api.ap-south-1.amazonaws.com`; the `$default` stage adds no path
prefix, so routes are `/api/health`, `/api/meta`, `/api/assess`.

### 5. Frontend on Amplify Hosting

The Amplify app `fog-mode-web` (id `d23lc6q4s9bb9q`, branch `main`) is deployed manually by zipping the static
export and uploading it through an Amplify deployment job:

```powershell
cd web-next
npm install
$env:NEXT_PUBLIC_SITE_URL = "https://main.d23lc6q4s9bb9q.amplifyapp.com"
$env:NEXT_PUBLIC_API_BASE = "https://6307ftzft1.execute-api.ap-south-1.amazonaws.com"
npm run build
cd ..

$webzip = Join-Path $env:TEMP "fog-mode-web.zip"
if (Test-Path $webzip) { Remove-Item $webzip }
Compress-Archive -Path web-next\out\* -DestinationPath $webzip

$job = aws amplify create-deployment --app-id d23lc6q4s9bb9q --branch-name main --region ap-south-1 | ConvertFrom-Json
Invoke-WebRequest -Method Put -Uri $job.zipUploadUrl -InFile $webzip -ContentType application/zip
aws amplify start-deployment --app-id d23lc6q4s9bb9q --branch-name main --job-id $job.jobId --region ap-south-1
```

Both `NEXT_PUBLIC_*` values are inlined at build time; rebuild the export whenever either changes. Zip the
**contents** of `web-next/out/` so `index.html` is at the zip root.

## Redeploy

### (a) API code update

```powershell
.\scripts\build-lambda.ps1
$zip = Join-Path $env:TEMP "fog-mode-api.zip"
if (Test-Path $zip) { Remove-Item $zip }
Compress-Archive -Path dist-lambda\* -DestinationPath $zip
aws s3 cp $zip s3://fog-mode-artifacts-516885648924/fog-mode-api/lambda.zip --region ap-south-1

aws lambda update-function-code --function-name fog-mode-live-api --region ap-south-1 `
  --s3-bucket fog-mode-artifacts-516885648924 --s3-key fog-mode-api/lambda.zip
```

The upload must finish before `update-function-code` runs. Lambda picks up the new code on the next invocation.

### (b) Environment variable update

`--environment "Variables={...}"` replaces the **entire** variables map, so include every variable you want to
keep. The Lambda environment-variable size limit (4 KB total) is not a concern here.

```powershell
aws lambda update-function-configuration --function-name fog-mode-live-api --region ap-south-1 `
  --environment "Variables={RAILRADAR_KEY=rg_...,ALLOWED_ORIGINS=https://main.d23lc6q4s9bb9q.amplifyapp.com,RAILRADAR_MONTHLY_BUDGET=450,RAILRADAR_PER_MINUTE_BUDGET=25,FOGMODE_ENV=prod,EVAL_LOOKAHEAD_MIN=180}"
```

The app reads environment variables at call time, so setting `RAILRADAR_KEY` takes effect on new Lambda
executions with no redeploy of code or frontend. Do not commit a real key anywhere in the repo.

### (c) Frontend

Repeat step 5 above: build `web-next` with the live `NEXT_PUBLIC_SITE_URL` and `NEXT_PUBLIC_API_BASE`, zip the
contents of `web-next/out/`, then `aws amplify create-deployment`, upload the zip to the returned
`zipUploadUrl`, and `aws amplify start-deployment` with the returned `jobId`.

## CloudFormation / SAM status

`infra/template.yaml` is kept as a **plain CloudFormation reference** (no SAM transform) of the deployed API stack.
It declares the same log group, Lambda function, HTTP API, integration, route, stage, invoke permission and
outputs, with a pre-created `RoleArn` parameter and the S3 artifact as code.

This account's CloudFormation API is currently blocked for provisioning: every resource creation fails with
"The security token included in the request is invalid", and CloudFormation cannot read templates from S3. That is
why the live resources were created directly with the AWS CLI. Do **not** expect `aws cloudformation deploy` or
`sam deploy` to work here until that account issue is resolved; the template is documentation of the deployed
shape, not the deployment path. The old `infra/samconfig.toml` was removed because SAM is no longer used.

## Template parameters and outputs

`infra/template.yaml` parameters:

| Parameter | Default | Purpose |
|---|---|---|
| `RoleArn` | `arn:aws:iam::516885648924:role/fog-mode-api-role` | Pre-created execution role; the template does not create IAM |
| `Environment` | `prod` | `FOGMODE_ENV` (`prod` or `dev`) |
| `RailradarKey` (`NoEcho`) | `""` | `RAILRADAR_KEY` |
| `AllowedOrigins` | `*` | `ALLOWED_ORIGINS` (comma-separated; live value is the Amplify origin) |
| `RailradarMonthlyBudget` | `450` | `RAILRADAR_MONTHLY_BUDGET` |
| `RailradarPerMinuteBudget` | `25` | `RAILRADAR_PER_MINUTE_BUDGET` |

`EVAL_LOOKAHEAD_MIN` is fixed at `180`. Outputs: `ApiUrl`, `ApiFunctionName`, `ApiId`.

## Budget, limits and statefulness notes

- **RailRadar free tier:** 500 requests/month and 30/min. The app guards below that with
  `RAILRADAR_MONTHLY_BUDGET=450` and `RAILRADAR_PER_MINUTE_BUDGET=25`; when a guard trips, the API returns
  `429 BUDGET_EXHAUSTED` (`/api/health` and `/api/meta` still work).
- **Caches:** live status 240 s, schedule 24 h, trains-between 4 h, identical `/api/assess` responses 180 s
  (`force: true` bypasses the response cache). All caches are in process memory.
- **Cold starts and concurrency:** caches, per-trip hysteresis state and budget counters reset on every cold start
  and are not shared between concurrent Lambda execution environments. The monthly/per-minute guards are
  therefore per process, not an account-wide hard cap; if Lambda scales out, several processes could each count
  their own usage. Traffic for this app is low, so this is acceptable for now; a shared store would be needed if
  that changes.
- **Logs:** `/aws/lambda/fog-mode-live-api` keeps 7 days of logs. The RailRadar key is never logged.
- **Cost:** Lambda + HTTP API + S3 artifact + Amplify Hosting on the free/low-traffic tier; no database or other
  always-on resources.
