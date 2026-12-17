"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { usePathname } from "next/navigation";

import { useAuth } from "@/features/auth/auth-context";
import { api } from "@/lib/api";
import {
  normalizeLocale,
  readStoredLocale,
  resolveLocale,
  storeLocale,
  translate,
  type Locale,
  type MessageId,
  type MessageValues,
} from "@/lib/i18n";

interface I18nContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (id: MessageId, values?: MessageValues) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

const PAGE_TITLES: Record<string, MessageId> = {
  "/overview": "Overview",
  "/groups": "Groups",
  "/posts": "Posts",
  "/campaigns": "Campaigns",
  "/calendar": "Calendar",
  "/executions": "Executions",
  "/history": "History",
  "/settings": "Settings",
  "/login": "Sign in",
  "/setup": "Create owner account",
};

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const { ready, user } = useAuth();
  const pathname = usePathname();
  const [locale, setLocaleState] = useState<Locale>("en");

  const setLocale = useCallback((nextLocale: Locale) => {
    setLocaleState(nextLocale);
    if (typeof window !== "undefined") storeLocale(window.localStorage, nextLocale);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setLocale(
      resolveLocale({
        stored: readStoredLocale(window.localStorage),
        navigator: window.navigator.language,
      })
    );
  }, [setLocale]);

  useEffect(() => {
    if (!ready || !user) return;
    let active = true;
    void api<{ language?: unknown }>("/settings")
      .then((settings) => {
        const savedLocale = normalizeLocale(settings.language);
        if (active && savedLocale) setLocale(savedLocale);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [ready, user, setLocale]);

  useEffect(() => {
    document.documentElement.lang = locale;
    document
      .querySelector('meta[name="description"]')
      ?.setAttribute("content", translate(locale, "One post. Every community. One place."));
    const title = PAGE_TITLES[pathname];
    document.title = title ? `${translate(locale, title)} | Grupora` : "Grupora";
  }, [locale, pathname]);

  const value = useMemo<I18nContextValue>(
    () => ({ locale, setLocale, t: (id, values) => translate(locale, id, values) }),
    [locale, setLocale]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const context = useContext(I18nContext);
  if (!context) throw new Error("useI18n must be used inside I18nProvider");
  return context;
}
