# Changelog

## [Unreleased]

## [0.31.0] - 2026-12-29

### Added

- Voice and data sessions tell the runner when the client can hear, so the agent can start its session at that moment instead of after a fixed wait. When the runner announces it in the `protocol` of the `voice-control` channel (`client-ready`), the browser client sends `client_ready_pending` when the channel opens and one `client_ready` (reason `audio_playing`, `audio_flowing` or `no_audio`) once it can hear (sessions without audio send it right away, with reason `no_audio`). With a blocked audio element it waits until playback starts. Runners that do not announce it get no new messages. `CLIENT_CAPABILITIES.clientReady` reports the feature. The Node runtime sends the messages too with `@node-webrtc-rust/sdk` 0.34.0 or newer; with an older SDK it stays silent and keeps the old timing.

## [0.30.0] - 2026-12-25

### Added

- Voice sessions send a random `peerKey` with every signaling join, so a server can stop another participant from taking over your peer id. Same-session reconnects send the same key. The new `peerKey` option sets it yourself, for rejoining the same `peerId` from a new session object. It must be 16 to 256 characters from `A-Za-z0-9_-`, otherwise connecting throws a `TypeError`. The key is never logged.

## [0.29.0] - 2026-12-25

### Added

- `CONTROL_CHANNEL_NOT_OPEN` session error (`recoverable: true`). A voice session that is ready but whose control channel has not opened after 10 s now reports it once. Waiting messages are dropped and sends throw until the channel opens; audio keeps working. Before, messages could wait until the session ended, with no sign of it.
- `sendChat(text, { onUnsent })`: the callback runs if the message had to wait for the control channel and was then dropped or could not be sent.

### Fixed

- The embed widget shows "Messages cannot be sent right now. Audio still works." in its status line when the control channel does not open, and puts the waiting text back into its input.
- Text typed into the embed widget before the control channel opened was lost if sending it failed once the channel was open. It now goes back into the input.
- An `onConnectionStatus` callback that threw while the control channel opened stopped `customerContext` and all waiting messages from being sent. They now go out, and the error still surfaces.

## [0.28.1] - 2026-12-25

### Fixed

- Calling `sendToAgent` or `sendChat` right in the widget's `onSession` hook, or right after `waitForConnected()`, could throw "voice-control data channel is not open" in voice sessions, and `identify()` could succeed without telling the agent at once. Voice sessions are ready with their audio, sometimes before the control channel is open. Messages sent in that window, including `sendSpeak` and `sendBinary`, now wait and go out in call order when the channel opens, also after a reconnect. At most 64 messages and 64 KiB wait; more throws. If the session ends first they are dropped, and the widget puts typed text back into its input. A channel that was open and closed still throws.

## [0.28.0] - 2026-12-25

### Added

- Embed widget option `visitorConsent` and methods `setVisitorConsent(boolean)` and `getVisitorId()`. With consent, the widget keeps an anonymous visitor ID in `localStorage` and sends it when a session starts, so returning visitors can be recognised. Without consent nothing is stored or sent, and `false` deletes the stored ID.
- `visitorId` option on `startSession()`. It is sent as `visitor_id` and never logged. The server ignores it when the start names a user (`endUser` or `endUserToken`).

### Fixed

- The embed widget now passes `apiBase`, `projectId` and the start headers to the connected session, so `session.identify()` works on widget sessions started with a `clientKey`.

## [0.27.0] - 2026-12-09

### Added

- `SESSION_CAPACITY_FULL` and `SESSION_CLIENT_LIMIT` session errors. A server `session_close` with code `capacity_full` (no room for another caller) or `client_limit` (the session already has its maximum number of callers) now reports its own terminal, non-recoverable error instead of `WEBRTC_CONNECTION_CLOSED`.
- Optional `server_code` field on `SessionErrorEvent`. It holds the raw `code` of the server `session_close` behind the error, so codes the client does not map yet are still visible. It is absent when the close carried no code.

## [0.26.0] - 2026-12-06

### Added

- `onDataRateLimited` option on `connectBrowserSession` and `connectBrowserVoiceSession`, with the `DataRateLimitedEvent` type and `parseDataRateLimitedEvent`. It fires when the server reports `data_rate_limited` on voice-control: it dropped some of your data-channel messages because you sent faster than the session accepts. At most one notice per second. The notice is never shown as transcript text.

## [0.25.1] - 2026-11-09

### Fixed

- The "Enable sound" notice no longer appears when the page's own code changes the audio source right after the agent's audio starts.

## [0.25.0] - 2026-11-09

### Added

- Embed widget speaker button (voice and hybrid modes): a round button in the top-right corner of the panel mutes the agent's audio. Audio is on by default, the button shows a tooltip ("Mute agent audio" / "Unmute agent audio"), and the choice holds across sessions of the same widget. In launcher mode the button sits in the header next to the close button. Style it with the class `vt-widget-speaker`.

### Changed

- The "Enable sound" banner is now one compact row with a speaker icon, the text "Sound is off in this browser." and an "Enable sound" button, in the widget's accent colour instead of amber.

## [0.24.1] - 2026-11-06

### Fixed

- A spoken reply whose audio started late was shown in full before the agent spoke. The 5 s fallback for audio that never starts began when the reply ended, and a greeting can end before its speech starts (a slow text-to-speech start can take longer than 5 s). Once the agent queues speech for the reply (`agent_speak`), `onAgentText` and the spoken caption now wait for the audio, show the full text at once when the server reports `agent_speak_failed`, and give up after 40 s. A reply with no queued speech still shows its full text 5 s after it ends. `agent_speak` is never shown as agent text.

## [0.24.0] - 2026-11-03

### Added

- Embed widget Mute button (voice and hybrid modes): the caller can turn the microphone off and keep typing to the agent. The choice holds across reconnects and new sessions of the same widget.
- Session API `setMicMuted(muted)` and `isMicMuted()`. A muted microphone stays attached and sends silence; a microphone picked or granted later starts muted.

### Fixed

- `createDebugConsole` (and the embed widget's debug console) kept every event, so a long session grew without bound. It now keeps the newest 500 events; `onDebugEvent` and the sink passed to `createDebugConsole` still receive every event.

## [0.23.0] - 2026-11-03

### Added

- End-user identity. `startSession` accepts `endUserToken` (signed token) or `endUser: { id }` (unverified id); setting both throws a `TypeError` before any request.
- `session.identify({ endUserToken } | { endUser })` attaches or changes the end user of a running session and nudges the agent with `session_identity_refresh`. It needs `apiBase` and `projectId` (and `apiHeaders`) in the connect options. Failures throw `EndUserRejectedError`, `EndUserConflictError` (also reported through `onIdentityConflict`) or the retryable `EndUserAuthUnavailableError`, all extending `EndUserIdentityError`.
- `session.logout()` closes the session with reason `end_user_logout`.

## [0.22.0] - 2026-11-03

### Added

- Embed widget option `onDebugEvent(event: DebugEvent) => void` (programmatic only, never in CDN config). It receives every debug event of the widget's session pipeline (session start, signaling, WebRTC), in addition to the widget's own handling. A hook that throws is logged with `console.warn` and never breaks the session. The `DebugEvent` type (`level`, `source`, `name`, `detail?`, `raw?`, `ts`) is exported from `@voicethere/client/embed`.

### Fixed

- Embed widget: `destroy()` while the session was still connecting (for example during the microphone permission prompt) left the session running. The session that resolves afterwards is now disconnected at once and never handed to `onSession`, the transcript or the status line.
- Embed widget: clicking Connect while a start was pending started a second session. The button now reads "Cancel" while connecting; clicking it cancels the pending start (a session that resolves late is disconnected and never handed to `onSession`), and further clicks are ignored until the start has settled, after which Connect works again.

## [0.21.1] - 2026-11-03

### Added

- Embed widget option `isLinkAllowed(url: URL) => boolean` (programmatic only, never in CDN config). Agent links are https-only; this lets a host narrow them further. A link it rejects, or a call that throws (logged with `console.warn`), renders as plain text with the link icon, with no anchor and no click handler. Without the option, every https link stays clickable.

## [0.21.0] - 2026-11-03

### Added

- Embed widget host hooks (programmatic only, never in CDN config). Each runs after the widget's own handling, and a hook that throws is logged with `console.warn` and never breaks the widget:
  - `onSession(session | null)`: the live session after each connect and after a same-session reconnect, and `null` when the session is gone. Use it for `sendToAgent`, `sendChat` and the rest of the session API.
  - `onSessionEnd({ reason: "closed" | "error", error? })`: once per session, on disconnect, a lost connection, a session error or `destroy()`.
  - `onAgentAudioTrack(track)`: the agent's audio track, after the widget attached its own audio.
  - `onControlMessage(message)`: read-only tap of every agent control message, after the widget rendered it.
  - `onStatus({ text, loading, error })`: every change of the status line.
  - `audio: { deviceId?, silent? }`: preferred microphone (`deviceId: { ideal }`), or a silent track with no microphone request. `deviceId` is a preference (`ideal`), not a guarantee; a host that needs a specific device calls `session.setAudioInputDevice` from `onSession`.
  - `runtime`: an injectable WebRTC runtime (`WebRtcRuntime`) for host tests.
- Types exported from `@voicethere/client/embed`: `BrowserSession`, `WebRtcRuntime`, `VoiceThereWidgetStatus`, `VoiceThereWidgetSessionEnd`.
- `connectBrowserSession` and `connectBrowserVoiceSession` accept `silentMic`; `connectBrowserSession` forwards `runtime`.

### Changed

- The widget shows a session error's message in the status line (unless the error is marked recoverable). Only a session error with `recoverable: false` ends the session for `onSessionEnd`.
- A connect that fails before the session is ready (for example a timeout) now resets the button to Connect, shows "Could not connect" and reports `onSessionEnd({ reason: "error" })`; `onSession` is not called.

## [0.20.0] - 2026-11-03

### Added

- Embed widget `display: "inline"` (option and CDN config). The widget has no launcher, fills its `mount` and is always open; `open()` and `close()` do nothing. The default stays `"launcher"`.
- Embed widget `startSession` option: `(signal: AbortSignal) => Promise<StartSessionResult>`. Hosts that run their own session endpoint use it instead of `clientKey`, which is now optional (one of the two is required). Programmatic only; CDN config cannot set it. A rejected promise or `ok: false` shows its message in the status line.
- Filler phrases from the agent (`onAgentFiller`) show as their own muted bubbles, in the order they arrive.
- Link bubbles are styled as a button: link icon plus label (the label the agent sent, else host and path), and the whole bubble opens the link in a new tab. A link stays where it first rendered.
- Every bubble carries `data-voicethere-role` (`incoming`, `outgoing`, `system`), `data-voicethere-kind` (`reply`, `filler`, `link`, `speech`, `chat`, `greeting`) and, when the message has one, `data-voicethere-turn`.
- `formatWidgetTime` is exported from `@voicethere/client/embed`.

### Changed

- **Message times are on by default.** Each non-system bubble now shows the local time of the message in a `<time datetime="…">` element under its text. To hide them, set `theme.chat.timestamps.show` to `false` (inline option or CDN config). `theme.chat.timestamps.format` is `"auto"` (browser locale, default), `"12h"` or `"24h"`, and `theme.chat.timestamps.color` sets a hex colour. The time is set when the bubble is created and a spoken reveal does not change it.
- Your own spoken words now show on your side of the chat, like typed messages.
- A bubble's text now sits in a `.vt-widget-msg-text` span inside the bubble. New classes: `vt-widget-msg-time`, `vt-widget-msg--filler`, `vt-widget-msg--link`.

## [0.19.0] - 2026-11-02

### Added

- Filler phrases from the agent. New session option `onAgentFiller` on `connectBrowserSession`, `connectBrowserVoiceSession` and the `./node` entry receives `assistant_filler` messages (sent by `@voicethere/agent` 0.25+) as `{ turnId, text }`, once per spoken filler ("one moment"). A filler is never part of the reply text: `onAgentText` does not report it. Messages without a string `turnId` and a non-empty string `text` are ignored. `parseAgentFillerEvent` and the `AgentFillerEvent` type are exported from `.`, `./browser` and `./node`.

## [0.18.0] - 2026-11-01

### Added

- Links from the agent. New session option `onAgentContent` on `connectBrowserSession`, `connectBrowserVoiceSession` and the `./node` entry receives `assistant_content` messages (sent by `@voicethere/agent` 0.22+) as `{ turnId, inReplyTo?, spoken, content: { kind: "link", url, label? } }`. Only `https:` links are reported; unknown kinds are skipped. `parseAgentContentEvent` and the `AgentContent` / `AgentContentEvent` types are exported from `.`, `./browser` and `./node`. The embed widget shows each link as a clickable line in the transcript that opens in a new tab.

## [0.17.1] - 2026-10-30

### Fixed

- A spoken reply interrupted before its first word was revealed (a barge-in, often the listener's speakers echoing into the mic) no longer disappears. Once the reply's audio has started, `onAgentText` and the spoken caption show at least its first sentence when the turn is interrupted, replaced by the next turn, or when the session closes or reconnects. A reply whose audio never started still shows nothing. An `agent_speaking_start` that arrives just before a turn's first `assistant_delta` now counts for that turn and its text starts revealing right away, and closing the session while a completed reply is still being revealed reports its full text.

## [0.17.0] - 2026-10-30

### Added

- Spoken text reveal for voice sessions. New session options `onAgentText` and `spokenTextReveal` (`"playback"` default, or `"immediate"`) on `connectBrowserSession`, `connectBrowserVoiceSession` and the `./node` entry. Spoken `assistant_delta` / `assistant_done` messages (`spoken: true`, paired by `turnId`) are revealed word by word while the agent speaks, with `final` and `inReplyTo` on each update. Typed turns are reported at once and the `chat_reply` that follows is not reported twice. The reveal and its timers are disposed when the session closes.
- `createSpokenChatCaption` handles spoken `assistant_delta` / `assistant_done` natively, and `createAgentTextReveal` is exported from `.`, `./browser`, `./embed` and `./node`. The caption module moved to `src/spoken-text-reveal.ts`; `@voicethere/client/embed` keeps exporting it.

### Changed

- The embed widget now paces spoken agent replies by default (`streamSpokenText` unset). Spoken text waits for `agent_speaking_start` and is never shown before the audio, except that a completed reply whose audio never starts is shown in full after 5 s. Plain `chat_reply` text is still shown at once; `streamSpokenText: true` paces it too and `false` paces nothing.

## [0.16.1] - 2026-10-30

### Fixed

- `createSpokenChatCaption` can caption a streamed reply: send `chat_reply` with `partial: true` while text grows and a final `chat_reply` without it. A streamed caption pauses between speech chunks instead of jumping to the full text.

## [0.16.0] - 2026-10-30

### Fixed

- `createSpokenChatCaption` is now exported from `@voicethere/client/embed`. It shipped in the package but could not be imported. `VOICETHERE_CHAT_CHANNEL_LABEL` is now exported from `@voicethere/client/browser` as well. A new test packs the package and checks the public surface of every `exports` subpath.

## [0.15.0] - 2026-10-28

### Added

- `SESSION_MAX_LENGTH` session error. A server `session_close` with code `max_session_length` is now a terminal, non-recoverable error whose `message` is the close reason (default `Session reached its time limit`), instead of `WEBRTC_CONNECTION_CLOSED`. No reconnect follows.

## [0.14.2] - 2026-10-27

### Fixed

- The microphone now explicitly requests echo cancellation, noise suppression and auto gain control, with or without a chosen input device.

## [0.14.1] - 2026-10-26

### Fixed

- Node sessions (`@voicethere/client/node`) failed to connect on 0.14.0 with `new sdp does not match previous answer`: the stereo rewrite changed answers that already asked for stereo, and the Node WebRTC runtime rejects a changed answer. Answers that already carry `stereo=1` are now left unchanged.

## [0.14.0] - 2026-10-26

### Fixed

- Browser sessions now ask for stereo Opus in the SDP answer (`stereo=1;sprop-stereo=1`), so server-side panning (positional and voice+data mixes) reaches browser listeners. Before, Chrome decoded the mix as mono and left/right collapsed.

### Added

- `preferStereoPlayback` option on `connectBrowserVoiceSession` (default `true`). Pass `false` to send the browser's SDP answer unchanged.

## [0.13.0] - 2026-10-25

### Added

- `onAgentState` / `onAgentInterrupted` session callbacks and the `AgentStateEvent` / `AgentInterruptedEvent` types, for agents that report what they are doing and when the caller cut them off (`@voicethere/agent` 0.11+).

## [0.12.0] - 2026-10-24

### Added

- `customerContext` is now also sent when the session starts, so a project can route sessions by a context field during a canary deployment. `startSession` rejects a context over 4096 bytes with `CustomerContextTooLargeError` (`code: "customer_context_too_large"`) before sending anything.
- A successful `startSession` result exposes `buildId` (`string | null`), the build the session runs on.

## [0.11.9] - 2026-10-08

### Fixed

- Recovery: once the session is restored, any reconnect attempt still waiting to start is cancelled, whichever way the connection came back.
- Recovery: a reconnect attempt whose connection is up but still opening its data channel is given time to finish instead of being replaced.

## [0.11.8] - 2026-10-08

### Fixed

- Recovery: when the original connection comes back while a reconnect attempt is still waiting to start, the attempt is cancelled instead of replacing the healthy connection.
- `onReconnected` now also fires when a relay ICE recovery brings an already-connected session back.

## [0.11.7] - 2026-10-08

### Fixed

- A reconnect attempt whose ICE checks all failed (for example because it started while the network was still coming back) is replaced by a new attempt right away, instead of waiting out its settle time with no chance to connect.

## [0.11.6] - 2026-10-08

### Fixed

- A reconnect attempt that is still connecting when its wait or the budget runs out gets a few more seconds instead of being dropped.

## [0.11.5] - 2026-10-08

### Added

- The reconnect budget follows the project's reconnect window sent by the server; `reconnectBudgetMs` still overrides it.

## [0.11.4] - 2026-10-08

### Changed

- Recovery rejoins after 5 s (was 8 s) without the relay detour and gives up after 15 s (was 20 s), matching how long the platform keeps a dropped conversation.

## [0.11.3] - 2026-10-08

### Fixed

- A connection that is only briefly interrupted is no longer replaced; recovery waits up to 8 s (`rejoinAfterDisconnectedMs`) for it to come back before reconnecting.

## [0.11.2] - 2026-10-08

### Fixed

- Recovery no longer closes the old connection before reconnecting; the platform could read that close as a hang-up and end the conversation.

## [0.11.1] - 2026-10-08

### Changed

- Default `reconnectBudgetMs` is 20 s (was 45 s), matching how long the platform keeps a dropped session.

## [0.11.0] - 2026-10-08

### Changed

- **Reconnect for 45 s after a network drop** — a session that was ready now keeps trying to recover for `reconnectBudgetMs` (default 45000) instead of stopping after a fixed number of attempts. Recovery starts within 3 s of ICE `disconnected` (2 s), `failed` or an unexpected signaling close, uses 1/2/4/5 s backoff and gives each reconnect socket 5 s to open. `maxAutoReconnectAttempts` is still accepted as an extra cap.
- **Better signaling logs** — each WebSocket failure logs `attempt`, `elapsed`, `phase`, close `code`/`reason`, `httpStatus` and `wasClean` with the token redacted. The Node WebSocket adapter now exposes the upgrade `httpStatus` and close details.

### Added

- `status.recovery` on `onConnectionStatus` (`interrupted` / `restored` / `lost`) with exported default messages and a `connectionStatusMessages` override; the embed widget shows them and re-enables Connect when the connection is lost.
- Session error code `SESSION_ENDED_DURING_RECONNECT` when the gateway rejects the reconnect token with HTTP 401.
- `disconnect()` / `disconnectAsync()` send `{ "type": "client_hangup" }` (`CLIENT_HANGUP_MESSAGE_TYPE`) on the control channel before closing.

## [0.10.0] - 2026-10-04

### Changed

- **Faster widget publishes via key pointer lookup** — `createVoiceThereWidgetAsync({ clientKey })` now looks up a small, long-cached pointer from your client key to your project, then loads one shared project bootstrap. Publishing a widget update only has to refresh that one document instead of one copy per key. The pointer is remembered in `localStorage` and dropped automatically if the session API rejects the key.
- **Automatic fallback** — if a deployment does not serve key pointers yet (or the pointer or project bootstrap is missing), the widget falls back to the previous per-key bootstrap URL, so existing embeds keep working without changes.

### Added

- `startSession` failures from a rejected `POST /sessions` now include `httpStatus`.
- Exported `widgetKeyMapUrl` and `widgetProjectBootstrapUrl` URL builders.

## [0.9.0] - 2026-09-26

### Added

- **Key-only embed bootstrap** — `createVoiceThereWidgetAsync({ clientKey })` loads `{cdn}/widgets/by-key/{sha256(clientKey)}/bootstrap.json` (no `Authorization`; `credentials: "omit"`), caches the document in `sessionStorage` for repeat navigations, and merges optional published `widget` appearance. Legacy `configUrl` still fetches `config.json` only. Default hosts: `https://sessions.voicethere.io/v1` and `https://cdn.voicethere.io` (staging sessions host pairs with `https://cdn.voicethere.dev`).

## [0.8.3] - 2026-09-21

### Added

- **Embed spoken chat captions** — optional `streamSpokenText` (default off) reveals incoming agent `chat_reply` text word-by-word during speech; snaps on `agent_speaking_end` and freezes on `barge_in`. Supports `chat_reply` fields `stream`, `utteranceId`, and `durationMs` on voice-control messages.

## [0.8.2] - 2026-09-19

### Added

- **Embed positions** — `position` supports corners, edges, center anchors, and `custom` with `positionOffset` (CSS lengths).
- **Embed typography and chat chrome** — `theme.fontFamily`, `theme.fontSize`, and `theme.chat` for incoming/outgoing bubble fonts, colors, panel size, header/input colors.
- **Custom CSS** — `customCss` (max 16 KiB) injects a scoped `<style data-vt-widget-custom>` via `textContent`.
- **Stable hooks** — exported `WIDGET_CSS_CLASSES` and `WIDGET_CSS_VARIABLES`; `updateConfig()` reapplies appearance without tearing down an active session.

### Changed

- **Embed panel UX** — opening the chat hides the launcher pill; panel header includes a close control (`data-vt-open` on the root).
- **Embed transcript** — message bubbles replace the debug `<pre>` log; `onControlMessage` appends incoming agent/chat text.

## [0.8.1] - 2026-09-01

### Fixed

- **Mic-denied synthetic fallback** — When microphone permission is denied or unavailable, the synthetic outbound track now sends inaudible looping white noise instead of silence so WebRTC is not DTX-suppressed, the runner receives `ontrack`, and the voice conversation can start. The production embed API `createVoiceThereWidget({ apiBase, projectId, clientKey, mode })` (no `configUrl`) is unchanged.

## [0.8.0] - 2026-08-31

### Added

- **Embed presets and CDN config** — `createVoiceThereWidget` supports `preset`, `position`, `launcherLabel`, and `greeting`. Brand `theme` colors overlay preset defaults. `createVoiceThereWidgetAsync` loads appearance from `configUrl` (no credentials); inline options override fetched JSON. Published config schema `VoiceThereWidgetConfigV1` rejects secret-like keys (`clientKey`, `token`, etc.). Presets: `pill-dark`, `pill-light`, `rounded-card`, `minimal-bar`, `voice-orb`.

### Fixed

- **Embed widget CDN config** — `createVoiceThereWidgetAsync` still mounts the launcher from inline options when `configUrl` is missing, unreachable, or returns invalid JSON; warns in the console instead of rejecting the promise.
- **Audio visualizer idle frame** — `attachAudioVisualizer().stop()` and ended MediaStream tracks now clear the canvas and draw a flat midline instead of freezing on the last analyser snapshot.

## [0.7.29] - 2026-08-28

### Added

- **Inbound audio playback helpers** — `audio-playback.ts` exports `AudioPlaybackState`, `unlockAudioPlayback()`, and `createHiddenAudioElement()`. Voice sessions auto-create a hidden `<audio>` element when none is supplied; `getAudioPlaybackState()` and `unlockAudioPlayback()` expose autoplay-blocked state.
- **Embed widget mic notice** — After voice connect with denied/unavailable/synthetic microphone, the embed shows an amber notice and **Request microphone** button. **Tap to enable sound** appears when inbound playback is blocked.

### Fixed

- **Embed inbound agent audio** — The embed widget now passes a hidden `<audio>` element and unlocks playback on Connect click so agent TTS can play without a live microphone.

### Changed

- **Reconnect callbacks** — `onIceRecovery`, `onReconnecting`, and `onReconnected` accept an optional 2nd arg `VoiceSessionReconnectInfo` (`reason`, effective `iceTransportPolicy`) for E2E/load-test diagnostics.

## [0.7.28] - 2026-08-15

### Fixed

- Node runtime (`createNodeWebRtcRuntime`) waits for ICE gathering (`gatheringComplete` when available) before sending the SDP answer so relay candidates are in the answer. Browser default remains trickle-immediate.

## [0.7.27] - 2026-08-12

### Added

- **Mic-optional voice connect** — `connectBrowserVoiceSession` / `connectBrowserSession` no longer fail when `getUserMedia` is denied or unavailable; a silent synthetic outbound audio track keeps WebRTC negotiation alive (`mic_synthetic_fallback` / `mic_denied` / `mic_granted` debug events).
- **Microphone device APIs** on `BrowserVoiceSession`: `listAudioInputDevices()`, `getAudioInputDeviceId()`, `getAudioInputState()`, `setAudioInputDevice(deviceId)`, `requestAudioInputAccess()` — mid-session switching via `RTCRtpSender.replaceTrack`.
- **`audioInputDeviceId`** option on connect (`deviceId: { ideal }` for initial GUM).
- **`client/src/browser/microphone.ts`** helpers exported from `@voicethere/client/browser`.

## [0.7.26] - 2026-08-05

### Added

- **ICE recovery (relay-leaning)** — before same-session auto-reconnect budget: on PeerConnection fail (or stuck ICE checking ≥12s with `nominated=0`), rebuild via signaling with `iceTransportPolicy=relay`. Uses `onIceRecovery` / `maxIceRecoveryAttempts` (default **1**) and does **not** increment `autoReconnectAttempts` or call `onReconnecting`. Set `maxIceRecoveryAttempts=0` for legacy behavior; `iceRecoveryStuckCheckingMs=0` disables proactive stuck-checking.
- **`webrtc ice_triage`** — compact diagnostics line (selected/nominated/succeeded/failed + host/srflx/relay counts) in `formatWebRtcDiagnosticsLines` / `formatIceTriageLine`.

## [0.7.25] - 2026-08-03

### Fixed

- **`session_reconnect_token`** — after updating join credentials, forward the control message to `onControlMessage` so E2E waiters and app hooks observe the token (previously returned early after internal update only).

## [0.7.24] - 2026-08-03

### Added

- **`onReconnected`** — callback after same-session reconnect reaches ready again (not on first connect). Enables load/e2e mid-turn phrase resend without treating reconnect as a fresh session.

## [0.7.23] - 2026-08-03

### Added

- **`session_reconnect_token`** — voice-control handler updates in-memory join credentials when the runner mints an opaque reconnect token; same-session `reconnect()` and auto-reconnect open signaling with the latest token.
- **`forceCloseSignalingForTests()`** — test/E2E hook on `BrowserVoiceSession` to force-close the signaling WebSocket and trigger `signaling_closed` auto-reconnect.

## [0.7.22] - 2026-07-31

### Fixed

- **POST `/sessions` 429 mapping** — monthly usage gate responses (`NWRTC_MONTHLY_USAGE_EXCEEDED`) now surface `MONTHLY_USAGE_EXCEEDED` instead of always `CAPACITY_EXCEEDED`.

## [0.7.21] - 2026-07-31

### Fixed

- **`getConnectionState()` after idle kick** — inbound `session_close` now sets internal `connectionState` to `closed` (matching connection status), so callers polling `getConnectionState()` observe the disconnect.

## [0.7.20] - 2026-07-31

### Changed

- **Deps** — `@node-webrtc-rust/{sdk,signaling}` **0.7.0** (Opus SDP omits `maxaveragebitrate` unless env set; encode default 400 kbps).

## [0.7.19] - 2026-07-30

### Fixed

- **Inbound `session_close`** — idle kick and other server-initiated closes now emit a non-recoverable `session_error` (`SESSION_IDLE_TIMEOUT` or `WEBRTC_CONNECTION_CLOSED`) and stop auto-reconnect so dashboard chat does not stay "Connected".
- **`auto_reconnect_exhausted`** — emits `WEBRTC_RECONNECT_EXHAUSTED`, marks the session terminal, and publishes a closed/not-ready connection snapshot.

## [0.7.18] - 2026-07-30

### Fixed

- **Browser ICE:** send the SDP answer immediately after `setLocalDescription` and trickle candidates via `onicecandidate`, instead of waiting for `iceGatheringState === "complete"`. Waiting for gather-complete delayed CreatePermission on the runner and caused Chromium sessions (especially TURN relay) to fail with `WEBRTC_CONNECTION_FAILED` while Node clients succeeded.
- **`waitForConnected`:** fail fast when `connectionState` / `iceConnectionState` enter `failed` or `disconnected`, instead of waiting for the full timeout (dashboard half-open recovery).

## [0.7.17] - 2026-07-28

### Changed

- Treat control-channel JSON `position` as high-frequency: log at debug (with `keepalive` / `state` / `tick`) so load/redis-sync smokes stay quiet unless `LOAD_TEST_CLIENT_DEBUG=1`.

## [0.7.16] - 2026-07-28

### Changed

- Stop logging `dc/control_not_open` / `dc/sync_not_open` on every failed send while channels are connecting. Open/close transitions remain single `dc/open` / `dc/close` events (avoids spam from readiness polls).

## [0.7.15] - 2026-07-28

### Added

- **`StartSessionOptions.signal`** — optional `AbortSignal` cancels `POST /sessions` and status-poll fetches/retry sleeps via `fetchSessionApi` / `pollSessionStatus`.
- **`CLIENT_CAPABILITIES.startSessionAbortSignal`** — explicit capability flag so load/soak harnesses can fail closed when the installed package cannot cancel in-flight provisioning.

### Notes

- Consumers that require abortable `startSession` (canonical voice soak) must install this release (or newer). Older published `0.7.14` builds do not advertise the capability.

## [0.7.14] - 2026-07-27

### Added

- **`disconnectAsync()`** — awaitable terminal cleanup barrier; awaits Node runtime `closeAsync()` when present. Close failure is diagnostic-only and never aborts cleanup. Emits `peer_close` (redacted).
- **`CLIENT_CAPABILITIES.iceTransportPolicy`** — explicit package capability export for e2e fail-closed checks (`/browser` and `/node` entry points).
- **`iceTransportPolicy`** option — `"all" | "relay"` pass-through to `RTCConfiguration` for forced-relay TURN smokes.

### Changed

- **`disconnect()` remains synchronous** — terminal invalidation (timers, WebSocket, peer/channels, mic) using standard sync `pc.close()`. Prefer `disconnectAsync()` when callers need to await native cleanup.
- **Removed startup ICE PC reconstruction** — race-prone automatic peer rebuild on failed/disconnected startup was dropped. Existing same-session signaling reconnect is unchanged.
- Diagnostic redaction covers `http(s)`, `ws(s)`, `turn(s)`, `stun` URIs, join tokens, JSON credentials, and SDP `ice-pwd`; async diagnostic handler rejections are isolated.

## [0.7.13] - 2026-07-26

### Added

- **ICE candidate-pair diagnostics** — `getWebRtcDiagnostics()` / `summarizeRtcStatsReport` now resolve local/remote candidate types for every retained pair (order-independent), including failed non-selected pairs. Aggregate counts add `prflx` / unknown local candidates and total local candidate reports. Formatted lines stay redacted (no addresses, ports, URLs, or credentials).

## [0.7.12] - 2026-07-24

### Added

- **`fetchSessionApi`** — retries session-service `POST`/`GET` on Envoy-style 502–504 / `upstream connect error` / connection termination (and network `fetch failed`), with short backoff. Wired into `startSession` and status polling so rolling deploys do not fail one-shot polls.

## [0.7.11] - 2026-07-23

### Changed

- **Adaptive session provisioning polling** — replace fixed 1s status polls with backoff + jitter, and honor Session API `retry_after_ms` hints to cut control-plane load during wait queues.

## [0.7.10] - 2026-07-21

### Fixed

- **Same-session reconnect after `WEBRTC_SDP_NEGOTIATION_FAILED`** — malformed/empty remote offers (missing `a=ice-ufrag`) now trigger signaling reconnect under the default `same-session` policy so `waitForConnected()` can recover instead of hanging until timeout (scale-up burst flake class).

## [0.7.9] - 2026-07-17

### Added

- **`WEBRTC_SDP_NEGOTIATION_FAILED`** — local `session_error` when the inbound server offer handler fails (step name + underlying error in the message).
- **Offer handler step logs** — `offer_step` / `offer_handler_failed` debug events for `set_remote_description`, `create_answer`, ICE gathering, and `answer_sent` triage.

### Fixed

- **`waitForConnected()` after early offer failure** — preserve non-retriable SDP handler errors via `pendingConnectFailure` so callers fail fast instead of waiting for the connect timeout.

## [0.7.8] - 2026-07-17

### Fixed

- **Terminal `session_error` vs transport failure** — when the server sends `session_error` with `recoverable: false` (e.g. `AGENT_HANDLER_FAILED`), mark the session as gracefully disconnected so auto-reconnect does not overwrite the error with `WEBRTC_CONNECTION_FAILED`.

## [0.7.7] - 2026-07-15

### Changed

- **Data-channel debug noise** — `keepalive`, `state`, and `tick` payloads log at `debug` instead of `info` (inbound and `sendToAgent` outbound). Staging E2E omits them unless `LOAD_TEST_CLIENT_DEBUG=1`.

## [0.7.6] - 2026-07-15

### Added

- **Same-session ICE/WebRTC auto-reconnect** — transient `failed` or unexpected `closed` peer connections schedule an exponential-backoff reconnect (default up to 4 attempts) without re-provisioning.
- **`WebRtcConnectRetryError`** — internal retriable signal so `waitForConnected()` keeps waiting across reconnect attempts until `timeoutMs` or `maxAutoReconnectAttempts` is exhausted.

### Fixed

- **`waitForConnected()` during reconnect** — preserve the connect wait promise across signaling rejoin and ignore intentional peer-connection teardown when applying a replacement server offer.

## [0.7.5] - 2026-07-13

### Changed

- **`waitForConnected()` timeout** — error message includes connection phase, peer connection state, and data-channel flags for E2E/Loki triage without extra debug tooling.

## [0.7.4] - 2026-07-10

### Added

- **`getWebRtcDiagnostics()`** on `BrowserVoiceSession` — ICE transport state plus `getStats()` candidate-pair / relay summary for connect failure triage in staging E2E.

## [0.7.3] - 2026-07-07

### Fixed

- **`waitForIceGatheringComplete` on Node** — fall back to `onicegatheringstatechange` when `RTCPeerConnection.addEventListener` is unavailable (`@node-webrtc-rust/sdk`), fixing headless E2E load tests that use `@voicethere/client/node`.

## [0.7.2] - 2026-07-07

### Fixed

- **Browser answer ICE gathering** — wait for local ICE gathering to complete before sending the SDP answer (matches agent offer and `@node-webrtc-rust/signaling` auto-negotiate), reducing first-connect `WEBRTC_CONNECTION_FAILED` when TURN relay candidates are required.

## [0.7.1] - 2026-07-07

### Added

- **WebRTC connection status tracking** — `onConnectionStatus` on `connectBrowserSession` / `connectBrowserVoiceSession` reports phases from signaling through media or data-channel readiness; `getConnectionStatus()` snapshots the current state.
- **Readiness-aware `waitForConnected()`** — voice sessions resolve when the peer connection is connected and inbound/outbound audio tracks are live; data sessions resolve when `voice-control` and `voicethere-sync` are open; `voice+data` requires both.
- **`MONTHLY_USAGE_EXCEEDED` failure code** — provisioning failures now surface monthly usage limit errors from the session API.

### Changed

- **Embed widget and React starter** — show WebRTC connection progress after provisioning (not only orchestrator job status).
- **Embed widget provisioning UI** — stable connecting label and spinner while queued/provisioning instead of rapidly updating status text.

### Fixed

- **Initial signaling join** — first connect uses a dedicated join path instead of the same-session reconnect flow, avoiding spurious peer-connection resets and reconnect debug noise.

## [0.7.0] - 2026-07-03

### Added

- **Typed session modes** — `ProvisionedRunnerModeType` / `BrowserSessionModeType` enums and matching type aliases for runner (`voice`, `data`, `voice+data`) vs browser (`voice`, `chat`, `voice+data`) session modes.
- **`mode` on session credentials** — provisioning responses now include the server-runner mode; defaults to `voice` when omitted.
- **`mode` on `connectBrowserSession`** — optional client mode with server mismatch guards; resolved `mode` is returned on `BrowserSession`.
- **Embed widget `mode` option** — `createVoiceThereWidget` accepts `mode` (defaults to `chat`).
- **Public exports** — session mode types exported from `@voicethere/client/browser`, `@voicethere/client/embed`, and `@voicethere/client/node`.

### Changed

- **`connectBrowserSession` mic request** — `requestMic` is derived from resolved mode (`voice` and `voice+data` request mic; data-only provisioning maps to `chat` without mic).

## [0.6.1] - 2026-06-28

### Fixed

- **Browser session wrapper callback forwarding** — `connectBrowserSession` now forwards `onAgentAudioTrack`, `onBinaryMessage`, and `onSyncBinaryMessage` to the voice session layer.

### Added

- **Split binary receive callbacks** — browser voice sessions now support a dedicated `onSyncBinaryMessage` callback for `voicethere-sync`, while `onBinaryMessage` handles `voice-control` binary frames.
- **Regression coverage** — added tests to lock callback forwarding and channel-specific binary routing.

## [0.6.0] - 2026-06-28

### Changed

- **Browser dependency boundary** — browser-facing client entrypoints no longer import or re-export `@node-webrtc-rust/sdk`, preventing accidental native bindings resolution in CDN/browser builds.
- **Local connection error surface** — moved shared connection error helpers into client-local sources so browser/session modules stay signaling-only.

### Added

- **Boundary regression tests** — added tests that fail if browser-facing sources reintroduce `@node-webrtc-rust/sdk` imports.

## [0.5.7] - 2026-06-28

### Added

- **Root connection error handler surface** — session and signaling transport errors now bubble to the process-wide root connection error handler so apps can centralize telemetry/logging without wiring `.on("error")` on every connection.

## [0.5.6] - 2026-06-23

### Added

- **`onDebugEvent` ICE tracing** — `webrtc/ice_connection_state`, `webrtc/ice_gathering_state`, and `signaling/join_sent` for headless E2E connect diagnostics.

### Changed

- **Dependencies** — `@node-webrtc-rust/signaling@0.6.2`; peer `@node-webrtc-rust/sdk` `>=0.6.2`.

## [0.5.5] - 2026-06-20

### Fixed

- **`waitForConnected` after transport failure** — clear the internal connect promise when the peer connection enters `failed` or `closed` so same-session auto-reconnect and a subsequent `waitForConnected()` can succeed instead of hanging on a stale rejected promise.
- **`micPump: "external"` Node connect** — send a short PCM kick on mic attach (before answer handling) so headless load tests emit RTP during ICE like the default silent pump.

## [0.5.4] - 2026-06-19

### Added

- **`micPump`** on `connectBrowserVoiceSession` — `'silent'` (default) or `'external'` so headless load tests can pump scripted PCM via `writeSample` without racing the silent mic loop

## [0.5.3] - 2026-06-19

### Added

- **`reconnectPolicy`** on `connectBrowserSession` / `connectBrowserVoiceSession` — `same-session` (default) auto-retries signaling with the same credentials and `peerId`; `new-session` disables auto-retry
- **`onReconnecting(attempt)`** callback during same-session auto-retry (embed + dashboard status)
- **`maxAutoReconnectAttempts`** (default 4) with exponential backoff
- **`waitForConnected()`** on `connectBrowserSession` return value — await WebRTC `connected` before treating the session as ready
- **`reconnect()`** on browser voice sessions — manual same-session signaling re-join

### Changed

- Recoverable WebRTC disconnects (`WEBRTC_CONNECTION_FAILED`, `WEBRTC_CONNECTION_CLOSED`) emit `session_error` with `recoverable: true` and trigger same-session retry when policy allows

## [0.5.2] - 2026-06-19

### Added

- **`session-errors` module** — shared error codes, `SessionErrorEvent` type, `isSessionErrorEvent`, legacy `agent_error` mapping
- **`onSessionError`** on `startSession` and `connectBrowserSession` — provisioning failures, WebRTC errors, and runner `session_error` DC events
- **`customerContext`** on voice/browser sessions — forwarded in `session_hello` for agent `errorHook` context
- Exports from `@voicethere/client/browser`: `SESSION_ERROR_CODES`, `createLocalSessionError`, `emitSessionError`, related types
- **`sendCloseSignal(reason?)`** on browser voice sessions — asks the server to close the WebRTC leg before the client disconnects
- **`connectDataSession`** (browser and `@voicethere/client/node`) — DataChannel-only session without a microphone

## [0.5.1] - 2026-06-18

### Fixed

- Node headless voice (`@voicethere/client/node`): the microphone track is now attached with `addTrack` before the remote description is set, so the answer SDP includes `sendrecv`.
- After the connection is up, the Node mic sends a short kick frame and then silent PCM frames through `writeSample`, so the server receives the audio track and starts the voice agent. The pump stops when the connection leaves `connected`.

### Changed

- Browser test harness README: documents the CORS requirements for calling the session API from the browser.

## [0.5.0] - 2026-06-17

### Added

- `@voicethere/client/node` — headless E2E runtime (`createNodeWebRtcRuntime`) using `ws` + `@node-webrtc-rust/sdk`
- Injectable `WebRtcRuntime` on `connectBrowserVoiceSession` for Node test harnesses
- `waitForConnected`, `onControlMessage` on browser voice sessions

## [0.4.0] - 2026-06-16

### Added

- `BrowserVoiceSession.sendBinary` / `sendSyncBinary` — send `ArrayBuffer`/`Uint8Array` on control or sync data channels.
- `onBinaryMessage` callback for inbound binary frames.
- Export `VOICE_SYNC_CHANNEL_LABEL` (matches helpers / agent sync channel).

## [0.3.0] - 2026-06-15

### Added

- `@voicethere/client/browser` — voice + DC text chat, async session provisioning poll, debug console, mic visualizer
- `@voicethere/client/embed` — `createVoiceThereWidget` floating chat launcher
- `templates/` — React hook, embed HTML, debug page starters
- CI workflow and release tag publish (mirror `@voicethere/cli`)

## [0.1.0]

- Initial `connectVoiceSession` cloud/local signaling helper
