import type { ApiErrorBody } from "../types";

/** An error response from the Fog Mode API. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly field?: string;

  constructor(status: number, body: ApiErrorBody) {
    super(body.message);
    this.name = "ApiError";
    this.status = status;
    this.code = body.code;
    this.field = body.field;
  }
}

export type UnavailableReason = "network" | "timeout" | "aborted" | "parse";

/** Typed network/transport error: the Fog Mode API could not be reached or answered badly. */
export class UnavailableError extends Error {
  readonly reason: UnavailableReason;

  constructor(message = "Fog Mode API unavailable", reason: UnavailableReason = "network") {
    super(message);
    this.name = "UnavailableError";
    this.reason = reason;
  }
}
