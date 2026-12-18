/** Deterministic clock: sleep() advances time instead of waiting. */
export class FakeClock {
  private time: number;

  constructor(start = Date.parse("2026-12-18T12:00:00Z")) {
    this.time = start;
  }

  readonly now = (): number => this.time;

  readonly sleep = async (ms: number): Promise<void> => {
    this.time += Math.max(0, ms);
  };

  advance(ms: number): void {
    this.time += ms;
  }
}
