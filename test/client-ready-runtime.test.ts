/**
 * The client's Node runtime against a real @node-webrtc-rust/sdk server peer: what the server
 * receives on voice-control when the runner does not announce the gate.
 *
 * The announced case is covered in Chromium (test/browser-stereo/client-ready.spec.ts). The Node
 * SDK does not report the `protocol` of a data channel it receives (it is always ""), so a Node
 * client cannot see the announcement yet.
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
  session.sendToAgent(BARRIER);
  await waitFor(() => peer.received.some((m) => m.type === BARRIER.type));
  return [...peer.received];
}

async function waitFor(
  predicate: () => boolean,
  timeoutMs = 20_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline)
      throw new Error(
        "timed out waiting for the barrier message on voice-control",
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
});
