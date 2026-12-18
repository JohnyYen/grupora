"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useCallback, useEffect, useState } from "react";

import { useAuth } from "@/features/auth/auth-context";
import { useI18n } from "@/features/i18n/i18n-context";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/format";
import { Button, ErrorBox, Field, Input } from "@/components/ui";

export default function SetupPage() {
  const { setup } = useAuth();
  const { t } = useI18n();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [statusError, setStatusError] = useState<string | null>(null);
  const mismatch = confirm.length > 0 && password !== confirm;

  const checkSetupStatus = useCallback(async () => {
    setStatusLoading(true);
    setStatusError(null);
    try {
      const status = await api<{ setup_required: boolean }>("/auth/status");
      setAllowed(status.setup_required);
    } catch (err) {
      setStatusError(errorMessage(err));
    } finally {
      setStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    void checkSetupStatus();
  }, [checkSetupStatus]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (password !== confirm) {
      setError(t("Passwords do not match"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await setup(email, password);
      router.replace("/overview");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-shell">
      <form className="auth-card" onSubmit={onSubmit}>
        <div className="auth-title">
          <div className="row gap">
            <span className="brand-mark">G</span>
            <h1>{t("Create owner account")}</h1>
          </div>
          <p className="muted">
            {t("This installation has a single owner. The setup is available only once.")}
          </p>
        </div>

        {allowed === false ? (
          <div className="warning-box">
          {t("Setup is already complete.")} <Link href="/login">{t("Sign in instead")}</Link>.
          </div>
        ) : null}

        {statusError ? (
          <div className="stack">
            <ErrorBox message={t("Could not check setup status: {error}", { error: statusError })} />
            <Button type="button" variant="secondary" loading={statusLoading} onClick={checkSetupStatus}>
              {t("Retry connection")}
            </Button>
          </div>
        ) : null}

        <Field label="Email">
          <Input
            type="email"
            required
            autoComplete="username"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </Field>
        <Field label="Password" hint={t("At least 8 characters.")}>
          <Input
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </Field>
        <Field label="Confirm password" hint={mismatch ? t("Passwords do not match.") : undefined}>
          <Input
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            aria-invalid={mismatch || undefined}
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
          />
        </Field>

        {error ? <ErrorBox message={error} /> : null}

        <Button
          type="submit"
          loading={busy || statusLoading}
          disabled={allowed !== true || mismatch || Boolean(statusError)}
        >
          Create account
        </Button>
      </form>
    </main>
  );
}
