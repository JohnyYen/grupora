"use client";

import { useCallback, useEffect, useState } from "react";

import { api } from "@/lib/api";
import { useI18n } from "@/features/i18n/i18n-context";

interface CampaignOnboardingState {
  dismissed: boolean;
}

function parseState(value: unknown): CampaignOnboardingState {
  if (
    typeof value !== "object" ||
    value === null ||
    !("dismissed" in value) ||
    typeof value.dismissed !== "boolean"
  ) {
    throw new Error("Invalid campaign onboarding state");
  }
  return { dismissed: value.dismissed };
}

export function useCampaignOnboarding() {
  const { t } = useI18n();
  const [dismissed, setDismissed] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function load() {
      try {
        const state = parseState(await api<unknown>("/onboarding/campaigns"));
        if (active) setDismissed(state.dismissed);
      } catch {
        if (active) {
          setDismissed(false);
          setError(t("Could not load the saved guide status. The guide is shown by default."));
        }
      } finally {
        if (active) setReady(true);
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, [t]);

  const dismiss = useCallback(async () => {
    setError(null);
    try {
      const state = parseState(
        await api<unknown>("/onboarding/campaigns", {
          method: "PUT",
          json: { dismissed: true },
        })
      );
      setDismissed(state.dismissed);
    } catch {
      setError(t("Could not save dismissal. The guide remains available."));
    }
  }, [t]);

  return {
    hidden: !ready || dismissed,
    error,
    dismiss,
  };
}
