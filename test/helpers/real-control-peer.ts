/**
 * A real `@node-webrtc-rust/sdk` server peer for the client's Node runtime.
 * It joins a signaling room as the voice agent server, offers a `voice-control` channel with a
 * chosen `protocol` (and an audio track unless data-only), and records the JSON it receives.
 */
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

import { LocalAudioTrack, RTCPeerConnection } from "@node-webrtc-rust/sdk";

import { VOICE_AGENT_SERVER_PEER_ID } from "../../src/browser/browser-voice-session.ts";

// The helpers package depends on its own signaling version; use the copy it resolves so the
// server and the client agree on the wire format (same approach as the stereo harness).
const requireFromHere = createRequire(import.meta.url);
const requireFromHelpers = createRequire(
  requireFromHere.resolve("@node-webrtc-rust/helpers"),
);
const signalingImported = (await import(
  pathToFileURL(requireFromHelpers.resolve("@node-webrtc-rust/signaling")).href
)) as Record<string, unknown> & { default?: Record<string, unknown> };
const signalingModule = (
  signalingImported.SignalingServer
    ? signalingImported
    : signalingImported.default
) as typeof import("@node-webrtc-rust/signaling");
const { SignalingServer, SignalingClient, autoNegotiate } = signalingModule;

export type ControlPeerOptions = {
  room: string;
  /** `protocol` of the control channel the server creates. */
  protocol: string;
  audio: boolean;
};

export type ControlPeer = {
  wsUrl: string;
  room: string;
  /** Every JSON message the server received on voice-control, in arrival order. */
  received: Array<Record<string, unknown>>;
  close(): Promise<void>;
};

export async function startControlPeer(
  options: ControlPeerOptions,
): Promise<ControlPeer> {
  const server = new SignalingServer({ port: 0 });
  await server.listen(0, "127.0.0.1");
  const wsUrl = `ws://127.0.0.1:${server.port}`;
  const pc = new RTCPeerConnection({ iceServers: [] });
  const received: ControlPeer["received"] = [];
  const control = pc.createDataChannel("voice-control", {
    ordered: true,
    protocol: options.protocol,
  });
  control.onmessage = (event) => {
    const data = (event as { data: unknown }).data;
    const text =
      typeof data === "string"
        ? data
        : Buffer.from(data as ArrayBuffer).toString("utf8");
    received.push(JSON.parse(text) as Record<string, unknown>);
  };
  pc.createDataChannel("voicethere-sync", { ordered: false });
  // A remote track is muted until its first RTP packet arrives, so the agent side sends silence.
  let stopped = false;
  let pump: Promise<void> | undefined;
  if (options.audio) {
    const agentOut = new LocalAudioTrack("agent-out", "voice-agent");
    await pc.addTrack(agentOut);
    pump = (async () => {
      const silence = Buffer.alloc(960 * 4);
      while (!stopped) {
        try {
          await agentOut.writeSample(silence, 20);
        } catch {
          /* the peer connection is not connected yet or is closing */
        }
        await new Promise((r) => setTimeout(r, 20));
      }
    })();
  }
  const signaling = new SignalingClient({
    url: wsUrl,
    room: options.room,
    peerId: VOICE_AGENT_SERVER_PEER_ID,
  });
  const teardown = autoNegotiate({ pc, signaling, polite: false });
  await signaling.connect();
  return {
    wsUrl,
    room: options.room,
    received,
    async close() {
      stopped = true;
      await pump;
      teardown();
      pc.close();
      signaling.disconnect();
      await server.close();
    },
  };
}
