"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";

import { useAuth } from "@/features/auth/auth-context";
import { useI18n } from "@/features/i18n/i18n-context";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/format";
import { PasswordInput } from "@/components/password-input";
import { Button, ErrorBox, Field, Input } from "@/components/ui";

export default function LoginPage() {
  const { login, user, ready } = useAuth();
  const { t } = useI18n();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [setupRequired, setSetupRequired] = useState(false);

  useEffect(() => {
    if (ready && user) router.replace("/overview");
  }, [ready, user, router]);

  useEffect(() => {
    api<{ setup_required: boolean }>("/auth/status")
      .then((status) => setSetupRequired(status.setup_required))
      .catch(() => undefined);
  }, []);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(email, password);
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
            <h1>Grupora</h1>
          </div>
          <p className="muted">{t("One post. Every community. One place.")}</p>
        </div>

        {setupRequired ? (
          <div className="notice">
            {t("No owner account exists yet.")}{" "}
            <Link href="/setup">{t("Create the first account")}</Link>.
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
        <PasswordInput
          label="Password"
          required
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />

        {error ? <ErrorBox message={error} /> : null}

        <Button type="submit" loading={busy}>
          Sign in
        </Button>
      </form>
    </main>
  );
}
