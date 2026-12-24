/**
 * Anonymous visitor ID kept by the embed widget, only after the site reports
 * consent. The ID is never logged.
 */

const VISITOR_KEY_PREFIX = "vt:visitor:";
const VISITOR_ID_PATTERN = /^v1_[0-9a-f]{32}$/;

function readLocalStorage(): Storage | null {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage;
  } catch {
    return null;
  }
}

function createVisitorId(): string | null {
  try {
    const cryptoApi = globalThis.crypto;
    if (!cryptoApi || typeof cryptoApi.getRandomValues !== "function") {
      return null;
    }
    const bytes = cryptoApi.getRandomValues(new Uint8Array(16));
    let hex = "";
    for (const byte of bytes) hex += byte.toString(16).padStart(2, "0");
    return `v1_${hex}`;
  } catch {
    return null;
  }
}

export type VisitorIdStore = {
  /** `true` = use, `false` = delete and stop, `undefined` = not reported. */
  setConsent: (consent: boolean | undefined) => void;
  /**
   * The ID for a session start or for the host. `null` without consent. With
   * consent it reads storage again, and creates the ID when none is stored.
   */
  current: () => string | null;
  /** Whether consent is currently `true`. */
  hasConsent: () => boolean;
  /** Forget the ID so the next start gets a new one. Does nothing without consent. */
  reset: () => void;
};

export function createVisitorIdStore(
  projectId: string,
  initialConsent?: boolean,
): VisitorIdStore {
  const key = `${VISITOR_KEY_PREFIX}${projectId || "default"}`;
  let consent: boolean | undefined;
  // Used for this page only when storage is blocked or full.
  let memoryId: string | null = null;

  const removeStored = (): void => {
    try {
      readLocalStorage()?.removeItem(key);
    } catch {
      /* storage unavailable */
    }
  };

  const readStored = (): string | null => {
    try {
      const value = readLocalStorage()?.getItem(key);
      return typeof value === "string" && VISITOR_ID_PATTERN.test(value)
        ? value
        : null;
    } catch {
      return null;
    }
  };

  const setConsent = (next: boolean | undefined): void => {
    consent = next;
    if (next === false) {
      memoryId = null;
      removeStored();
    }
  };

  const current = (): string | null => {
    if (consent !== true) return null;
    // Another tab may have changed it: read before every use.
    const stored = readStored();
    if (stored) return stored;
    if (memoryId) return memoryId;
    const created = createVisitorId();
    if (!created) return null;
    try {
      readLocalStorage()?.setItem(key, created);
    } catch {
      /* storage unavailable or full */
    }
    if (readStored() !== created) memoryId = created;
    return created;
  };

  const reset = (): void => {
    if (consent !== true) return;
    memoryId = null;
    removeStored();
  };

  setConsent(initialConsent);
  return { setConsent, current, reset, hasConsent: () => consent === true };
}
