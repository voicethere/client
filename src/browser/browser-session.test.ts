import { describe, expect, it, vi } from "vitest";

const { connectBrowserVoiceSession } = vi.hoisted(() => ({
  connectBrowserVoiceSession: vi.fn(),
}));

vi.mock("./browser-voice-session.js", () => ({
  connectBrowserVoiceSession,
}));

import { connectBrowserSession } from "./browser-session.js";

describe("connectBrowserSession", () => {
  it("forwards onAgentAudioTrack, onBinaryMessage, and onSyncBinaryMessage callbacks", async () => {
    const baseSession = {
      peerId: "client-test",
      disconnect: vi.fn(),
      sendCloseSignal: vi.fn(),
      sendSpeak: vi.fn(),
      sendChat: vi.fn(),
      sendToAgent: vi.fn(),
      sendBinary: vi.fn(),
      sendSyncBinary: vi.fn(),
      getMicStream: () => null,
      waitForConnected: vi.fn(async () => undefined),
      getConnectionState: () => "new" as const,
      getConnectionStatus: () => ({
        signalingJoined: false,
        peerConnectionState: "new" as const,
        inboundAudioTrack: false,
        outboundAudioTrack: false,
        controlChannelOpen: false,
        syncChannelOpen: false,
        phase: "signaling" as const,
        ready: false,
      }),
      getWebRtcDiagnostics: vi.fn(async () => null),
      reconnect: vi.fn(async () => undefined),
    };
    connectBrowserVoiceSession.mockResolvedValue(baseSession);

    const onControlMessage = vi.fn();
    const onBinaryMessage = vi.fn();
    const onSyncBinaryMessage = vi.fn();
    const onAgentAudioTrack = vi.fn();

    const session = await connectBrowserSession({
      mode: "voice",
      credentials: {
        session_id: "s",
        mode: "voice",
        room_id: "r",
        join_token: "j",
        signaling_url: "ws://127.0.0.1:8080/ws",
        ice_servers: [],
        expires_at: new Date(Date.now() + 60_000).toISOString(),
      },
      onControlMessage,
      onBinaryMessage,
      onSyncBinaryMessage,
      onAgentAudioTrack,
    });

    expect(connectBrowserVoiceSession).toHaveBeenCalledWith(
      expect.objectContaining({
        requestMic: true,
        readiness: "voice",
        onControlMessage,
        onBinaryMessage,
        onSyncBinaryMessage,
        onAgentAudioTrack,
      }),
    );
    expect(session.mode).toBe("voice");
  });

  it("defaults to server-provided mode when mode is omitted", async () => {
    const baseSession = {
      peerId: "client-test",
      disconnect: vi.fn(),
      sendCloseSignal: vi.fn(),
      sendSpeak: vi.fn(),
      sendChat: vi.fn(),
      sendToAgent: vi.fn(),
      sendBinary: vi.fn(),
      sendSyncBinary: vi.fn(),
      getMicStream: () => null,
      waitForConnected: vi.fn(async () => undefined),
      getConnectionState: () => "new" as const,
      getConnectionStatus: () => ({
        signalingJoined: false,
        peerConnectionState: "new" as const,
        inboundAudioTrack: false,
        outboundAudioTrack: false,
        controlChannelOpen: false,
        syncChannelOpen: false,
        phase: "signaling" as const,
        ready: false,
      }),
      getWebRtcDiagnostics: vi.fn(async () => null),
      reconnect: vi.fn(async () => undefined),
    };
    connectBrowserVoiceSession.mockResolvedValue(baseSession);

    const session = await connectBrowserSession({
      credentials: {
        session_id: "s",
        mode: "data",
        room_id: "r",
        join_token: "j",
        signaling_url: "ws://127.0.0.1:8080/ws",
        ice_servers: [],
        expires_at: new Date(Date.now() + 60_000).toISOString(),
      },
    });

    expect(connectBrowserVoiceSession).toHaveBeenCalledWith(
      expect.objectContaining({ requestMic: false, readiness: "data" }),
    );
    expect(session.mode).toBe("chat");
  });

  it("forwards the identify options", async () => {
    connectBrowserVoiceSession.mockResolvedValue({ disconnect: vi.fn() });
    const onVisitorOutcome = vi.fn();
    const onIdentityConflict = vi.fn();
    await connectBrowserSession({
      mode: "chat",
      credentials: {
        session_id: "s",
        mode: "chat",
        join_token: "j",
        signaling_url: "ws://127.0.0.1:8080/ws",
        room_id: "r",
        ice_servers: [],
        expires_at: new Date(Date.now() + 60_000).toISOString(),
      },
      apiBase: "https://sessions.example/v1",
      projectId: "proj-1",
      apiHeaders: { Authorization: "Bearer k" },
      onIdentityConflict,
      onVisitorOutcome,
    });
    expect(connectBrowserVoiceSession).toHaveBeenLastCalledWith(
      expect.objectContaining({
        apiBase: "https://sessions.example/v1",
        projectId: "proj-1",
        apiHeaders: { Authorization: "Bearer k" },
        onIdentityConflict,
        onVisitorOutcome,
      }),
    );
  });

  it("forwards runtime, silentMic and audioInputDeviceId for voice sessions only", async () => {
    connectBrowserVoiceSession.mockResolvedValue({
      disconnect: vi.fn(),
    });
    const credentials = (mode: "voice" | "chat") => ({
      session_id: "s",
      mode,
      room_id: "r",
      join_token: "j",
      signaling_url: "ws://127.0.0.1:8080/ws",
      ice_servers: [],
      expires_at: new Date(Date.now() + 60_000).toISOString(),
    });
    const runtime = {} as never;
    await connectBrowserSession({
      mode: "voice",
      credentials: credentials("voice"),
      runtime,
      silentMic: true,
      audioInputDeviceId: "mic-1",
    });
    expect(connectBrowserVoiceSession).toHaveBeenLastCalledWith(
      expect.objectContaining({
        runtime,
        silentMic: true,
        audioInputDeviceId: "mic-1",
      }),
    );
    await connectBrowserSession({
      mode: "chat",
      credentials: credentials("chat"),
      runtime,
      silentMic: true,
      audioInputDeviceId: "mic-1",
    });
    const chatCall = connectBrowserVoiceSession.mock.calls.at(-1)![0];
    expect(chatCall.runtime).toBe(runtime);
    expect(chatCall.silentMic).toBeUndefined();
    expect(chatCall.audioInputDeviceId).toBeUndefined();
  });
});
