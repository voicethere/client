/**
 * The client's Node runtime against a real @node-webrtc-rust/sdk server peer: what the server
 * receives on voice-control when the runner does not announce the gate.
 *
 * With `@node-webrtc-rust/sdk` 0.34.0 or newer the Node runtime reads the `protocol` of the control
 * channel, so it sends `client_ready_pending` / `client_ready` when the server announces
 * `client-ready`, and stays silent when it does not. The Chromium side is covered in
 * test/browser-stereo/client-ready.spec.ts.
 */
import { afterEach, describe, expect, it } from "vitest";

import { connectBrowserVoiceSession } from "../src/browser/browser-voice-session.ts";
import { createNodeWebRtcRuntime } from "../src/node/index.ts";

import {
  startControlPeer,
  type ControlPeer,
} from "./helpers/real-control-peer.ts";

const BARRIER = { type: "test_barrier" };
const CUSTOMER_CONTEXT = { plan: "pro" };

type Closable = { close?: () => unknown };
const toClose: Closable[] = [];
const peers: ControlPeer[] = [];

afterEach(async () => {
  for (const s of toClose.splice(0)) await s.close?.();
  for (const p of peers.splice(0)) await p.close();
});

async function run(options: {
  room: string;
  protocol: string;
  audio: boolean;
  customerContext?: Record<string, unknown>;
  /** Send the barrier only after `client_ready` arrived (audio_flowing needs RTP first). */
  afterReady?: boolean;
}): Promise<Array<Record<string, unknown>>> {
  const peer = await startControlPeer({
    room: options.room,
    protocol: options.protocol,
    audio: options.audio,
  });
  peers.push(peer);
  const session = await connectBrowserVoiceSession({
    credentials: {
      session_id: options.room,
      mode: options.audio ? "voice+data" : "data-only",
      join_token: "",
      signaling_url: peer.wsUrl,
      room_id: options.room,
      ice_servers: [],
      expires_at: "",
    } as never,
    peerId: `client-${options.room}`,
    requestMic: false,
    runtime: createNodeWebRtcRuntime(),
    ...(options.customerContext
      ? { customerContext: options.customerContext }
      : {}),
  });
  toClose.push(session as Closable);
  // The barrier is an application message: it waits for the control channel and goes out after
  // everything the client sends on its own when the channel opens.
  if (options.afterReady)
    await waitFor(
      "client_ready",
      () => peer.received.some((m) => m.type === "client_ready"),
      peer.received,
    );
  session.sendToAgent(BARRIER);
  await waitFor(
    "the barrier message",
    () => peer.received.some((m) => m.type === BARRIER.type),
    peer.received,
  );
  return [...peer.received];
}

async function waitFor(
  what: string,
  predicate: () => boolean,
  received: Array<Record<string, unknown>>,
  timeoutMs = 20_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline)
      throw new Error(
        `timed out after ${timeoutMs} ms waiting for ${what} on voice-control; received: ${JSON.stringify(received.map((m) => m.type))}`,
      );
    await new Promise((r) => setTimeout(r, 25));
  }
}

describe("client_ready against a real server peer (Node runtime)", () => {
  it("runner without the token: neither message reaches the server", async () => {
    const received = await run({
      room: "ready-legacy",
      protocol: "",
      audio: true,
      customerContext: CUSTOMER_CONTEXT,
    });
    expect(received.map((m) => m.type)).toEqual([
      "session_hello",
      BARRIER.type,
    ]);
  });

  it("runner with the token, audio: at most one pending, then one client_ready", async () => {
    const received = await run({
      room: "ready-audio",
      protocol: "client-ready",
      audio: true,
      afterReady: true,
    });
    const types = received.map((m) => m.type);
    const ready = received.filter((m) => m.type === "client_ready");
    expect(ready).toHaveLength(1);
    expect(ready[0]?.reason).toBe("audio_flowing");
    // At most one pending, and it comes before client_ready.
    expect([
      ["client_ready", BARRIER.type],
      ["client_ready_pending", "client_ready", BARRIER.type],
    ]).toContainEqual(types);
  });

  it("runner with the token, data-only: client_ready with no_audio, then the barrier", async () => {
    const received = await run({
      room: "ready-data",
      protocol: "client-ready",
      audio: false,
    });
    expect(received.map((m) => m.type)).toEqual(["client_ready", BARRIER.type]);
    expect(received[0]?.reason).toBe("no_audio");
  });

  it("session_hello comes first", async () => {
    const received = await run({
      room: "ready-hello",
      protocol: "client-ready",
      audio: true,
      customerContext: CUSTOMER_CONTEXT,
      afterReady: true,
    });
    const types = received.map((m) => m.type);
    expect(types[0]).toBe("session_hello");
    expect(types.filter((t) => t !== "client_ready_pending")).toEqual([
      "session_hello",
      "client_ready",
      BARRIER.type,
    ]);
    expect(types.filter((t) => t === "client_ready")).toHaveLength(1);
    expect(types[types.length - 1]).toBe(BARRIER.type);
  });
});
