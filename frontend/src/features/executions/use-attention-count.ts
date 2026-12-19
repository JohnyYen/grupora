"use client";

import { useEffect, useState } from "react";

import { api } from "@/lib/api";
import type { ExecutionSummary } from "@/lib/types";

const REFRESH_INTERVAL_MS = 60_000;

async function fetchAttentionCount(): Promise<number> {
  const summary = await api<ExecutionSummary>("/executions/summary");
  const targets = summary.targets ?? {};
  return (targets.UNKNOWN ?? 0) + (targets.REQUIRES_ACTION ?? 0);
}

/**
 * Number of campaign targets that need a human decision (UNKNOWN + REQUIRES_ACTION).
 * Refreshes every 60s while the tab is visible and whenever the window regains
 * focus. Failures are silent and resolve to 0 so the badge never blocks navigation.
 */
export function useAttentionCount(): number {
  const [count, setCount] = useState(0);

  useEffect(() => {
    let active = true;
    let inFlight = false;

    async function refresh() {
      if (!active || inFlight || document.visibilityState !== "visible") return;
      inFlight = true;
      try {
        const next = await fetchAttentionCount();
        if (active) setCount(next);
      } catch {
        if (active) setCount(0);
      } finally {
        inFlight = false;
      }
    }

    void refresh();
    const timer = window.setInterval(() => void refresh(), REFRESH_INTERVAL_MS);
    const onFocus = () => void refresh();
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void refresh();
    };

    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  return count;
}
