// Fog Mode API client (client-only module: never import it from a server component).
// NEXT_PUBLIC_API_BASE is inlined at build time; empty means same-origin /api/*.

import type { ApiErrorBody, AssessLegInput, AssessResponse } from "../types";
import { ApiError, UnavailableError } from "./errors";

const API_BASE = (process.env.NEXT_PUBLIC_API_BASE ?? "").trim().replace(/\/+$/, "");
const REQUEST_TIMEOUT_MS = 15000;

export interface AssessInput {
  legs: [AssessLegInput, AssessLegInput];
  force?: boolean;
}

export interface AssessOptions {
  signal?: AbortSignal;
}

function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function errorFromBody(status: number, data: unknown): ApiErrorBody {
  const body: Partial<ApiErrorBody> = isRecord(data) ? (data as Partial<ApiErrorBody>) : {};
  const code = typeof body.code === "string" && body.code ? body.code : `HTTP_${status}`;
  const message =
    typeof body.message === "string" && body.message ? body.message : `Request failed (${status})`;
  const errorBody: ApiErrorBody = { code, message };
  if (typeof body.field === "string" && body.field) errorBody.field = body.field;
  return errorBody;
}

/** POST /api/assess: fetch the live verdict for a two-leg connection. */
export async function assessTrip(input: AssessInput, opts: AssessOptions = {}): Promise<AssessResponse> {
  if (opts.signal?.aborted) {
    throw new UnavailableError("Request cancelled", "aborted");
  }

  const controller = new AbortController();
  let timedOut = false;
  let externalAborted = false;

  const onExternalAbort = () => {
    externalAborted = true;
    controller.abort();
  };
  opts.signal?.addEventListener("abort", onExternalAbort, { once: true });

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, REQUEST_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch(apiUrl("/api/assess"), {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        legs: input.legs,
        force: input.force === true,
      }),
      signal: controller.signal,
    });
  } catch {
    if (externalAborted || opts.signal?.aborted) {
      throw new UnavailableError("Request cancelled", "aborted");
    }
    if (timedOut) {
      throw new UnavailableError("Fog Mode API timed out", "timeout");
    }
    throw new UnavailableError("Could not reach the Fog Mode API", "network");
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", onExternalAbort);
  }

  let text = "";
  try {
    text = await response.text();
  } catch {
    throw new UnavailableError("Could not read the Fog Mode API response", "network");
  }

  let data: unknown = null;
  let parsedOk = true;
  if (text.length > 0) {
    try {
      data = JSON.parse(text);
    } catch {
      parsedOk = false;
    }
  }

  if (!response.ok) {
    if (!parsedOk) {
      throw new ApiError(response.status, {
        code: `HTTP_${response.status}`,
        message: `Request failed (${response.status})`,
      });
    }
    throw new ApiError(response.status, errorFromBody(response.status, data));
  }

  if (!parsedOk) {
    throw new UnavailableError("Fog Mode API returned a non-JSON response", "parse");
  }

  if (
    !isRecord(data) ||
    data.ok !== true ||
    !isRecord(data.trip) ||
    !isRecord(data.decision) ||
    typeof data.decision.state !== "string"
  ) {
    throw new UnavailableError("Unexpected /api/assess response", "parse");
  }

  return data as unknown as AssessResponse;
}
