import { afterEach, describe, expect, it, vi } from "vitest";

import {
  FakeChannel,
  FakePeer,
  FakeWebSocket,
  fakeRuntime,
  offerPeer,
  resetFakes,
} from "../../test/helpers/fake-webrtc.js";
import {
  BrowserSessionModeType,
  connectBrowserSession,
  type BrowserSessionMode,
  type ConnectBrowserSessionOptions,
} from "./browser-session.js";

const NOT_OPEN = "voice-control data channel is not open";
const QUEUE_FULL = /not open yet and its send queue is full/;

async function start(
  mode: BrowserSessionMode,
  extra: Partial<ConnectBrowserSessionOptions> = {},
) {
  const events: string[] = [];
  const log = (_source: string, name: string, detail?: string) => {
    events.push(`${name} ${detail ?? ""}`.trim());
  };
  const session = await connectBrowserSession({
    mode,
    credentials: {
      session_id: "session-1",
      mode: mode === BrowserSessionModeType.Chat ? "data" : mode,
      room_id: "room-1",
      join_token: "join",
      signaling_url: "ws://127.0.0.1:8080/ws",
      ice_servers: [],
      expires_at: new Date(Date.now() + 60_000).toISOString(),
    },
    runtime: fakeRuntime(),
    apiBase: "https://sessions.example/v1",
    projectId: "proj-1",
    onDebugEvent: { debug: log, info: log, warn: log, error: log },
    ...extra,
  } as ConnectBrowserSessionOptions);
  const queueEvents = () => events.filter((e) => e.startsWith("queued_"));
  return { session, queueEvents };
}

/** Audio ready, `waitForConnected()` resolved, control channel still connecting. */
async function voiceReady(extra: Partial<ConnectBrowserSessionOptions> = {}) {
  const started = await start(BrowserSessionModeType.Voice, extra);
  const peer = await offerPeer();
  const control = peer.addChannel(new FakeChannel("voice-control"));
  peer.audioReady();
  await started.session.waitForConnected(1_000);
  expect(started.session.getConnectionStatus()).toMatchObject({
    ready: true,
    controlChannelOpen: false,
  });
  return { ...started, peer, control };
}

function stubIdentify(): void {
  const body = { end_user: { id: "u-1", verified: true }, result: "updated" };
  vi.stubGlobal("fetch", async () => ({
    status: 200,
    json: async () => body,
    text: async () => JSON.stringify(body),
  }));
}

describe("messages before the control channel opens", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    resetFakes();
  });

  it("sends everything in call order once the channel opens, after the hello", async () => {
    stubIdentify();
    const { session, control, queueEvents } = await voiceReady({
      customerContext: { plan: "pro" },
    });
    const payload = { type: "custom", n: 1 };
    session.sendToAgent(payload);
    payload.n = 2;
    session.sendChat("hi");
    const user = await session.identify({ endUserToken: "tok" });
    expect(user.result).toBe("updated");
    session.sendSpeak("say");
    expect(control.sent).toEqual([]);

    control.open();
    session.sendToAgent({ type: "later" });

    expect(control.json()).toEqual([
      { type: "session_hello", customer_context: { plan: "pro" } },
      { type: "custom", n: 1 },
      { type: "chat", text: "hi" },
      { type: "session_identity_refresh" },
      { type: "speak", text: "say" },
      { type: "later" },
    ]);
    expect(queueEvents()).toEqual(["queued_messages_sent count=4"]);
  });

  it("a send from the status callback of the opening channel keeps its place", async () => {
    let session: Awaited<ReturnType<typeof start>>["session"] | undefined;
    const ready = await voiceReady({
      customerContext: { a: 1 },
      onConnectionStatus: (status) => {
        if (status.controlChannelOpen) session?.sendToAgent({ type: "second" });
      },
    });
    session = ready.session;
    session.sendToAgent({ type: "first" });
    ready.control.open();
    expect(ready.control.json().map((m) => m.type)).toEqual([
      "session_hello",
      "first",
      "second",
    ]);
  });

  it("a channel that is handed over open sends once, also when its open event follows", async () => {
    const { session } = await start(BrowserSessionModeType.Voice, {
      customerContext: { a: 1 },
    });
    session.sendToAgent({ type: "first" });
    const peer = await offerPeer();
    const control = new FakeChannel("voice-control");
    control.readyState = "open";
    peer.addChannel(control);
    control.open();
    expect(control.json().map((m) => m.type)).toEqual([
      "session_hello",
      "first",
    ]);
  });

  it("copies queued binary data", async () => {
    const { session, control } = await voiceReady();
    const buffer = new Uint8Array([1, 2]).buffer;
    session.sendBinary(buffer);
    new Uint8Array(buffer)[0] = 9;
    control.open();
    expect(new Uint8Array(control.sent[0] as ArrayBuffer)).toEqual(
      new Uint8Array([1, 2]),
    );
  });

  it("throws at the call that exceeds the message count", async () => {
    const { session, control } = await voiceReady();
    for (let n = 0; n < 64; n += 1) session.sendToAgent({ n });
    expect(() => session.sendToAgent({ n: 64 })).toThrow(QUEUE_FULL);
    control.open();
    expect(control.json()).toEqual(
      Array.from({ length: 64 }, (_, n) => ({ n })),
    );
  });

  it("throws at the call that exceeds the total size, counted in UTF-8 bytes", async () => {
    const { session, control } = await voiceReady();
    // The chat message has 26 characters and 27 bytes.
    session.sendBinary(new Uint8Array(65_536 - 26));
    expect(() => session.sendChat("é")).toThrow(QUEUE_FULL);
    session.sendBinary(new Uint8Array(26));
    expect(() => session.sendBinary(new Uint8Array(1))).toThrow(QUEUE_FULL);
    control.open();
    expect(control.sent).toHaveLength(2);
  });

  it("validation errors throw at the call and leave the queue as it is", async () => {
    const { session, control, peer } = await voiceReady();
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(() => session.sendToAgent(cyclic)).toThrow(TypeError);
    peer.sctp = { maxMessageSize: 100 };
    expect(() => session.sendChat("x".repeat(100))).toThrow(
      /exceeds the data channel limit of 100 bytes/,
    );
    session.sendChat("ok");
    control.open();
    expect(control.json()).toEqual([{ type: "chat", text: "ok" }]);
  });

  it.each(["disconnect", "disconnectAsync", "logout"] as const)(
    "%s before the channel opens drops the queue with one event, later sends throw",
    async (end) => {
      const { session, control, queueEvents } = await voiceReady();
      session.sendChat("private text");
      session.sendChat("more");
      await session[end]();
      expect(queueEvents()).toEqual(["queued_messages_dropped count=2"]);
      expect(() => session.sendChat("late")).toThrow(NOT_OPEN);
      control.open();
      expect(control.sent).toEqual([]);
    },
  );

  it("a connection that fails for good drops the queue", async () => {
    const { session, peer, queueEvents } = await voiceReady({
      reconnectPolicy: "new-session",
    });
    session.sendChat("hi");
    peer.setState("failed");
    expect(queueEvents()).toEqual(["queued_messages_dropped count=1"]);
    expect(() => session.sendChat("late")).toThrow(NOT_OPEN);
  });

  it("a channel that was open and closed throws as before", async () => {
    const { session, control } = await voiceReady();
    control.open();
    control.readyState = "closed";
    control.onclose?.();
    expect(() => session.sendChat("x")).toThrow(NOT_OPEN);
    expect(() => session.sendToAgent({ type: "x" })).toThrow(NOT_OPEN);
  });

  describe("automatic reconnect", () => {
    async function rejoin(): Promise<FakePeer> {
      const sockets = FakeWebSocket.instances.length;
      for (let i = 0; i < 40; i += 1) {
        if (FakeWebSocket.instances.length > sockets) break;
        await vi.advanceTimersByTimeAsync(100);
      }
      expect(FakeWebSocket.instances.length).toBe(sockets + 1);
      return offerPeer();
    }

    it("throws while the connection is down, waits for the new channel, sends nothing twice", async () => {
      vi.useFakeTimers();
      const onReconnected = vi.fn();
      const { session, control, peer } = await voiceReady({
        customerContext: { a: 1 },
        maxIceRecoveryAttempts: 0,
        onReconnected,
      } as Partial<ConnectBrowserSessionOptions>);
      session.sendToAgent({ type: "early" });
      control.open();
      control.close();
      control.onclose?.();
      peer.setState("failed");
      expect(() => session.sendToAgent({ type: "down" })).toThrow(NOT_OPEN);

      const second = await rejoin();
      const newControl = second.addChannel(new FakeChannel("voice-control"));
      second.audioReady();
      expect(onReconnected).toHaveBeenCalledTimes(1);
      session.sendToAgent({ type: "one" });
      session.sendToAgent({ type: "two" });
      expect(newControl.sent).toEqual([]);
      newControl.open();
      session.sendToAgent({ type: "three" });

      expect(control.json().map((m) => m.type)).toEqual([
        "session_hello",
        "early",
      ]);
      expect(newControl.json().map((m) => m.type)).toEqual([
        "session_hello",
        "one",
        "two",
        "three",
      ]);
    });

    it("messages that never went out move on to the replacement connection", async () => {
      vi.useFakeTimers();
      const { session, control, peer, queueEvents } = await voiceReady({
        maxIceRecoveryAttempts: 0,
      } as Partial<ConnectBrowserSessionOptions>);
      session.sendToAgent({ type: "one" });
      peer.setState("failed");
      session.sendToAgent({ type: "two" });
      const second = await rejoin();
      const newControl = second.addChannel(new FakeChannel("voice-control"));
      second.audioReady();
      newControl.open();
      expect(control.sent).toEqual([]);
      expect(newControl.json().map((m) => m.type)).toEqual(["one", "two"]);
      expect(queueEvents()).toEqual(["queued_messages_sent count=2"]);
    });
  });

  it.each([BrowserSessionModeType.Chat, BrowserSessionModeType.VoiceAndData])(
    "mode %s is ready only with its channels: a send right after connect goes out directly",
    async (mode) => {
      const { session, queueEvents } = await start(mode);
      const peer = await offerPeer();
      const control = peer.addChannel(new FakeChannel("voice-control"));
      const sync = peer.addChannel(new FakeChannel("voicethere-sync"));
      peer.audioReady();
      let ready = false;
      const connected = session.waitForConnected(1_000).then(() => {
        ready = true;
      });
      await new Promise((resolve) => setTimeout(resolve, 5));
      expect(ready).toBe(false);
      control.open();
      sync.open();
      await connected;
      session.sendChat("hi");
      expect(control.json()).toEqual([{ type: "chat", text: "hi" }]);
      expect(queueEvents()).toEqual([]);
    },
  );
});
