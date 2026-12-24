import type { DebugConsole } from "./debug-console.js";
import { fetchSessionApi } from "./session-api-retry.js";
import { pollSessionStatus } from "./session-provision-poll.js";
import {
  ProvisionedRunnerModeType,
  type ProvisionedRunnerMode,
} from "./session-modes.js";
import {
  createLocalSessionError,
  emitSessionError,
  mapProvisioningFailureCode,
} from "../session-errors.js";

export type SessionFailureCode =
  | "NOT_DEPLOYED"
  | "RUNNER_UNAVAILABLE"
  | "CAPACITY_EXCEEDED"
  | "CAPACITY_WAIT_EXPIRED"
  | "MONTHLY_USAGE_EXCEEDED"
  | "ORCHESTRATOR_ERROR"
  | "JOIN_TOKEN_ERROR"
  | "TIMEOUT";

export type SessionJobStatus =
  "queued" | "waiting" | "provisioning" | "ready" | "failed";

export type SessionCredentials = {
  session_id: string;
  mode: ProvisionedRunnerMode;
  join_token: string;
  signaling_url: string;
  room_id: string;
  ice_servers: Array<{
    urls: string | string[];
    username?: string;
    credential?: string;
  }>;
  expires_at: string;
};

export type SessionStatusResponse = {
  session_id: string;
  status: SessionJobStatus;
  project_id: string;
  build_id: string | null;
  failure_code?: SessionFailureCode | null;
  failure_message?: string | null;
  queue_position?: number | null;
  /** ISO timestamp when the job entered the capacity wait queue. */
  waiting_since?: string | null;
  /** Sliding deadline — extended on each poll while `waiting`. */
  waiting_expires_at?: string | null;
  /** Last GET /sessions/:id poll while waiting (keepalive). */
  queue_last_seen_at?: string | null;
  /** Rough ETA in seconds based on queue position. */
  estimated_wait_seconds?: number | null;
  /** Optional server hint for time until the next status poll (ms). */
  retry_after_ms?: number | null;
  credentials?: SessionCredentials | null;
  created_at: string;
  updated_at: string;
  completed_at?: string | null;
};

export type StartSessionOptions = {
  apiBase: string;
  projectId: string;
  buildId?: string;
  /**
   * Free-form object describing the caller. Sent when the session starts so a
   * project can route sessions by one of its fields during a canary
   * deployment (it is also sent in `session_hello` after connect). Must be a
   * plain object of at most {@link MAX_CUSTOMER_CONTEXT_BYTES} bytes as JSON.
   */
  customerContext?: Record<string, unknown>;
  /**
   * Signed token that identifies the signed-in end user of your app. The
   * project verifies it (shared key, JWKS or callback). Mutually exclusive
   * with {@link endUser}.
   */
  endUserToken?: string;
  /**
   * Unverified end-user id from a browser key. Mutually exclusive with
   * {@link endUserToken}; the session counts as unverified.
   */
  endUser?: { id: string };
  /**
   * Anonymous visitor ID (`v1_` and 32 lowercase hex characters) that groups
   * the sessions of one browser. Only send it after the visitor consented.
   */
  visitorId?: string;
  /**
   * @internal Used by the embed widget. Called before every attempt of the
   * request (also automatic retries) and replaces `visitorId`; `null` leaves
   * the ID out. Not part of the public API.
   */
  resolveVisitorId?: () => string | null;
  async?: boolean;
  /**
   * When true (default), poll GET /v1/sessions/:id while waiting — each poll
   * keeps your queue place (sliding TTL, default 120 minutes without polls).
   */
  waitForCapacity?: boolean;
  headers?: Record<string, string>;
  pollIntervalMs?: number;
  pollTimeoutMs?: number;
  onStatus?: (status: SessionStatusResponse) => void;
  /** Called when status is `waiting` and queue_position is present. */
  onQueuePosition?: (position: number, status: SessionStatusResponse) => void;
  onSessionError?: import("../session-errors.js").SessionErrorHandler;
  debug?: DebugConsole;
  /**
   * Abort in-flight POST /sessions and status polling (fetch + retry sleeps).
   * When aborted, startSession rejects with the abort reason (or AbortError).
   */
  signal?: AbortSignal;
};

export type StartSessionResult =
  | {
      ok: true;
      credentials: SessionCredentials;
      jobId: string;
      /** Build the session runs on; `null` when the server does not report it. */
      buildId: string | null;
    }
  | {
      ok: false;
      code: SessionFailureCode | "TIMEOUT" | "HTTP_ERROR";
      message: string;
      /** HTTP status of the POST /sessions response when it was rejected. */
      httpStatus?: number;
    };

/** Largest `customerContext` accepted (UTF-8 bytes of its JSON form). */
export const MAX_CUSTOMER_CONTEXT_BYTES = 4096;

/** Thrown by `startSession` before any request when `customerContext` is invalid or too large. */
export class CustomerContextTooLargeError extends Error {
  readonly code = "customer_context_too_large" as const;
  constructor(message: string) {
    super(message);
    this.name = "CustomerContextTooLargeError";
  }
}

function assertCustomerContext(value: unknown): void {
  if (value === undefined) return;
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new CustomerContextTooLargeError(
      "customerContext must be a plain object",
    );
  }
  const bytes = new TextEncoder().encode(JSON.stringify(value)).length;
  if (bytes > MAX_CUSTOMER_CONTEXT_BYTES) {
    throw new CustomerContextTooLargeError(
      `customerContext is ${bytes} bytes; the limit is ${MAX_CUSTOMER_CONTEXT_BYTES}`,
    );
  }
}

/** Thrown before any request when both `endUserToken` and `endUser` are set. */
export function assertEndUserOptions(input: {
  endUserToken?: string;
  endUser?: { id: string };
}): void {
  if (input.endUserToken !== undefined && input.endUser !== undefined) {
    throw new TypeError("Set either endUserToken or endUser, not both");
  }
}

export function isTerminalSessionJobStatus(status: SessionJobStatus): boolean {
  return status === "ready" || status === "failed";
}

export function isCapacityWaitStatus(status: SessionStatusResponse): boolean {
  return status.status === "waiting";
}

const MONTHLY_USAGE_API_CODES = new Set([
  "NWRTC_MONTHLY_USAGE_EXCEEDED",
  "MONTHLY_USAGE_EXCEEDED",
]);

/** Map POST /sessions 429 body to client failure code (capacity vs monthly usage). */
export function resolvePostSessions429FailureCode(
  responseText: string,
): "MONTHLY_USAGE_EXCEEDED" | "CAPACITY_EXCEEDED" {
  const trimmed = responseText.trim();
  if (!trimmed) {
    return "CAPACITY_EXCEEDED";
  }

  try {
    const parsed = JSON.parse(trimmed) as {
      error?: { code?: string };
      code?: string;
    };
    const apiCode = parsed.error?.code ?? parsed.code ?? "";
    if (MONTHLY_USAGE_API_CODES.has(apiCode)) {
      return "MONTHLY_USAGE_EXCEEDED";
    }
  } catch {
    // non-JSON — fall through to substring match
  }

  if (
    trimmed.includes("NWRTC_MONTHLY_USAGE_EXCEEDED") ||
    trimmed.includes("MONTHLY_USAGE_EXCEEDED")
  ) {
    return "MONTHLY_USAGE_EXCEEDED";
  }

  return "CAPACITY_EXCEEDED";
}

function emitProvisionError(
  options: StartSessionOptions,
  input: {
    code: string;
    message: string;
    sessionId?: string;
  },
): void {
  emitSessionError(
    options.onSessionError,
    createLocalSessionError({
      code: mapProvisioningFailureCode(input.code),
      message: input.message,
      sessionId: input.sessionId ?? options.projectId,
      projectId: options.projectId,
      buildId: options.buildId,
    }),
  );
}

/**
 * POST /v1/sessions with async=true and poll GET until ready or failed.
 * `apiBase` should point at the session-service root, e.g. https://sessions.voicethere.dev/v1
 */
export async function startSession(
  options: StartSessionOptions,
): Promise<StartSessionResult> {
  assertCustomerContext(options.customerContext);
  assertEndUserOptions(options);
  const apiBase = options.apiBase.replace(/\/$/, "");
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...options.headers,
  };

  const buildBody = () => ({
    project_id: options.projectId,
    build_id: options.buildId,
    ...(options.customerContext !== undefined
      ? { customer_context: options.customerContext }
      : {}),
    ...(options.endUserToken !== undefined
      ? { end_user_token: options.endUserToken }
      : {}),
    ...(options.endUser !== undefined ? { end_user: options.endUser } : {}),
    ...visitorField(),
    async: options.async ?? true,
    wait_for_capacity: options.waitForCapacity ?? true,
  });
  const visitorField = (): { visitor_id?: string } => {
    const visitorId = options.resolveVisitorId
      ? options.resolveVisitorId()
      : options.visitorId;
    return visitorId !== undefined && visitorId !== null
      ? { visitor_id: visitorId }
      : {};
  };

  if (options.signal?.aborted) {
    throw options.signal.reason instanceof Error
      ? options.signal.reason
      : new DOMException("startSession aborted", "AbortError");
  }

  // The body is built again for every attempt, so an automatic retry never
  // sends a visitor ID the visitor has withdrawn consent for.
  let logged = false;
  const res = await fetchSessionApi(
    `${apiBase}/sessions`,
    () => {
      const body = buildBody();
      if (!logged) {
        logged = true;
        // The visitor ID is never logged.
        const loggedBody =
          "visitor_id" in body ? { ...body, visitor_id: "[set]" } : body;
        options.debug?.info(
          "provision",
          "post_sessions",
          JSON.stringify(loggedBody),
        );
      }
      return {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: options.signal,
      };
    },
    { debug: options.debug, label: "POST /sessions", signal: options.signal },
  );

  if (res.status === 200) {
    const sync = (await res.json()) as SessionCredentials & {
      project_id?: string;
      build_id?: string;
    };
    return {
      ok: true,
      credentials: {
        session_id: sync.session_id,
        mode: sync.mode ?? ProvisionedRunnerModeType.Voice,
        join_token: sync.join_token,
        signaling_url: sync.signaling_url,
        room_id: sync.room_id,
        ice_servers: sync.ice_servers,
        expires_at: sync.expires_at,
      },
      jobId: sync.session_id,
      buildId: sync.build_id ?? null,
    };
  }

  if (res.status === 429) {
    const text = await res.text().catch(() => "");
    const code = resolvePostSessions429FailureCode(text);
    const reason =
      code === "MONTHLY_USAGE_EXCEEDED"
        ? "monthly usage exceeded"
        : "capacity exceeded";
    const message = `POST /sessions ${reason} (${res.status}): ${text}`;
    emitProvisionError(options, {
      code,
      message,
    });
    return {
      ok: false,
      code,
      message,
    };
  }

  if (res.status !== 202) {
    const text = await res.text().catch(() => "");
    const message = `POST /sessions failed (${res.status}): ${text}`;
    emitProvisionError(options, { code: "HTTP_ERROR", message });
    return {
      ok: false,
      code: "HTTP_ERROR",
      message,
      httpStatus: res.status,
    };
  }

  const accepted = (await res.json()) as { session_id: string };
  return pollSessionStatus({
    apiBase,
    jobId: accepted.session_id,
    headers,
    pollIntervalMs: options.pollIntervalMs ?? 1000,
    pollTimeoutMs: options.pollTimeoutMs ?? 120_000,
    onStatus: options.onStatus,
    onQueuePosition: options.onQueuePosition,
    onSessionError: options.onSessionError,
    debug: options.debug,
    signal: options.signal,
  });
}
