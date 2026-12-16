"use client";

import { useCallback, useEffect, useState } from "react";

export type OnboardingStatus = "dismissed" | "completed";

interface OnboardingState {
  status: OnboardingStatus;
  at: string;
}

const STORAGE_KEY = "grupora.onboarding.campaigns.v1";

function readState(): OnboardingState | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<OnboardingState> | null;
    if (parsed?.status !== "dismissed" && parsed?.status !== "completed") return null;
    return { status: parsed.status, at: parsed.at ?? "" };
  } catch {
    // Corrupt or unavailable storage: treat it as a fresh guide.
    return null;
  }
}

export function useCampaignOnboarding() {
  const [state, setState] = useState<OnboardingState | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setState(readState());
    setReady(true);
  }, []);

  const persist = useCallback((status: OnboardingStatus) => {
    const next: OnboardingState = { status, at: new Date().toISOString() };
    setState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Private mode or quota: keep the in-memory state for this session.
    }
  }, []);

  const dismiss = useCallback(() => persist("dismissed"), [persist]);
  const complete = useCallback(() => persist("completed"), [persist]);

  return {
    ready,
    hidden: !ready || state !== null,
    status: state?.status ?? null,
    dismiss,
    complete,
  };
}
