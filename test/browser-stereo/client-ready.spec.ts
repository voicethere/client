import { expect, test } from "@playwright/test";

import {
  startControlPeer,
  type ControlPeer,
} from "../helpers/real-control-peer.ts";

type Win = {
  __connect(
    wsUrl: string,
    sessionId: string,
    preferStereoPlayback: boolean | undefined,
    peerId: string,
    dataOnly?: boolean,
  ): Promise<void>;
  __sendToAgent(payload: Record<string, unknown>): void;
  __close(): Promise<void>;
};

const BARRIER = "test_barrier";
let peer: ControlPeer | null = null;

test.afterEach(async ({ page }) => {
  await page
    .evaluate(() => (window as unknown as Win).__close())
    .catch(() => undefined);
  await peer?.close();
  peer = null;
});

async function connectAndBarrier(
  page: import("@playwright/test").Page,
  room: string,
  protocol: string,
  dataOnly = false,
): Promise<string[]> {
  peer = await startControlPeer({ room, protocol, audio: !dataOnly });
  await page.goto("/page.html");
  await page.evaluate(
    ([u, s, id, d]) =>
      (window as unknown as Win).__connect(u, s, undefined, id, d),
    [peer.wsUrl, room, `client-${room}`, dataOnly] as const,
  );
  // An application message goes out after everything the client sends on its own at channel open.
  await page.evaluate(
    (type) => (window as unknown as Win).__sendToAgent({ type }),
    BARRIER,
  );
  await expect
    .poll(() => peer!.received.some((m) => m.type === BARRIER), {
      timeout: 20_000,
    })
    .toBe(true);
  return peer.received.map((m) => String(m.type));
}

test("Chromium: the runner announces the gate, the client says it can hear once, before application messages", async ({
  page,
}) => {
  await connectAndBarrier(page, "ready-browser", "client-ready");
  // Playback state arrives after the barrier in some runs: wait for the one ready, then assert the whole order.
  await expect
    .poll(
      () => peer!.received.filter((m) => m.type === "client_ready").length,
      { timeout: 20_000 },
    )
    .toBe(1);
  const all = peer!.received.map((m) => String(m.type));
  expect(["client_ready_pending", "client_ready"]).toContain(all[0]);
  expect(all.indexOf("test_barrier")).toBeGreaterThan(
    all.indexOf("client_ready_pending") === -1
      ? all.indexOf("client_ready")
      : all.indexOf("client_ready_pending"),
  );
  expect(all.filter((t) => t === "client_ready")).toHaveLength(1);
  expect(
    all.filter((t) => t === "client_ready_pending").length,
  ).toBeLessThanOrEqual(1);
  const ready = peer!.received.find((m) => m.type === "client_ready");
  expect(ready?.reason).toBe("audio_playing");
  const pending = all.indexOf("client_ready_pending");
  if (pending !== -1) expect(pending).toBeLessThan(all.indexOf("client_ready"));
});

test("Chromium: a runner without the token gets neither message", async ({
  page,
}) => {
  const types = await connectAndBarrier(page, "ready-browser-legacy", "");
  expect(types).toEqual([BARRIER]);
  // Give a late message a chance, then check again: a later ready would be a failure of the same rule.
  await page.waitForTimeout(1500);
  expect(peer!.received.map((m) => String(m.type))).toEqual([BARRIER]);
});

test("Chromium: a data-only session with the token sends client_ready with reason no_audio before application messages", async ({
  page,
}) => {
  await connectAndBarrier(page, "ready-browser-data", "client-ready", true);
  expect(peer!.received.map((m) => String(m.type))).toEqual([
    "client_ready",
    BARRIER,
  ]);
  expect(peer!.received[0]?.reason).toBe("no_audio");
});

test("Chromium: a data-only session without the token gets neither message", async ({
  page,
}) => {
  await connectAndBarrier(page, "ready-browser-data-legacy", "", true);
  await page.waitForTimeout(1500);
  expect(peer!.received.map((m) => String(m.type))).toEqual([BARRIER]);
});
