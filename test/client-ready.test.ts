import { describe, expect, it } from "vitest";

import {
  CLIENT_READY_PROTOCOL_TOKEN,
  controlChannelSupportsClientReady,
  createClientReadySignal,
  type ClientReadyMessage,
} from "../src/browser/client-ready.js";

function setup(options: { hasAudio: boolean; needsPlayback: boolean }) {
  const sent: ClientReadyMessage[] = [];
  const signal = createClientReadySignal({
    ...options,
    send: (m) => sent.push(m),
  });
  return { signal, sent };
}

describe("controlChannelSupportsClientReady", () => {
  it("matches the token exactly in a space-separated list", () => {
    expect(controlChannelSupportsClientReady(CLIENT_READY_PROTOCOL_TOKEN)).toBe(
      true,
    );
    expect(controlChannelSupportsClientReady("other client-ready")).toBe(true);
    expect(controlChannelSupportsClientReady("client-ready-v2")).toBe(false);
    expect(controlChannelSupportsClientReady("")).toBe(false);
    expect(controlChannelSupportsClientReady(undefined)).toBe(false);
    expect(controlChannelSupportsClientReady(null)).toBe(false);
  });
});

describe("createClientReadySignal", () => {
  it("no audio, supported: ready with no_audio at control open", () => {
    const { signal, sent } = setup({ hasAudio: false, needsPlayback: false });
    signal.onControlOpen(true);
    expect(sent).toEqual([{ type: "client_ready", reason: "no_audio" }]);
    expect(signal.sent).toBe("ready");
  });

  it("no audio, unsupported: sends nothing", () => {
    const { signal, sent } = setup({ hasAudio: false, needsPlayback: false });
    signal.onControlOpen(false);
    expect(sent).toEqual([]);
    expect(signal.sent).toBe("none");
  });

  it("audio, control first: pending, then ready audio_playing", () => {
    const { signal, sent } = setup({ hasAudio: true, needsPlayback: true });
    signal.onControlOpen(true);
    expect(sent).toEqual([{ type: "client_ready_pending" }]);
    signal.onAudioFlowing();
    expect(sent).toEqual([{ type: "client_ready_pending" }]);
    signal.onPlaybackState("playing");
    expect(sent).toEqual([
      { type: "client_ready_pending" },
      { type: "client_ready", reason: "audio_playing" },
    ]);
  });

  it("audio, everything before control: only ready, no pending", () => {
    const { signal, sent } = setup({ hasAudio: true, needsPlayback: true });
    signal.onAudioFlowing();
    signal.onPlaybackState("playing");
    expect(sent).toEqual([]);
    signal.onControlOpen(true);
    expect(sent).toEqual([{ type: "client_ready", reason: "audio_playing" }]);
  });

  it("audio without a playback element: ready audio_flowing", () => {
    const { signal, sent } = setup({ hasAudio: true, needsPlayback: false });
    signal.onControlOpen(true);
    signal.onAudioFlowing();
    expect(sent).toEqual([
      { type: "client_ready_pending" },
      { type: "client_ready", reason: "audio_flowing" },
    ]);
  });

  it("blocked playback stays pending until playing", () => {
    const { signal, sent } = setup({ hasAudio: true, needsPlayback: true });
    signal.onControlOpen(true);
    signal.onAudioFlowing();
    signal.onPlaybackState("blocked");
    expect(sent).toEqual([{ type: "client_ready_pending" }]);
    signal.onPlaybackState("playing");
    expect(sent).toEqual([
      { type: "client_ready_pending" },
      { type: "client_ready", reason: "audio_playing" },
    ]);
  });

  it("unsupported runner: nothing in any order", () => {
    const a = setup({ hasAudio: true, needsPlayback: true });
    a.signal.onAudioFlowing();
    a.signal.onPlaybackState("playing");
    a.signal.onControlOpen(false);
    a.signal.onAudioFlowing();
    const b = setup({ hasAudio: true, needsPlayback: true });
    b.signal.onControlOpen(false);
    b.signal.onAudioFlowing();
    b.signal.onPlaybackState("playing");
    expect(a.sent).toEqual([]);
    expect(b.sent).toEqual([]);
  });

  it("repeated events never send a second ready or a second pending", () => {
    const { signal, sent } = setup({ hasAudio: true, needsPlayback: true });
    signal.onControlOpen(true);
    signal.onControlOpen(true);
    signal.onAudioFlowing();
    signal.onPlaybackState("playing");
    signal.onPlaybackState("playing");
    signal.onAudioFlowing();
    signal.onControlOpen(true);
    expect(sent).toEqual([
      { type: "client_ready_pending" },
      { type: "client_ready", reason: "audio_playing" },
    ]);
  });
});
