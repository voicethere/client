import type { WebRtcRuntime } from "../../src/browser/webrtc-runtime.js";
import { VOICE_AGENT_SERVER_PEER_ID } from "../../src/browser/browser-voice-session.js";

/** Fakes for a voice connection whose audio is ready before its control channel opens. */
export class FakeWebSocket {
  static OPEN = 1;
  static instances: FakeWebSocket[] = [];
  readyState = 1;
  onopen: ((event: unknown) => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  onclose: ((event: unknown) => void) | null = null;

  constructor(readonly url: string) {
    FakeWebSocket.instances.push(this);
    queueMicrotask(() => this.onopen?.({}));
  }

  send(): void {}
  close(): void {}
}

export class FakeChannel {
  readyState: RTCDataChannelState = "connecting";
  binaryType: BinaryType = "arraybuffer";
  bufferedAmount = 0;
  sent: unknown[] = [];
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;

  constructor(readonly label: string) {}

  open(): void {
    this.readyState = "open";
    this.onopen?.();
  }

  send(data: unknown): void {
    if (this.readyState !== "open") throw new Error("fake channel not open");
    this.sent.push(data);
  }

  close(): void {
    this.readyState = "closed";
  }

  /** The text messages, parsed. */
  json(): Record<string, unknown>[] {
    return this.sent.map((data) => JSON.parse(data as string));
  }
}

export class FakePeer {
  static instances: FakePeer[] = [];
  localDescription: RTCSessionDescriptionInit | null = null;
  remoteDescription: RTCSessionDescriptionInit | null = null;
  connectionState: RTCPeerConnectionState = "new";
  iceConnectionState: RTCIceConnectionState = "new";
  iceGatheringState: RTCIceGatheringState = "new";
  sctp: { maxMessageSize: number } | null = null;
  ontrack: ((event: RTCTrackEvent) => void) | null = null;
  ondatachannel: ((event: RTCDataChannelEvent) => void) | null = null;
  onicecandidate: unknown = null;
  onconnectionstatechange: (() => void) | null = null;
  oniceconnectionstatechange: unknown = null;
  onicegatheringstatechange: (() => void) | null = null;

  constructor() {
    FakePeer.instances.push(this);
  }

  addTrack(): RTCRtpSender {
    return {} as RTCRtpSender;
  }

  async setRemoteDescription(sdp: RTCSessionDescriptionInit): Promise<void> {
    this.remoteDescription = sdp;
  }

  async addIceCandidate(): Promise<void> {}

  async createAnswer(): Promise<RTCSessionDescriptionInit> {
    return { type: "answer", sdp: "v=0\r\na=ice-ufrag:local\r\n" };
  }

  async setLocalDescription(sdp: RTCSessionDescriptionInit): Promise<void> {
    this.localDescription = sdp;
    this.iceGatheringState = "complete";
    this.onicegatheringstatechange?.();
  }

  setState(state: RTCPeerConnectionState): void {
    this.connectionState = state;
    this.onconnectionstatechange?.();
  }

  addChannel(channel: FakeChannel): FakeChannel {
    this.ondatachannel?.({ channel } as unknown as RTCDataChannelEvent);
    return channel;
  }

  /** Inbound audio plus a connected peer: a voice session is ready now. */
  audioReady(): void {
    this.ontrack?.({
      track: { kind: "audio", readyState: "live" },
      streams: [{ getAudioTracks: () => [], getTracks: () => [] }],
    } as unknown as RTCTrackEvent);
    this.setState("connected");
  }

  close(): void {
    this.connectionState = "closed";
  }
}

export function resetFakes(): void {
  FakeWebSocket.instances = [];
  FakePeer.instances = [];
}

export function fakeRuntime(): WebRtcRuntime {
  const track = { kind: "audio", readyState: "live", stop: () => {} };
  return {
    WebSocket: FakeWebSocket as unknown as WebRtcRuntime["WebSocket"],
    RTCPeerConnection:
      FakePeer as unknown as WebRtcRuntime["RTCPeerConnection"],
    getUserMedia: async () =>
      ({
        getAudioTracks: () => [track],
        getTracks: () => [track],
      }) as unknown as MediaStream,
  };
}

/** The server's offer on the newest socket; resolves with the peer it created. */
export async function offerPeer(): Promise<FakePeer> {
  const before = FakePeer.instances.length;
  FakeWebSocket.instances.at(-1)!.onmessage?.({
    data: JSON.stringify({
      type: "offer",
      peerId: VOICE_AGENT_SERVER_PEER_ID,
      sdp: { type: "offer", sdp: "v=0\r\na=ice-ufrag:server\r\n" },
    }),
  });
  for (let i = 0; i < 50; i += 1) await Promise.resolve();
  const peer = FakePeer.instances.at(-1);
  if (!peer?.localDescription || FakePeer.instances.length === before) {
    throw new Error("offer negotiation did not complete");
  }
  return peer;
}
