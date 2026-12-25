import { afterEach, describe, expect, it } from "vitest";

import { createDebugConsole } from "./debug-console.js";
import {
  connectBrowserVoiceSession,
  VOICE_CONTROL_CHANNEL_LABEL,
  VOICE_SYNC_CHANNEL_LABEL,
  VOICE_AGENT_SERVER_PEER_ID,
} from "./browser-voice-session.js";
import type { WebRtcRuntime } from "./webrtc-runtime.js";

class MockWebSocket {
  static OPEN = 1;
  static instances: MockWebSocket[] = [];

  readonly url: string;
  readyState = MockWebSocket.OPEN;
  onopen: ((event: unknown) => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  onclose: ((event: unknown) => void) | null = null;
  sent: string[] = [];

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
    queueMicrotask(() => this.onopen?.({}));
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    this.readyState = 3;
    this.onclose?.({});
  }
}

class MockDataChannel {
  readonly label: string;
  readyState: RTCDataChannelState = "connecting";
  binaryType: BinaryType = "arraybuffer";
  onopen: ((event: unknown) => void) | null = null;
  onclose: ((event: unknown) => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;

  constructor(label: string) {
    this.label = label;
  }

  open(): void {
    this.readyState = "open";
    this.onopen?.({});
  }

  send(_data: unknown): void {}
  close(): void {}
}

class MockPeerConnection {
  static instances: MockPeerConnection[] = [];

  localDescription: RTCSessionDescriptionInit | null = null;
  remoteDescription: RTCSessionDescriptionInit | null = null;
  connectionState: RTCPeerConnectionState = "new";
  iceConnectionState: RTCIceConnectionState = "new";
  iceGatheringState: RTCIceGatheringState = "new";
  ontrack: ((event: RTCTrackEvent) => void) | null = null;
  ondatachannel: ((event: RTCDataChannelEvent) => void) | null = null;
  onicecandidate: ((event: RTCPeerConnectionIceEvent) => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  oniceconnectionstatechange: (() => void) | null = null;
  onicegatheringstatechange: (() => void) | null = null;

  constructor(_config?: RTCConfiguration) {
    MockPeerConnection.instances.push(this);
  }

  addTrack(): RTCRtpSender {
    return {} as RTCRtpSender;
  }

  async setRemoteDescription(
    description: RTCSessionDescriptionInit,
  ): Promise<void> {
    this.remoteDescription = description;
  }

  async addIceCandidate(_candidate: RTCIceCandidateInit): Promise<void> {}

  async createAnswer(): Promise<RTCSessionDescriptionInit> {
    return { type: "answer", sdp: "v=0\r\na=ice-ufrag:local\r\n" };
  }

  async setLocalDescription(
    description: RTCSessionDescriptionInit,
  ): Promise<void> {
    this.localDescription = description;
    this.iceGatheringState = "complete";
    this.onicegatheringstatechange?.();
  }

  connect(): void {
    this.connectionState = "connected";
    this.onconnectionstatechange?.();
  }

  close(): void {
    this.connectionState = "closed";
  }
}

const runtime: WebRtcRuntime = {
  WebSocket: MockWebSocket as unknown as WebRtcRuntime["WebSocket"],
  RTCPeerConnection:
    MockPeerConnection as unknown as WebRtcRuntime["RTCPeerConnection"],
};

const credentials = {
  session_id: "session-1",
  mode: "data" as const,
  room_id: "room-1",
  join_token: "join",
  signaling_url: "ws://127.0.0.1:8080/ws",
  ice_servers: [],
  expires_at: new Date(Date.now() + 60_000).toISOString(),
};

function sendOffer(ws: MockWebSocket): void {
  ws.onmessage?.({
    data: JSON.stringify({
      type: "offer",
      peerId: VOICE_AGENT_SERVER_PEER_ID,
      sdp: {
        type: "offer",
        sdp: "v=0\r\na=ice-ufrag:server\r\na=ice-pwd:secret\r\n",
      },
    }),
  });
}

function openDataChannels(pc: MockPeerConnection): void {
  const control = new MockDataChannel(VOICE_CONTROL_CHANNEL_LABEL);
  const sync = new MockDataChannel(VOICE_SYNC_CHANNEL_LABEL);
  pc.ondatachannel?.({ channel: control } as RTCDataChannelEvent);
  pc.ondatachannel?.({ channel: sync } as RTCDataChannelEvent);
  pc.connect();
  control.open();
  sync.open();
}

function joinFrames(ws: MockWebSocket): Record<string, unknown>[] {
  return ws.sent
    .map((raw) => JSON.parse(raw) as Record<string, unknown>)
    .filter((frame) => frame.type === "join");
}

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe("connectBrowserVoiceSession peerKey", () => {
  afterEach(() => {
    MockWebSocket.instances = [];
    MockPeerConnection.instances = [];
  });

  it("sends a 64-hex peerKey on the join frame", async () => {
    await connectBrowserVoiceSession({
      credentials,
      requestMic: false,
      readiness: "data",
      runtime,
    });
    const frames = joinFrames(MockWebSocket.instances[0]);
    expect(frames).toHaveLength(1);
    expect(frames[0].peerKey).toMatch(/^[0-9a-f]{64}$/);
  });

  it("sends the same peerKey when the same session reconnects", async () => {
    const session = await connectBrowserVoiceSession({
      credentials,
      requestMic: false,
      readiness: "data",
      runtime,
    });
    sendOffer(MockWebSocket.instances[0]);
    await flush();
    openDataChannels(MockPeerConnection.instances[0]);
    await session.waitForConnected(1_000);

    await session.reconnect();
    await flush();

    expect(MockWebSocket.instances.length).toBeGreaterThanOrEqual(2);
    const first = joinFrames(MockWebSocket.instances[0])[0];
    const second = joinFrames(MockWebSocket.instances.at(-1)!)[0];
    expect(second.peerKey).toBe(first.peerKey);
  });

  it("gives two sessions different peerKeys", async () => {
    await connectBrowserVoiceSession({
      credentials,
      requestMic: false,
      readiness: "data",
      runtime,
    });
    await connectBrowserVoiceSession({
      credentials,
      requestMic: false,
      readiness: "data",
      runtime,
    });
    const a = joinFrames(MockWebSocket.instances[0])[0].peerKey;
    const b = joinFrames(MockWebSocket.instances[1])[0].peerKey;
    expect(a).not.toBe(b);
  });

  it("sends the peerKey option as given", async () => {
    await connectBrowserVoiceSession({
      credentials,
      requestMic: false,
      readiness: "data",
      runtime,
      peerKey: "caller_key-0123456789",
    });
    expect(joinFrames(MockWebSocket.instances[0])[0].peerKey).toBe(
      "caller_key-0123456789",
    );
  });

  it.each([
    ["too short", "short-key"],
    ["too long", "a".repeat(257)],
    ["bad characters", "has spaces in the key!!"],
    ["empty", ""],
  ])("rejects a peerKey that is %s with a TypeError that omits the key", async (_label, key) => {
    let error: unknown;
    try {
      await connectBrowserVoiceSession({
        credentials,
        requestMic: false,
        readiness: "data",
        runtime,
        peerKey: key,
      });
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(TypeError);
    if (key.length > 0) {
      expect((error as TypeError).message).not.toContain(key);
    }
    expect(MockWebSocket.instances).toHaveLength(0);
  });

  it("keeps the peerKey out of the debug export", async () => {
    const debug = createDebugConsole();
    const key = "debug_check_key_0123456789";
    await connectBrowserVoiceSession({
      credentials,
      requestMic: false,
      readiness: "data",
      runtime,
      peerKey: key,
      onDebugEvent: debug,
    });
    const sentKey = joinFrames(MockWebSocket.instances[0])[0].peerKey;
    expect(sentKey).toBe(key);
    expect(debug.exportText()).not.toContain(key);
    expect(JSON.stringify(debug.events())).not.toContain(key);
  });
});
