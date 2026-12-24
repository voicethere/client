import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createVisitorIdStore } from "./visitor-id.js";

const KEY = "vt:visitor:proj-1";
const ID_FORMAT = /^v1_[0-9a-f]{32}$/;

let data: Map<string, string>;
let setItem: ReturnType<typeof vi.fn>;
let getItem: ReturnType<typeof vi.fn>;
let removeItem: ReturnType<typeof vi.fn>;

beforeEach(() => {
  data = new Map();
  getItem = vi.fn((key: string) => data.get(key) ?? null);
  setItem = vi.fn((key: string, value: string) => {
    data.set(key, value);
  });
  removeItem = vi.fn((key: string) => {
    data.delete(key);
  });
  vi.stubGlobal("localStorage", { getItem, setItem, removeItem });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("createVisitorIdStore", () => {
  it("does not read, write or delete anything while consent is not reported", () => {
    data.set(KEY, `v1_${"a".repeat(32)}`);
    const store = createVisitorIdStore("proj-1");
    expect(store.current()).toBeNull();
    store.reset();
    expect(getItem).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
    expect(removeItem).not.toHaveBeenCalled();
    expect(data.get(KEY)).toBe(`v1_${"a".repeat(32)}`);
  });

  it("creates the ID on first use, not at construction, and reuses it", () => {
    const store = createVisitorIdStore("proj-1", true);
    expect(setItem).not.toHaveBeenCalled();
    const first = store.current();
    expect(first).toMatch(ID_FORMAT);
    expect(data.get(KEY)).toBe(first);
    expect(store.current()).toBe(first);
    expect(setItem).toHaveBeenCalledTimes(1);
  });

  it("a stored ID is kept by a store without consent and reused once consent is given", () => {
    const first = createVisitorIdStore("proj-1", true).current();
    const without = createVisitorIdStore("proj-1");
    expect(without.current()).toBeNull();
    expect(data.get(KEY)).toBe(first);
    without.setConsent(true);
    expect(without.current()).toBe(first);
  });

  it("refusing consent deletes the stored ID and later reads return null", () => {
    const store = createVisitorIdStore("proj-1", true);
    store.current();
    store.setConsent(false);
    expect(data.has(KEY)).toBe(false);
    expect(store.current()).toBeNull();
    store.reset();
    expect(data.has(KEY)).toBe(false);
    expect(setItem).toHaveBeenCalledTimes(1);
  });

  it("consent false at construction deletes a stored ID", () => {
    data.set(KEY, `v1_${"b".repeat(32)}`);
    createVisitorIdStore("proj-1", false);
    expect(data.has(KEY)).toBe(false);
  });

  it("replaces a stored value in a wrong format", () => {
    data.set(KEY, "not-an-id");
    const id = createVisitorIdStore("proj-1", true).current();
    expect(id).toMatch(ID_FORMAT);
    expect(data.get(KEY)).toBe(id);
  });

  it("re-reads storage on every use so a second tab's ID wins", () => {
    const store = createVisitorIdStore("proj-1", true);
    store.current();
    const other = `v1_${"c".repeat(32)}`;
    data.set(KEY, other);
    expect(store.current()).toBe(other);
  });

  it("reset gives a new ID on the next use", () => {
    const store = createVisitorIdStore("proj-1", true);
    const first = store.current();
    store.reset();
    expect(data.has(KEY)).toBe(false);
    const second = store.current();
    expect(second).toMatch(ID_FORMAT);
    expect(second).not.toBe(first);
  });

  it("uses a separate key per project", () => {
    const a = createVisitorIdStore("proj-1", true).current();
    const b = createVisitorIdStore("proj-2", true).current();
    expect(a).not.toBe(b);
    expect(data.get("vt:visitor:proj-2")).toBe(b);
  });

  it("falls back to an in-memory ID when storage throws on every call", () => {
    const boom = () => {
      throw new Error("blocked");
    };
    vi.stubGlobal("localStorage", {
      getItem: boom,
      setItem: boom,
      removeItem: boom,
    });
    const store = createVisitorIdStore("proj-1", true);
    const id = store.current();
    expect(id).toMatch(ID_FORMAT);
    expect(store.current()).toBe(id);
    store.reset();
    expect(store.current()).not.toBe(id);
    store.setConsent(false);
    expect(store.current()).toBeNull();
  });

  it("falls back to an in-memory ID when the write fails because storage is full", () => {
    setItem.mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    const store = createVisitorIdStore("proj-1", true);
    const id = store.current();
    expect(id).toMatch(ID_FORMAT);
    expect(store.current()).toBe(id);
    expect(data.has(KEY)).toBe(false);
  });

  it("works when localStorage does not exist", () => {
    vi.stubGlobal("localStorage", undefined);
    const store = createVisitorIdStore("proj-1", true);
    const id = store.current();
    expect(id).toMatch(ID_FORMAT);
    expect(store.current()).toBe(id);
  });
});
