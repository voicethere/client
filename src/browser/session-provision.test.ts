import { afterEach, describe, expect, it, vi } from "vitest";

import {
  clampSessionPollRetryAfterMs,
  computeSessionPollDelayMs,
  pollSessionStatus,
  SESSION_POLL_INTERVAL_CAP_MS,
  SESSION_POLL_RETRY_AFTER_MAX_MS,
  SESSION_POLL_RETRY_AFTER_MIN_MS,
  shouldResetSessionPollBackoff,
} from "./session-provision-poll.js";
import {
  isCapacityWaitStatus,
  isTerminalSessionJobStatus,
  resolvePostSessions429FailureCode,
  startSession,
  CustomerContextTooLargeError,
  MAX_CUSTOMER_CONTEXT_BYTES,
  type SessionStatusResponse,
} from "./session-provision.js";

const PROJECT_ID = "550e8400-e29b-41d4-a716-446655440000";

function baseStatus(
  overrides: Partial<SessionStatusResponse> = {},
): SessionStatusResponse {
  return {
    session_id: "job-1",
    status: "queued",
    project_id: PROJECT_ID,
    build_id: null,
    created_at: "2026-07-01T10:00:00.000Z",
    updated_at: "2026-07-01T10:00:00.000Z",
    ...overrides,
  };
}

describe("session provision state machine", () => {
  it("treats ready and failed as terminal", () => {
    expect(isTerminalSessionJobStatus("ready")).toBe(true);
    expect(isTerminalSessionJobStatus("failed")).toBe(true);
    expect(isTerminalSessionJobStatus("queued")).toBe(false);
    expect(isTerminalSessionJobStatus("waiting")).toBe(false);
    expect(isTerminalSessionJobStatus("provisioning")).toBe(false);
  });

  it("detects capacity wait polling status", () => {
    const waiting: SessionStatusResponse = {
      session_id: "job-1",
      status: "waiting",
      project_id: PROJECT_ID,
      build_id: null,
      queue_position: 2,
      waiting_since: "2026-07-01T10:00:00.000Z",
      waiting_expires_at: "2026-07-01T12:00:00.000Z",
      estimated_wait_seconds: 120,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    expect(isCapacityWaitStatus(waiting)).toBe(true);
    expect(isCapacityWaitStatus({ ...waiting, status: "provisioning" })).toBe(
      false,
    );
  });
});

describe("adaptive session poll scheduling", () => {
  it("progresses backoff 1s → 2s → 3s → 5s with default base", () => {
    expect(
      computeSessionPollDelayMs({
        baseIntervalMs: 1000,
        attemptIndex: 0,
        jitter: false,
      }),
    ).toBe(1000);
    expect(
      computeSessionPollDelayMs({
        baseIntervalMs: 1000,
        attemptIndex: 1,
        jitter: false,
      }),
    ).toBe(2000);
    expect(
      computeSessionPollDelayMs({
        baseIntervalMs: 1000,
        attemptIndex: 2,
        jitter: false,
      }),
    ).toBe(3000);
    expect(
      computeSessionPollDelayMs({
        baseIntervalMs: 1000,
        attemptIndex: 3,
        jitter: false,
      }),
    ).toBe(5000);
    expect(
      computeSessionPollDelayMs({
        baseIntervalMs: 1000,
        attemptIndex: 9,
        jitter: false,
      }),
    ).toBe(SESSION_POLL_INTERVAL_CAP_MS);
  });

  it("caps delay at 5s even when base * multiplier exceeds cap", () => {
    expect(
      computeSessionPollDelayMs({
        baseIntervalMs: 2000,
        attemptIndex: 3,
        jitter: false,
      }),
    ).toBe(SESSION_POLL_INTERVAL_CAP_MS);
  });

  it("scales progression with pollIntervalMs base", () => {
    expect(
      computeSessionPollDelayMs({
        baseIntervalMs: 500,
        attemptIndex: 1,
        jitter: false,
      }),
    ).toBe(1000);
  });

  it("resets backoff when status or queue position changes", () => {
    expect(
      shouldResetSessionPollBackoff(
        { status: "queued", queuePosition: null },
        { status: "provisioning", queuePosition: null },
      ),
    ).toBe(true);
    expect(
      shouldResetSessionPollBackoff(
        { status: "waiting", queuePosition: 4 },
        { status: "waiting", queuePosition: 3 },
      ),
    ).toBe(true);
    expect(
      shouldResetSessionPollBackoff(
        { status: "provisioning", queuePosition: null },
        { status: "provisioning", queuePosition: null },
      ),
    ).toBe(false);
    expect(shouldResetSessionPollBackoff(null, { status: "queued" })).toBe(
      false,
    );
  });

  it("honors retry_after_ms within min/max bounds", () => {
    expect(clampSessionPollRetryAfterMs(50)).toBe(
      SESSION_POLL_RETRY_AFTER_MIN_MS,
    );
    expect(clampSessionPollRetryAfterMs(60_000)).toBe(
      SESSION_POLL_RETRY_AFTER_MAX_MS,
    );
    expect(
      computeSessionPollDelayMs({
        baseIntervalMs: 1000,
        attemptIndex: 0,
        retryAfterMs: 1800,
        jitter: false,
      }),
    ).toBe(1800);
    expect(
      computeSessionPollDelayMs({
        baseIntervalMs: 1000,
        attemptIndex: 5,
        retryAfterMs: 80,
        jitter: false,
      }),
    ).toBe(SESSION_POLL_RETRY_AFTER_MIN_MS);
  });

  it("applies deterministic jitter when random is injected", () => {
    expect(
      computeSessionPollDelayMs({
        baseIntervalMs: 1000,
        attemptIndex: 0,
        random: () => 0,
      }),
    ).toBe(900);
    expect(
      computeSessionPollDelayMs({
        baseIntervalMs: 1000,
        attemptIndex: 0,
        random: () => 1,
      }),
    ).toBe(1100);
  });
});

describe("pollSessionStatus integration", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns immediately on terminal ready without sleeping", async () => {
    const sleep = vi.fn(async () => undefined);
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () =>
        baseStatus({
          status: "ready",
          credentials: {
            session_id: "job-1",
            mode: "voice",
            join_token: "token",
            signaling_url: "wss://sig.example/ws",
            room_id: "room-1",
            ice_servers: [],
            expires_at: "2026-07-01T11:00:00.000Z",
          },
        }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await pollSessionStatus({
      apiBase: "https://sessions.example/v1",
      jobId: "job-1",
      headers: {},
      pollIntervalMs: 1000,
      pollTimeoutMs: 120_000,
      runtime: {
        sleep,
        now: () => 0,
        random: () => 0.5,
      },
    });

    expect(result.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it("times out after pollTimeoutMs with adaptive sleeps", async () => {
    let now = 0;
    const sleep = vi.fn(async (ms: number) => {
      now += ms;
    });
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => baseStatus({ status: "provisioning" }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await pollSessionStatus({
      apiBase: "https://sessions.example/v1",
      jobId: "job-1",
      headers: {},
      pollIntervalMs: 1000,
      pollTimeoutMs: 10_000,
      runtime: {
        sleep,
        now: () => now,
        random: () => 0.5,
      },
    });

    expect(result).toEqual({
      ok: false,
      code: "TIMEOUT",
      message: "Session provisioning timed out",
    });
    expect(fetchMock.mock.calls.length).toBeGreaterThan(1);
    expect(fetchMock.mock.calls.length).toBeLessThan(10);
    expect(sleep).toHaveBeenCalled();
  });

  it("resets backoff when queue position changes", async () => {
    const delays: number[] = [];
    let now = 0;
    const sleep = vi.fn(async (ms: number) => {
      delays.push(ms);
      now += ms;
    });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => baseStatus({ status: "waiting", queue_position: 3 }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => baseStatus({ status: "waiting", queue_position: 2 }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () =>
          baseStatus({
            status: "ready",
            credentials: {
              session_id: "job-1",
              mode: "voice",
              join_token: "token",
              signaling_url: "wss://sig.example/ws",
              room_id: "room-1",
              ice_servers: [],
              expires_at: "2026-07-01T11:00:00.000Z",
            },
          }),
      });
    vi.stubGlobal("fetch", fetchMock);

    const result = await pollSessionStatus({
      apiBase: "https://sessions.example/v1",
      jobId: "job-1",
      headers: {},
      pollIntervalMs: 1000,
      pollTimeoutMs: 120_000,
      runtime: {
        sleep,
        now: () => now,
        random: () => 0.5,
      },
    });

    expect(result.ok).toBe(true);
    expect(delays[0]).toBe(1000);
    expect(delays[1]).toBe(1000);
  });
});

describe("resolvePostSessions429FailureCode", () => {
  it("maps NWRTC_MONTHLY_USAGE_EXCEEDED JSON to MONTHLY_USAGE_EXCEEDED", () => {
    const body = JSON.stringify({
      error: {
        code: "NWRTC_MONTHLY_USAGE_EXCEEDED",
        message: "Monthly usage credits exhausted for this project.",
      },
    });
    expect(resolvePostSessions429FailureCode(body)).toBe(
      "MONTHLY_USAGE_EXCEEDED",
    );
  });

  it("maps MONTHLY_USAGE_EXCEEDED JSON to MONTHLY_USAGE_EXCEEDED", () => {
    const body = JSON.stringify({
      error: {
        code: "MONTHLY_USAGE_EXCEEDED",
        message: "Monthly usage credits exhausted.",
      },
    });
    expect(resolvePostSessions429FailureCode(body)).toBe(
      "MONTHLY_USAGE_EXCEEDED",
    );
  });

  it("maps capacity and other 429 bodies to CAPACITY_EXCEEDED", () => {
    expect(
      resolvePostSessions429FailureCode(
        JSON.stringify({ error: { code: "CAPACITY_EXCEEDED" } }),
      ),
    ).toBe("CAPACITY_EXCEEDED");
    expect(resolvePostSessions429FailureCode("queue full")).toBe(
      "CAPACITY_EXCEEDED",
    );
    expect(resolvePostSessions429FailureCode("")).toBe("CAPACITY_EXCEEDED");
  });
});

describe("startSession POST /sessions 429", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("does not send X-Project-Id on POST /sessions", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 429,
      text: async () => "capacity",
    });
    vi.stubGlobal("fetch", fetchMock);

    await startSession({
      apiBase: "https://sessions.example/v1",
      projectId: PROJECT_ID,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as [
      string,
      { headers: Record<string, string> },
    ];
    expect(init.headers["X-Project-Id"]).toBeUndefined();
    expect(init.headers["Content-Type"]).toBe("application/json");
  });

  it("returns MONTHLY_USAGE_EXCEEDED when API body says NWRTC_MONTHLY_USAGE_EXCEEDED", async () => {
    const body = JSON.stringify({
      error: {
        code: "NWRTC_MONTHLY_USAGE_EXCEEDED",
        message: "Monthly usage credits exhausted for this project.",
      },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 429,
        text: async () => body,
      }),
    );

    const result = await startSession({
      apiBase: "https://sessions.example/v1",
      projectId: PROJECT_ID,
    });

    expect(result).toEqual({
      ok: false,
      code: "MONTHLY_USAGE_EXCEEDED",
      message: `POST /sessions monthly usage exceeded (429): ${body}`,
    });
  });

  it("returns CAPACITY_EXCEEDED for other 429 bodies", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 429,
        text: async () => "queue full",
      }),
    );

    const result = await startSession({
      apiBase: "https://sessions.example/v1",
      projectId: PROJECT_ID,
    });

    expect(result).toEqual({
      ok: false,
      code: "CAPACITY_EXCEEDED",
      message: "POST /sessions capacity exceeded (429): queue full",
    });
  });
});

describe("startSession adaptive polling", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("polls with 202 acceptance until ready", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 202,
        json: async () => ({ session_id: "job-1" }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => baseStatus({ status: "queued" }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () =>
          baseStatus({
            status: "ready",
            credentials: {
              session_id: "job-1",
              mode: "voice",
              join_token: "token",
              signaling_url: "wss://sig.example/ws",
              room_id: "room-1",
              ice_servers: [],
              expires_at: "2026-07-01T11:00:00.000Z",
            },
          }),
      });
    vi.stubGlobal("fetch", fetchMock);

    let now = 0;
    const originalSetTimeout = globalThis.setTimeout;
    vi.spyOn(globalThis, "setTimeout").mockImplementation(((
      handler: TimerHandler,
      timeout?: number,
    ) => {
      now += timeout ?? 0;
      if (typeof handler === "function") {
        handler();
      }
      return 0 as unknown as ReturnType<typeof setTimeout>;
    }) as typeof setTimeout);

    const result = await startSession({
      apiBase: "https://sessions.example/v1",
      projectId: PROJECT_ID,
      pollIntervalMs: 1000,
    });

    globalThis.setTimeout = originalSetTimeout;

    expect(result.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});

describe("startSession customerContext and buildId", () => {
  const credentials = {
    session_id: "job-1",
    mode: "voice",
    join_token: "token",
    signaling_url: "wss://sig.example/ws",
    room_id: "room-1",
    ice_servers: [],
    expires_at: "2026-07-01T11:00:00.000Z",
  };
  const baseOptions = {
    apiBase: "https://sessions.example/v1",
    projectId: PROJECT_ID,
    pollIntervalMs: 1,
  };

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function stubFetch(statusBuildId: string | null | undefined) {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        status: 202,
        ok: true,
        json: async () => ({ session_id: "job-1" }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => {
          const status = baseStatus({ status: "ready", credentials });
          if (statusBuildId === undefined) {
            delete (status as Partial<SessionStatusResponse>).build_id;
          } else {
            status.build_id = statusBuildId;
          }
          return status;
        },
      });
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  function postedBody(fetchMock: ReturnType<typeof vi.fn>) {
    return JSON.parse(fetchMock.mock.calls[0][1].body as string);
  }

  it("sends customer_context in the start body when given", async () => {
    const fetchMock = stubFetch("build-7");
    const result = await startSession({
      ...baseOptions,
      customerContext: { plan: "beta", n: 1 },
    });
    expect(postedBody(fetchMock).customer_context).toEqual({
      plan: "beta",
      n: 1,
    });
    expect(result.ok && result.buildId).toBe("build-7");
  });

  it("omits customer_context when not given", async () => {
    const fetchMock = stubFetch("build-7");
    await startSession(baseOptions);
    expect("customer_context" in postedBody(fetchMock)).toBe(false);
  });

  it("reports buildId null when the server does not send build_id", async () => {
    stubFetch(undefined);
    const result = await startSession(baseOptions);
    expect(result.ok && result.buildId).toBeNull();
  });

  it("reads buildId from a synchronous 200 response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        status: 200,
        ok: true,
        json: async () => ({ ...credentials, build_id: "build-9" }),
      }),
    );
    const result = await startSession({ ...baseOptions, async: false });
    expect(result.ok && result.buildId).toBe("build-9");
  });

  it("throws customer_context_too_large before any request", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const overhead = JSON.stringify({ k: "" }).length;
    const tooBig = { k: "x".repeat(MAX_CUSTOMER_CONTEXT_BYTES - overhead + 1) };
    expect(new TextEncoder().encode(JSON.stringify(tooBig)).length).toBe(4097);
    const error = await startSession({
      ...baseOptions,
      customerContext: tooBig,
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CustomerContextTooLargeError);
    expect((error as CustomerContextTooLargeError).code).toBe(
      "customer_context_too_large",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("accepts a context of exactly the limit", async () => {
    stubFetch("b");
    const overhead = JSON.stringify({ k: "" }).length;
    const exact = { k: "x".repeat(MAX_CUSTOMER_CONTEXT_BYTES - overhead) };
    const result = await startSession({
      ...baseOptions,
      customerContext: exact,
    });
    expect(result.ok).toBe(true);
  });
});

describe("startSession end-user options", () => {
  const baseOptions = {
    apiBase: "https://sessions.example/v1",
    projectId: PROJECT_ID,
    pollIntervalMs: 1,
  };

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function stubSyncFetch() {
    const fetchMock = vi.fn().mockResolvedValue({
      status: 200,
      json: async () => ({
        session_id: "orch-1",
        mode: "voice",
        join_token: "jt",
        signaling_url: "wss://sig.example/ws",
        room_id: "room-1",
        ice_servers: [],
        expires_at: "2026-07-01T11:00:00.000Z",
      }),
    });
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  function posted(fetchMock: ReturnType<typeof vi.fn>) {
    return JSON.parse(
      (fetchMock.mock.calls[0]![1] as { body: string }).body,
    ) as Record<string, unknown>;
  }

  it("sends endUserToken as end_user_token", async () => {
    const fetchMock = stubSyncFetch();
    await startSession({ ...baseOptions, endUserToken: "tok" });
    const body = posted(fetchMock);
    expect(body.end_user_token).toBe("tok");
    expect("end_user" in body).toBe(false);
  });

  it("sends endUser as end_user", async () => {
    const fetchMock = stubSyncFetch();
    await startSession({ ...baseOptions, endUser: { id: "u1" } });
    expect(posted(fetchMock).end_user).toEqual({ id: "u1" });
  });

  it("throws TypeError before any request when both are set", async () => {
    const fetchMock = stubSyncFetch();
    const error = await startSession({
      ...baseOptions,
      endUserToken: "tok",
      endUser: { id: "u1" },
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TypeError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("startSession visitor ID", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const postBody = (fetchMock: ReturnType<typeof vi.fn>) =>
    JSON.parse(
      (fetchMock.mock.calls[0] as [string, { body: string }])[1].body,
    ) as Record<string, unknown>;

  it("without visitorId the request body is exactly the one from before", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue({ status: 429, text: async () => "capacity" });
    vi.stubGlobal("fetch", fetchMock);

    await startSession({
      apiBase: "https://sessions.example/v1",
      projectId: PROJECT_ID,
    });

    expect(postBody(fetchMock)).toEqual({
      project_id: PROJECT_ID,
      async: true,
      wait_for_capacity: true,
    });
  });

  it("a retried request builds the body again: withdrawn consent is respected", async () => {
    const visitorId = `v1_${"7".repeat(32)}`;
    let consent = true;
    const bodies: Array<Record<string, unknown>> = [];
    const fetchMock = vi.fn(async (_url: string, init: { body: string }) => {
      bodies.push(JSON.parse(init.body) as Record<string, unknown>);
      if (bodies.length === 1) {
        // Consent is withdrawn while the first attempt fails.
        consent = false;
        throw new TypeError("fetch failed");
      }
      return { status: 429, text: async () => "capacity" };
    });
    vi.stubGlobal("fetch", fetchMock);

    await startSession({
      apiBase: "https://sessions.example/v1",
      projectId: PROJECT_ID,
      resolveVisitorId: () => (consent ? visitorId : null),
    });

    expect(bodies).toHaveLength(2);
    expect(bodies[0]!.visitor_id).toBe(visitorId);
    expect(bodies[1]).not.toHaveProperty("visitor_id");
  });

  it("sends visitorId as visitor_id and never logs it", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue({ status: 429, text: async () => "capacity" });
    vi.stubGlobal("fetch", fetchMock);
    const visitorId = `v1_${"d".repeat(32)}`;
    const logged: string[] = [];
    const debug = {
      debug: (...args: unknown[]) => logged.push(args.join(" ")),
      info: (...args: unknown[]) => logged.push(args.join(" ")),
      warn: (...args: unknown[]) => logged.push(args.join(" ")),
      error: (...args: unknown[]) => logged.push(args.join(" ")),
    };

    await startSession({
      apiBase: "https://sessions.example/v1",
      projectId: PROJECT_ID,
      visitorId,
      debug: debug as never,
    });

    expect(postBody(fetchMock).visitor_id).toBe(visitorId);
    expect(logged.length).toBeGreaterThan(0);
    expect(logged.join("\n")).not.toContain(visitorId);
  });
});
