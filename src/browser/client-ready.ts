/**
 * The client tells the runner when it can hear, so the agent starts its session at that moment.
 * No DOM or WebRTC imports: the session feeds events in, the signal decides what to send.
 */

/** The runner lists this token in the control data channel's `protocol` when it waits for the client. */
export const CLIENT_READY_PROTOCOL_TOKEN = "client-ready";

/** True when the space-separated `protocol` of the control channel contains the token exactly. */
export function controlChannelSupportsClientReady(
  protocol: string | undefined | null,
): boolean {
  if (typeof protocol !== "string") return false;
  return protocol.split(" ").includes(CLIENT_READY_PROTOCOL_TOKEN);
}

export type ClientReadyReason = "no_audio" | "audio_flowing" | "audio_playing";

export type ClientReadyMessage =
  | { type: "client_ready_pending" }
  | { type: "client_ready"; reason: ClientReadyReason };

export type ClientReadySignal = {
  /** The control channel opened; `supported` is whether the runner announced the gate. */
  onControlOpen(supported: boolean): void;
  /** The remote audio track delivers audio. */
  onAudioFlowing(): void;
  onPlaybackState(state: "idle" | "playing" | "blocked"): void;
  readonly sent: "none" | "pending" | "ready";
};

export function createClientReadySignal(options: {
  hasAudio: boolean;
  needsPlayback: boolean;
  send: (message: ClientReadyMessage) => void;
}): ClientReadySignal {
  let controlOpen = false;
  let supported = false;
  let audioFlowing = false;
  let playing = false;
  let sent: "none" | "pending" | "ready" = "none";

  const readyReason = (): ClientReadyReason | null => {
    if (!options.hasAudio) return "no_audio";
    if (!audioFlowing) return null;
    if (options.needsPlayback) return playing ? "audio_playing" : null;
    return "audio_flowing";
  };

  const evaluate = (): void => {
    if (!controlOpen || !supported || sent === "ready") return;
    const reason = readyReason();
    if (reason !== null) {
      sent = "ready";
      options.send({ type: "client_ready", reason });
      return;
    }
    if (sent === "none") {
      sent = "pending";
      options.send({ type: "client_ready_pending" });
    }
  };

  return {
    onControlOpen(isSupported: boolean): void {
      if (controlOpen) return;
      controlOpen = true;
      supported = isSupported;
      evaluate();
    },
    onAudioFlowing(): void {
      audioFlowing = true;
      evaluate();
    },
    onPlaybackState(state): void {
      playing = state === "playing";
      evaluate();
    },
    get sent() {
      return sent;
    },
  };
}
