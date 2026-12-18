"use client";

import { FormEvent, useEffect, useRef, useState } from "react";

import { StatusBadge } from "@/components/status-badge";
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorBox,
  Field,
  Input,
  Notice,
  PageHeader,
  Select,
  Spinner,
} from "@/components/ui";
import { api } from "@/lib/api";
import { errorMessage, formatBytes, formatDateTime, humanize } from "@/lib/format";
import { useI18n } from "@/features/i18n/i18n-context";
import { localizedSystemText, type Locale } from "@/lib/i18n";
import { useApi } from "@/lib/hooks";
import type { Account, ConnectionType, Settings } from "@/lib/types";

type AccountAction = "check" | "disconnect" | "delete";

interface AccountBusy {
  id: string;
  action: AccountAction;
}

interface AccountNotice {
  tone: "success" | "error";
  message: string;
}

interface FacebookPageOption {
  id: string;
  name: string;
}

const FACEBOOK_OAUTH_MESSAGES: Record<string, AccountNotice> = {
  denied: { tone: "error", message: "Facebook authorization was declined. You can try again." },
  invalid_state: {
    tone: "error",
    message: "The Facebook connection expired or could not be verified. Start again.",
  },
  no_pages: {
    tone: "error",
    message: "No Pages were returned. Confirm this account has Pages and the requested permissions.",
  },
  provider_error: {
    tone: "error",
    message: "Facebook could not complete the connection. Check the requested permissions and try again.",
  },
};

function AccountsCard() {
  const { locale, t } = useI18n();
  const { data, error, loading, reload } = useApi(() => api<Account[]>("/accounts"), []);
  const [name, setName] = useState("");
  const [type, setType] = useState<ConnectionType>("SESSION");
  const [token, setToken] = useState("");
  const [externalId, setExternalId] = useState("");
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState<AccountBusy | null>(null);
  const [notice, setNotice] = useState<AccountNotice | null>(null);
  const [confirm, setConfirm] = useState<{
    account: Account;
    action: "disconnect" | "delete";
  } | null>(null);
  const [oauthBusy, setOauthBusy] = useState(false);
  const [oauthLoading, setOauthLoading] = useState(false);
  const [pendingSessionId, setPendingSessionId] = useState<string | null>(null);
  const [availablePages, setAvailablePages] = useState<FacebookPageOption[]>([]);
  const [selectedPageId, setSelectedPageId] = useState("");
  const [connectingPage, setConnectingPage] = useState(false);

  useEffect(() => {
    const url = new URL(window.location.href);
    const result = url.searchParams.get("facebook_oauth");
    if (!result) return;

    url.searchParams.delete("facebook_oauth");
    window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);

    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(result)) {
      setNotice(FACEBOOK_OAUTH_MESSAGES[result] ?? {
        tone: "error",
        message: "Facebook could not complete the connection. Try again.",
      });
      return;
    }

    setOauthLoading(true);
    void api<FacebookPageOption[]>(`/accounts/facebook/oauth/sessions/${encodeURIComponent(result)}/pages`)
      .then((pages) => {
        if (pages.length === 0) {
          setNotice(FACEBOOK_OAUTH_MESSAGES.no_pages);
          return;
        }
        setPendingSessionId(result);
        setAvailablePages(pages);
        setSelectedPageId(pages[0].id);
        setNotice({
          tone: "success",
          message: "Facebook authorized. Choose the Page Grupora should connect.",
        });
      })
      .catch((err) => setNotice({ tone: "error", message: errorMessage(err) }))
      .finally(() => setOauthLoading(false));
  }, []);

  async function connectWithFacebook() {
    setOauthBusy(true);
    setNotice(null);
    try {
      const result = await api<{ authorization_url: string }>(
        "/accounts/facebook/oauth/authorize",
        { method: "POST" }
      );
      window.location.assign(result.authorization_url);
    } catch (err) {
      setNotice({ tone: "error", message: errorMessage(err) });
      setOauthBusy(false);
    }
  }

  async function connectSelectedPage() {
    if (!pendingSessionId || !selectedPageId) return;
    setConnectingPage(true);
    setNotice(null);
    try {
      await api<Account>(
        `/accounts/facebook/oauth/sessions/${encodeURIComponent(pendingSessionId)}/connect`,
        { method: "POST", json: { page_id: selectedPageId } }
      );
      setPendingSessionId(null);
      setAvailablePages([]);
      setSelectedPageId("");
      setNotice({ tone: "success", message: "Facebook Page connected." });
      await reload();
    } catch (err) {
      setNotice({ tone: "error", message: errorMessage(err) });
    } finally {
      setConnectingPage(false);
    }
  }

  async function onCreate(event: FormEvent) {
    event.preventDefault();
    setCreating(true);
    setFormError(null);
    setNotice(null);
    try {
      await api("/accounts", {
        method: "POST",
        json: {
          account_name: name,
          connection_type: type,
          access_token: token || null,
          external_account_id: externalId || null,
        },
      });
      setName("");
      setToken("");
      setExternalId("");
      setNotice({ tone: "success", message: t("Account added.") });
      await reload();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setCreating(false);
    }
  }

  async function check(account: Account) {
    setBusy({ id: account.id, action: "check" });
    setNotice(null);
    try {
      const result = await api<{ status: string; message: string }>(
        `/accounts/${account.id}/check`,
        { method: "POST" }
      );
      setNotice({
        tone: result.status === "CONNECTED" ? "success" : "error",
        message: `${localizedSystemText(locale, humanize(result.status))}: ${localizedSystemText(locale, result.message)}`,
      });
      await reload();
    } catch (err) {
      setNotice({ tone: "error", message: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  }

  async function disconnect(account: Account) {
    setBusy({ id: account.id, action: "disconnect" });
    setNotice(null);
    try {
      await api(`/accounts/${account.id}/disconnect`, { method: "POST" });
      setNotice({ tone: "success", message: t("Account disconnected.") });
      await reload();
    } catch (err) {
      setNotice({ tone: "error", message: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  }

  async function remove(account: Account) {
    setBusy({ id: account.id, action: "delete" });
    setNotice(null);
    try {
      await api(`/accounts/${account.id}`, { method: "DELETE" });
      setNotice({ tone: "success", message: t("Account deleted.") });
      await reload();
    } catch (err) {
      setNotice({ tone: "error", message: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card title="Facebook accounts" busy={loading && Boolean(data)}>
      <p className="muted" style={{ marginBottom: 14, fontSize: "0.86rem" }}>
        Tokens are encrypted at rest and never returned by the API. Passwords are never stored.
      </p>
      <div className="row gap" style={{ marginBottom: 14 }}>
        <Button onClick={connectWithFacebook} loading={oauthBusy} disabled={oauthLoading || Boolean(pendingSessionId)}>
          {t("Connect with Facebook")}
        </Button>
        {oauthLoading ? <Spinner label={t("Loading available Pages…")} /> : null}
      </div>
      {error ? <ErrorBox message={error} /> : null}
      {notice ? (
        <Notice tone={notice.tone} onClose={() => setNotice(null)}>
          {notice.message}
        </Notice>
      ) : null}
      {pendingSessionId && availablePages.length > 0 ? (
        <div className="form-grid" style={{ marginBottom: 18 }}>
          <Field label="Facebook Page">
            <Select value={selectedPageId} onChange={(event) => setSelectedPageId(event.target.value)}>
              {availablePages.map((page) => (
                <option key={page.id} value={page.id}>
                  {page.name}
                </option>
              ))}
            </Select>
          </Field>
          <div>
            <Button
              onClick={connectSelectedPage}
              loading={connectingPage}
              disabled={!selectedPageId || connectingPage}
            >
              {t("Connect selected Page")}
            </Button>
          </div>
        </div>
      ) : null}
      {loading && !data ? (
        <Spinner label="Loading accounts…" />
      ) : !data || data.length === 0 ? (
        <EmptyState
          title="No accounts yet"
          hint="Connect a Facebook account to publish through the official API or manual assist."
        />
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
        <th>{t("Name")}</th>
        <th>{t("Type")}</th>
        <th>{t("Status")}</th>
        <th>{t("External ID")}</th>
        <th>{t("Checked")}</th>
        <th style={{ textAlign: "right" }}>{t("Actions")}</th>
              </tr>
            </thead>
            <tbody>
              {data.map((account) => {
                const rowBusy = busy?.id === account.id;
                return (
                  <tr key={account.id}>
                    <td>{account.account_name}</td>
                    <td>{localizedSystemText(locale, account.connection_type === "SESSION" ? "Session (manual assist)" : "Page access token (official API)")}</td>
                    <td>
                      <StatusBadge status={account.connection_status} />
                    </td>
                    <td className="mono">{account.external_account_id ?? "—"}</td>
                    <td className="muted">{formatDateTime(account.last_checked_at, undefined, locale)}</td>
                    <td>
                      <div className="row gap" style={{ justifyContent: "flex-end" }}>
                        <Button
                          variant="secondary"
                          small
                          loading={rowBusy && busy?.action === "check"}
                          disabled={rowBusy && busy?.action !== "check"}
                          onClick={() => check(account)}
                        >
                          Check
                        </Button>
                        <Button
                          variant="ghost"
                          small
                          loading={rowBusy && busy?.action === "disconnect"}
                          disabled={rowBusy && busy?.action !== "disconnect"}
                          onClick={() => setConfirm({ account, action: "disconnect" })}
                        >
                          Disconnect
                        </Button>
                        <Button
                          variant="danger"
                          small
                          loading={rowBusy && busy?.action === "delete"}
                          disabled={rowBusy && busy?.action !== "delete"}
                          onClick={() => setConfirm({ account, action: "delete" })}
                        >
                          Delete
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <details style={{ marginTop: 18 }}>
        <summary>{t("Advanced: add an account manually")}</summary>
        <form className="form-grid" onSubmit={onCreate} style={{ marginTop: 14 }}>
          <div className="form-grid-2">
            <Field label="Account name">
              <Input required value={name} onChange={(event) => setName(event.target.value)} />
            </Field>
            <Field label="Connection type">
              <Select value={type} onChange={(event) => setType(event.target.value as ConnectionType)}>
                <option value="SESSION">{t("Session (manual assist)")}</option>
                <option value="PAGE_TOKEN">{t("Page access token (official API)")}</option>
              </Select>
            </Field>
          </div>
          <div className="form-grid-2">
            <Field label="Access token" hint="Optional. Stored encrypted.">
              <Input
                type="password"
                value={token}
                onChange={(event) => setToken(event.target.value)}
                autoComplete="off"
              />
            </Field>
            <Field label="Page / account ID" hint="Used by the official Graph adapter.">
              <Input value={externalId} onChange={(event) => setExternalId(event.target.value)} />
            </Field>
          </div>
          {formError ? <ErrorBox message={formError} /> : null}
          <div>
            <Button type="submit" loading={creating}>
              {t("Add account")}
            </Button>
          </div>
        </form>
      </details>

      <ConfirmDialog
        open={confirm !== null}
        title={localizedSystemText(
          locale,
          confirm?.action === "disconnect" ? "Disconnect account" : "Delete account"
        )}
        message={
          confirm
            ? confirm.action === "disconnect"
              ? t('Disconnect "{name}"? The stored token is removed.', {
                  name: confirm.account.account_name,
                })
              : t('Delete "{name}"?', { name: confirm.account.account_name })
            : ""
        }
        confirmLabel={confirm?.action === "disconnect" ? t("Disconnect") : t("Delete")}
        destructive={confirm?.action === "delete"}
        busy={busy?.id === confirm?.account.id}
        onCancel={() => setConfirm(null)}
        onConfirm={async () => {
          if (!confirm) return;
          const { account, action } = confirm;
          if (action === "disconnect") await disconnect(account);
          else await remove(account);
          setConfirm(null);
        }}
      />
    </Card>
  );
}

export default function SettingsPage() {
  const { locale, setLocale, t } = useI18n();
  const { data, error, loading, reload } = useApi(() => api<Settings>("/settings"), []);
  const [language, setLanguage] = useState<Locale>(locale);
  const languageChosen = useRef(false);
  const [timezone, setTimezone] = useState("UTC");
  const [maxAttempts, setMaxAttempts] = useState(3);
  const [backoff, setBackoff] = useState(60);
  const [interval, setIntervalSeconds] = useState(15);
  const [notifications, setNotifications] = useState<Record<string, boolean>>({});
  const [adapterParams, setAdapterParams] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(false), 4000);
    return () => clearTimeout(timer);
  }, [saved]);

  useEffect(() => {
    if (!data) return;
    if (!languageChosen.current) setLanguage(data.language ?? locale);
    setTimezone(data.timezone);
    setMaxAttempts(data.max_attempts);
    setBackoff(data.retry_backoff_seconds);
    setIntervalSeconds(data.scheduler_interval_seconds);
    setNotifications(data.notifications);
    setAdapterParams(data.adapter_params);
  }, [data, locale]);

  async function onSave(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setSaveError(null);
    setSaved(false);
    try {
      await api("/settings", {
        method: "PATCH",
        json: {
          language,
          timezone,
          max_attempts: maxAttempts,
          retry_backoff_seconds: backoff,
          scheduler_interval_seconds: interval,
          notifications,
          adapter_params: adapterParams,
        },
      });
      setSaved(true);
      await reload();
    } catch (err) {
      setSaveError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="stack">
      <PageHeader
        title="Settings"
        subtitle="Timezone, retry policy, scheduler cadence and connected accounts."
      />

      {error ? <ErrorBox message={error} /> : null}

      <Card title="General">
        {loading && !data ? (
          <Spinner />
        ) : data ? (
          <form className="form-grid" onSubmit={onSave}>
            <div className="form-grid-2">
              <Field label="Language" hint="Choose the language used across Grupora.">
                <Select
                  value={language}
                  onChange={(event) => {
                    const selected = event.target.value as Locale;
                    languageChosen.current = true;
                    setLanguage(selected);
                    setLocale(selected);
                  }}
                >
                  <option value="en">English</option>
                  <option value="es">Español</option>
                </Select>
              </Field>
              <Field label="Timezone" hint="IANA name, e.g. America/Argentina/Buenos_Aires">
                <Input value={timezone} onChange={(event) => setTimezone(event.target.value)} />
              </Field>
              <Field label="Scheduler interval (seconds)" hint="How often the queue is checked.">
                <Input
                  type="number"
                  min={5}
                  max={3600}
                  value={interval}
                  onChange={(event) => setIntervalSeconds(Number(event.target.value))}
                />
              </Field>
              <Field label="Max attempts per target" hint="Automatic retries stop at this limit.">
                <Input
                  type="number"
                  min={1}
                  max={10}
                  value={maxAttempts}
                  onChange={(event) => setMaxAttempts(Number(event.target.value))}
                />
              </Field>
              <Field label="Retry backoff (seconds)" hint="Multiplied by the attempt number.">
                <Input
                  type="number"
                  min={0}
                  max={86400}
                  value={backoff}
                  onChange={(event) => setBackoff(Number(event.target.value))}
                />
              </Field>
            </div>

            <div className="form-grid-2">
              <Field label="Notifications">
                {Object.keys(notifications).length === 0 ? (
                  <span className="muted">{t("No notification options available.")}</span>
                ) : (
                  <div className="checkbox-list">
                    {Object.entries(notifications).map(([key, value]) => (
                      <label key={key} className="checkbox-row">
                        <input
                          type="checkbox"
                          checked={value}
                          onChange={(event) =>
                            setNotifications({ ...notifications, [key]: event.target.checked })
                          }
                        />
                    {localizedSystemText(locale, key.replaceAll("_", " "))}
                      </label>
                    ))}
                  </div>
                )}
              </Field>
              <Field label="Adapters">
                {Object.keys(adapterParams).length === 0 ? (
                  <span className="muted">{t("No adapter options available.")}</span>
                ) : (
                  <div className="checkbox-list">
                    {Object.entries(adapterParams).map(([key, value]) => (
                      <label key={key} className="checkbox-row">
                        <input
                          type="checkbox"
                          checked={value}
                          onChange={(event) =>
                            setAdapterParams({ ...adapterParams, [key]: event.target.checked })
                          }
                        />
                    {localizedSystemText(locale, key.replaceAll("_", " "))}
                      </label>
                    ))}
                  </div>
                )}
              </Field>
            </div>

            <div className="form-grid-2">
              <div>
                <div className="field-label">{t("Storage")}</div>
                <span className="muted">
                  {data.storage.media_root} · {t("max {size} per file", { size: formatBytes(data.storage.max_bytes, locale) })}
                </span>
              </div>
              <div>
                <div className="field-label">{t("Scheduler")}</div>
                <span className="muted">
                  {t(data.scheduler.running ? "running" : "stopped")} · {t("every {seconds}s · adapters: {adapters}", {
                    seconds: new Intl.NumberFormat(locale).format(data.scheduler.interval_seconds),
                    adapters: data.adapters
                      .map((adapter) => localizedSystemText(locale, adapter))
                      .join(", "),
                  })}
                </span>
              </div>
            </div>

            {saveError ? <ErrorBox message={saveError} /> : null}
            {saved ? (
              <Notice tone="success" onClose={() => setSaved(false)}>
                Settings saved.
              </Notice>
            ) : null}

            <div>
              <Button type="submit" loading={saving}>
                Save settings
              </Button>
            </div>
          </form>
        ) : null}
      </Card>

      <AccountsCard />
    </div>
  );
}
