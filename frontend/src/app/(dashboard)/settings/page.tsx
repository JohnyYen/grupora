"use client";

import { FormEvent, useEffect, useRef, useState } from "react";

import { StatusBadge } from "@/components/status-badge";
import {
  Badge,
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
import type {
  Account,
  ConnectionType,
  ExtensionDevice,
  ExtensionPairingCode,
  ExtensionSettings,
  Settings,
} from "@/lib/types";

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

interface ExtensionNotice {
  tone: "success" | "error";
  message: string;
}

function BrowserExtensionCard() {
  const { locale, t } = useI18n();
  const { data, error, loading, reload } = useApi(
    () => api<ExtensionSettings>("/settings/extension"),
    []
  );
  const {
    data: devices,
    error: devicesError,
    loading: devicesLoading,
    reload: reloadDevices,
  } = useApi(() => api<ExtensionDevice[]>("/extension/devices"), []);

  const [enabled, setEnabled] = useState(false);
  const [maxPerHour, setMaxPerHour] = useState(10);
  const [maxPerDay, setMaxPerDay] = useState(50);
  const [minDelay, setMinDelay] = useState(30);
  const [maxDelay, setMaxDelay] = useState(120);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [riskOpen, setRiskOpen] = useState(false);
  const [pairing, setPairing] = useState<ExtensionPairingCode | null>(null);
  const [pairingBusy, setPairingBusy] = useState(false);
  const [pairingError, setPairingError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [deviceNotice, setDeviceNotice] = useState<ExtensionNotice | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<ExtensionDevice | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [cooldownUntil, setCooldownUntil] = useState<string | null>(null);

  useEffect(() => {
    if (!data) return;
    setEnabled(data.enabled);
    setMaxPerHour(data.max_per_hour);
    setMaxPerDay(data.max_per_day);
    setMinDelay(data.min_delay_s);
    setMaxDelay(data.max_delay_s);
  }, [data]);

  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(false), 4000);
    return () => clearTimeout(timer);
  }, [saved]);

  useEffect(() => {
    const until = data?.cooldown_until ?? null;
    setCooldownUntil(until && new Date(until).getTime() > Date.now() ? until : null);
  }, [data]);

  async function onSave(event: FormEvent) {
    event.preventDefault();
    if (minDelay > maxDelay) {
      setSaveError(t("The minimum delay cannot be greater than the maximum delay."));
      return;
    }
    setSaving(true);
    setSaveError(null);
    setSaved(false);
    try {
      await api("/settings/extension", {
        method: "PATCH",
        json: {
          enabled,
          max_per_hour: maxPerHour,
          max_per_day: maxPerDay,
          min_delay_s: minDelay,
          max_delay_s: maxDelay,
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

  async function generatePairingCode() {
    setPairingBusy(true);
    setPairingError(null);
    setCopied(false);
    try {
      setPairing(
        await api<ExtensionPairingCode>("/settings/extension/pairing-codes", {
          method: "POST",
        })
      );
    } catch (err) {
      setPairingError(errorMessage(err));
    } finally {
      setPairingBusy(false);
    }
  }

  async function copyPairingCode() {
    if (!pairing) return;
    try {
      await navigator.clipboard.writeText(pairing.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setPairingError(t("Clipboard unavailable; select the code manually."));
    }
  }

  async function revokeDevice() {
    if (!revokeTarget) return;
    setRevoking(true);
    setDeviceNotice(null);
    try {
      await api(`/extension/devices/${revokeTarget.id}`, { method: "DELETE" });
      setDeviceNotice({ tone: "success", message: t("Device revoked.") });
      await reloadDevices();
    } catch (err) {
      setDeviceNotice({ tone: "error", message: errorMessage(err) });
    } finally {
      setRevoking(false);
      setRevokeTarget(null);
    }
  }

  return (
    <Card title="Browser extension" busy={loading && Boolean(data)}>
      <p className="muted" style={{ marginBottom: 14, fontSize: "0.86rem" }}>
        {t(
          "Publish scheduled group posts from your own browser. The extension is optional and only runs while Chrome is open."
        )}
      </p>

      {error ? <ErrorBox message={error} /> : null}

      {loading && !data ? (
        <Spinner label={t("Loading extension settings…")} />
      ) : data ? (
        <form className="form-grid" onSubmit={onSave}>
          <div className="warning-box">
            {t(
              "Meta does not authorize automating actions outside its official APIs while you are logged in. Your Facebook account could be restricted. Grupora never stores your Facebook password or session cookies, but the risk is yours to accept."
            )}
          </div>

          <div>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(event) => {
                  if (event.target.checked) setRiskOpen(true);
                  else setEnabled(false);
                }}
              />
              {t("Enable extension-assisted publishing")}
            </label>
            <span className="field-hint">
              {t(
                "When enabled, scheduled group targets can be claimed by a paired extension in your browser."
              )}
            </span>
          </div>

          {cooldownUntil ? (
            <div className="warning-box">
              {t("The queue is paused until {datetime} after a checkpoint or rate limit.", {
                datetime: formatDateTime(cooldownUntil, undefined, locale),
              })}
            </div>
          ) : null}

          <div className="form-grid-2">
            <Field
              label="Max posts per hour"
              hint="Upper bound for automatic group posts in a rolling hour."
            >
              <Input
                type="number"
                min={1}
                max={100}
                required
                value={maxPerHour}
                onChange={(event) => setMaxPerHour(Number(event.target.value))}
              />
            </Field>
            <Field
              label="Max posts per day"
              hint="Upper bound for automatic group posts in a rolling day."
            >
              <Input
                type="number"
                min={1}
                max={500}
                required
                value={maxPerDay}
                onChange={(event) => setMaxPerDay(Number(event.target.value))}
              />
            </Field>
            <Field
              label="Min delay (seconds)"
              hint="Randomized pause between groups starts at this value."
            >
              <Input
                type="number"
                min={0}
                max={3600}
                required
                value={minDelay}
                onChange={(event) => setMinDelay(Number(event.target.value))}
              />
            </Field>
            <Field
              label="Max delay (seconds)"
              hint="Randomized pause between groups is capped here."
            >
              <Input
                type="number"
                min={0}
                max={3600}
                required
                value={maxDelay}
                onChange={(event) => setMaxDelay(Number(event.target.value))}
              />
            </Field>
          </div>

          {saveError ? <ErrorBox message={saveError} /> : null}
          {saved ? (
            <Notice tone="success" onClose={() => setSaved(false)}>
              {t("Extension settings saved.")}
            </Notice>
          ) : null}

          <div>
            <Button type="submit" loading={saving}>
              {t("Save extension settings")}
            </Button>
          </div>
        </form>
      ) : null}

      <div className="stack" style={{ marginTop: 20 }}>
        <h3>{t("Pair a browser")}</h3>
        <p className="muted" style={{ fontSize: "0.86rem" }}>
          {t(
            "Generate a one-time code and paste it in the extension popup to link this browser."
          )}
        </p>
        <div>
          <Button variant="secondary" loading={pairingBusy} onClick={generatePairingCode}>
            {t("Generate pairing code")}
          </Button>
        </div>
        {pairingError ? <ErrorBox message={pairingError} /> : null}
        {pairing ? (
          <div className="stack" style={{ gap: 6 }}>
            <div className="row gap">
              <code className="mono" style={{ fontSize: "1.25rem", letterSpacing: "0.12em" }}>
                {pairing.code}
              </code>
              <Button variant="ghost" small onClick={copyPairingCode}>
                {copied ? t("Copied ✓") : t("Copy code")}
              </Button>
            </div>
            <span className="muted" style={{ fontSize: "0.86rem" }}>
              {t("This code can be used once and expires {datetime}.", {
                datetime: formatDateTime(pairing.expires_at, undefined, locale),
              })}
            </span>
          </div>
        ) : null}
      </div>

      <div className="stack" style={{ marginTop: 20 }}>
        <h3>{t("Connected devices")}</h3>
        <p className="muted" style={{ fontSize: "0.86rem" }}>
          {t(
            "Browsers paired with the extension. Revoking a device stops it from publishing immediately."
          )}
        </p>
        {deviceNotice ? (
          <Notice tone={deviceNotice.tone} onClose={() => setDeviceNotice(null)}>
            {deviceNotice.message}
          </Notice>
        ) : null}
        {devicesError ? <ErrorBox message={devicesError} /> : null}
        {devicesLoading && !devices ? (
          <Spinner label={t("Loading devices…")} />
        ) : !devices || devices.length === 0 ? (
          <EmptyState
            title={t("No devices paired")}
            hint={t(
              "Generate a pairing code and paste it in the extension to pair your first browser."
            )}
          />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>{t("Device")}</th>
                  <th>{t("Last seen")}</th>
                  <th>{t("Status")}</th>
                  <th style={{ textAlign: "right" }}>{t("Actions")}</th>
                </tr>
              </thead>
              <tbody>
                {devices.map((device) => (
                  <tr key={device.id}>
                    <td>{device.name}</td>
                    <td className="muted">
                      {formatDateTime(device.last_seen_at, undefined, locale)}
                    </td>
                    <td>
                      {device.revoked_at ? (
                        <Badge tone="muted">{t("Revoked")}</Badge>
                      ) : device.online ? (
                        <Badge tone="success">{t("Connected")}</Badge>
                      ) : (
                        <Badge tone="muted">{t("Offline")}</Badge>
                      )}
                    </td>
                    <td>
                      <div className="row gap" style={{ justifyContent: "flex-end" }}>
                        <Button
                          variant="danger"
                          small
                          disabled={Boolean(device.revoked_at)}
                          onClick={() => setRevokeTarget(device)}
                        >
                          {t("Revoke")}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={riskOpen}
        title={t("Enable extension-assisted publishing?")}
        message={t(
          "Only enable this if you accept that Meta may restrict or suspend your Facebook account for automated behavior. The extension runs unattended with your logged-in session."
        )}
        confirmLabel={t("I understand, enable")}
        destructive={false}
        onCancel={() => setRiskOpen(false)}
        onConfirm={() => {
          setEnabled(true);
          setRiskOpen(false);
        }}
      />

      <ConfirmDialog
        open={revokeTarget !== null}
        title={t("Revoke device")}
        message={
          revokeTarget
            ? t(
                'Revoke "{name}"? The extension on that browser stops publishing until it is paired again.',
                { name: revokeTarget.name }
              )
            : ""
        }
        confirmLabel={t("Revoke")}
        busy={revoking}
        onCancel={() => {
          if (!revoking) setRevokeTarget(null);
        }}
        onConfirm={revokeDevice}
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
      <BrowserExtensionCard />
    </div>
  );
}
