/** Stand-ins for the browser APIs the extension touches (chrome.*, fetch, DataTransfer). */

export class FakeDataTransfer {
  private fileList: File[] = [];
  private readonly data = new Map<string, string>();

  readonly items = {
    add: (file: File): void => {
      this.fileList.push(file);
    },
  };

  get files(): File[] {
    return this.fileList;
  }

  setData(format: string, value: string): void {
    this.data.set(format, value);
  }

  getData(format: string): string {
    return this.data.get(format) ?? "";
  }
}

export interface RecordedCall {
  url: string;
  init?: RequestInit;
}

type FetchStep = Response | Error | (() => Response | Error);

/** fetch() replacement that replays scripted responses and records every call. */
export function scriptedFetch(steps: FetchStep[]): {
  fetch: typeof fetch;
  calls: RecordedCall[];
} {
  const calls: RecordedCall[] = [];
  let index = 0;
  const fetchImpl = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    calls.push({ url: String(input), init });
    const step = steps[Math.min(index, steps.length - 1)];
    index += 1;
    const value = typeof step === "function" ? step() : step;
    if (value instanceof Error) throw value;
    if (!value) throw new Error("scriptedFetch: no response scripted");
    return value;
  };
  return { fetch: fetchImpl as typeof fetch, calls };
}

export function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
    ...init,
  });
}

/** Minimal chrome.storage.StorageArea stand-in. */
export class FakeStorageArea {
  private readonly items = new Map<string, unknown>();

  async get(key: string): Promise<Record<string, unknown>> {
    return this.items.has(key) ? { [key]: this.items.get(key) } : {};
  }

  async set(values: Record<string, unknown>): Promise<void> {
    for (const [key, value] of Object.entries(values)) this.items.set(key, value);
  }

  async remove(key: string): Promise<void> {
    this.items.delete(key);
  }

  raw(): Map<string, unknown> {
    return this.items;
  }
}

interface ManualTimer {
  handler: () => void;
  cancelled: boolean;
  ms: number;
}

/** Manual setTimeout replacement for deterministic timeout tests. */
export class ManualTimers {
  private timers: ManualTimer[] = [];

  readonly setTimer = (handler: () => void, ms: number): (() => void) => {
    const timer: ManualTimer = { handler, cancelled: false, ms };
    this.timers.push(timer);
    return () => {
      timer.cancelled = true;
    };
  };

  fireAll(): void {
    const pending = this.timers;
    this.timers = [];
    for (const timer of pending) {
      if (!timer.cancelled) timer.handler();
    }
  }

  pendingCount(): number {
    return this.timers.filter((timer) => !timer.cancelled).length;
  }
}
