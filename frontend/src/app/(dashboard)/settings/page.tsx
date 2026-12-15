"use client";

import { FormEvent, useEffect, useState } from "react";

import { StatusBadge } from "@/components/status-badge";
import {
  Button,
  Card,
  ErrorBox,
  Field,
  Input,
  PageHeader,
  Select,
  Spinner,
} from "@/components/ui";
import { api } from "@/lib/api";
import { errorMessage, formatBytes, formatDateTime } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { Account, ConnectionType, Settings } from "@/lib/types";

function AccountsCard() {
  const { data, error, loading, reload } = useApi(() => api<Account[]>("/accounts"), []);
  const [name, setName] = useState("");
  const [type, setType] = useState<ConnectionType>("SESSION");
  const [token, setToken] = useState("");
  const [externalId, setExternalId] = useState("");
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [checkMessage, setCheckMessage] = useState<string | null>(null);

  async function onCreate(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setFormError(null);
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
      await reload();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function check(account: Account) {
    setBusy(true);
    setCheckMessage(null);
    try {
      const result = await api<{ status: string; message: string }>(
        `/accounts/${account.id}/check`,
        { method: "POST" }
      );
      setCheckMessage(`${result.status}: ${result.message}`);
      await reload();
    } catch (err) {
      setCheckMessage(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function disconnect(account: Account) {
    if (!window.confirm(`Disconnect "${account.account_name}"? The stored token is removed.`))
      return;
    setBusy(true);
    try {
      await api(`/accounts/${account.id}/disconnect`, { method: "POST" });
      await reload();
    } catch (err) {
      setCheckMessage(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove(account: Account) {
    if (!window.confirm(`Delete "${account.account_name}"?`)) return;
    setBusy(true);
    try {
      await api(`/accounts/${account.id}`, { method: "DELETE" });
      await reload();
    } catch (err) {
      setCheckMessage(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Facebook accounts">
      <p className="muted" style={{ marginBottom: 14, fontSize: "0.86rem" }}>
        Tokens are encrypted at rest and never returned by the API. Passwords are never stored.
      </p>
      {error ? <ErrorBox message={error} /> : null}
      {loading && !data ? (
        <Spinner />
      ) : !data || data.length === 0 ? (
        <p className="muted">No accounts configured.</p>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Type</th>
                <th>Status</th>
                <th>External ID</th>
                <th>Checked</th>
                <th style={{ textAlign: "right" }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {data.map((account) => (
                <tr key={account.id}>
                  <td>{account.account_name}</td>
                  <td>{account.connection_type}</td>
                  <td>
                    <StatusBadge status={account.connection_status} />
                  </td>
                  <td className="mono">{account.external_account_id ?? "—"}</td>
                  <td className="muted">{formatDateTime(account.last_checked_at)}</td>
                  <td>
                    <div className="row gap" style={{ justifyContent: "flex-end" }}>
                      <Button variant="secondary" small disabled={busy} onClick={() => check(account)}>
                        Check
                      </Button>
                      <Button variant="ghost" small disabled={busy} onClick={() => disconnect(account)}>
                        Disconnect
                      </Button>
                      <Button variant="danger" small disabled={busy} onClick={() => remove(account)}>
                        Delete
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {checkMessage ? <div className="notice" style={{ marginTop: 12 }}>{checkMessage}</div> : null}

      <form className="form-grid" onSubmit={onCreate} style={{ marginTop: 18 }}>
        <div className="form-grid-2">
          <Field label="Account name">
            <Input required value={name} onChange={(event) => setName(event.target.value)} />
          </Field>
          <Field label="Connection type">
            <Select value={type} onChange={(event) => setType(event.target.value as ConnectionType)}>
              <option value="SESSION">Session (manual assist)</option>
              <option value="PAGE_TOKEN">Page access token (official API)</option>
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
          <Button type="submit" loading={busy}>
            Add account
          </Button>
        </div>
      </form>
    </Card>
  );
}

export default function SettingsPage() {
  const { data, error, loading, reload } = useApi(() => api<Settings>("/settings"), []);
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
    if (!data) return;
    setTimezone(data.timezone);
    setMaxAttempts(data.max_attempts);
    setBackoff(data.retry_backoff_seconds);
    setIntervalSeconds(data.scheduler_interval_seconds);
    setNotifications(data.notifications);
    setAdapterParams(data.adapter_params);
  }, [data]);

  async function onSave(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setSaveError(null);
    setSaved(false);
    try {
      await api("/settings", {
        method: "PATCH",
        json: {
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
                      {key.replaceAll("_", " ")}
                    </label>
                  ))}
                </div>
              </Field>
              <Field label="Adapters">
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
                      {key.replaceAll("_", " ")}
                    </label>
                  ))}
                </div>
              </Field>
            </div>

            <div className="form-grid-2">
              <div>
                <div className="field-label">Storage</div>
                <span className="muted">
                  {data.storage.media_root} · max {formatBytes(data.storage.max_bytes)} per file
                </span>
              </div>
              <div>
                <div className="field-label">Scheduler</div>
                <span className="muted">
                  {data.scheduler.running ? "running" : "stopped"} · every{" "}
                  {data.scheduler.interval_seconds}s · adapters: {data.adapters.join(", ")}
                </span>
              </div>
            </div>

            {saveError ? <ErrorBox message={saveError} /> : null}
            {saved ? <div className="notice">Settings saved.</div> : null}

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
