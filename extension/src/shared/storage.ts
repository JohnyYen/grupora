/** Persistence boundary. The real implementation is chrome.storage.local; tests use MemoryStore. */

export interface KeyValueStore {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  remove(key: string): Promise<void>;
}

interface ChromeStorageAreaLike {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(key: string): Promise<void>;
}

export function chromeLocalStore(
  area: ChromeStorageAreaLike = chrome.storage.local,
): KeyValueStore {
  return {
    async get<T>(key: string): Promise<T | undefined> {
      const items = await area.get(key);
      return items[key] as T | undefined;
    },
    async set(key: string, value: unknown): Promise<void> {
      await area.set({ [key]: value });
    },
    async remove(key: string): Promise<void> {
      await area.remove(key);
    },
  };
}

/**
 * In-memory store with the same semantics as chrome.storage.local for tests and
 * for code paths that must not depend on a live browser.
 */
export class MemoryStore implements KeyValueStore {
  private readonly items = new Map<string, unknown>();

  constructor(initial: Record<string, unknown> = {}) {
    for (const [key, value] of Object.entries(initial)) {
      this.items.set(key, structuredClone(value));
    }
  }

  async get<T>(key: string): Promise<T | undefined> {
    if (!this.items.has(key)) return undefined;
    return structuredClone(this.items.get(key)) as T;
  }

  async set(key: string, value: unknown): Promise<void> {
    this.items.set(key, structuredClone(value));
  }

  async remove(key: string): Promise<void> {
    this.items.delete(key);
  }

  snapshot(): Record<string, unknown> {
    return Object.fromEntries(
      [...this.items.entries()].map(([key, value]) => [key, structuredClone(value)]),
    );
  }
}
