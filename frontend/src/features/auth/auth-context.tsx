"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

import { api, setToken, UNAUTHORIZED_EVENT } from "@/lib/api";
import type { TokenResponse, User } from "@/lib/types";

interface AuthContextValue {
  ready: boolean;
  user: User | null;
  login: (email: string, password: string) => Promise<void>;
  setup: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function restore() {
      // The session cookie is httpOnly, so ask the API who we are instead of
      // looking for a token in storage.
      try {
        const me = await api<User>("/auth/me");
        if (!cancelled) setUser(me);
      } catch {
        setToken(null);
      } finally {
        if (!cancelled) setReady(true);
      }
    }
    void restore();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onUnauthorized = () => setUser(null);
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, []);

  const authenticate = useCallback(async (path: string, email: string, password: string) => {
    const response = await api<TokenResponse>(path, {
      method: "POST",
      json: { email, password },
    });
    setToken(response.access_token);
    setUser(await api<User>("/auth/me"));
  }, []);

  const login = useCallback(
    (email: string, password: string) => authenticate("/auth/login", email, password),
    [authenticate]
  );

  const setup = useCallback(
    (email: string, password: string) => authenticate("/auth/setup", email, password),
    [authenticate]
  );

  const logout = useCallback(async () => {
    try {
      await api("/auth/logout", { method: "POST" });
    } catch {
      // Local state must clear even when the cookie could not be revoked.
    }
    setToken(null);
    setUser(null);
  }, []);

  const value = useMemo(
    () => ({ ready, user, login, setup, logout }),
    [ready, user, login, setup, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider");
  return context;
}
