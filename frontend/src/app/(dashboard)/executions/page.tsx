"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { AuthedImage } from "@/components/authed-image";
import { StatusBadge } from "@/components/status-badge";
import {
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Field,
  Modal,
  Notice,
  PageHeader,
  Pagination,
  Select,
  Spinner,
  Textarea,
} from "@/components/ui";
import { api } from "@/lib/api";
import { errorMessage, formatDateTime, humanize } from "@/lib/format";
import { useI18n } from "@/features/i18n/i18n-context";
import { localizedSystemText } from "@/lib/i18n";
import { useApi } from "@/lib/hooks";
import type {
  Execution,
  ExecutionListPage,
  ManualPackage,
  Settings,
  TargetDetail,
  TargetStatus,
} from "@/lib/types";

interface TargetListPage {
  items: TargetDetail[];
  total: number;
  page: number;
  page_size: number;
  pages: number;
}

const STATUSES: TargetStatus[] = [
  "SCHEDULED",
  "PROCESSING",
  "PUBLISHED",
  "FAILED",
  "REQUIRES_ACTION",
  "UNKNOWN",
  "CANCELLED",
  "PENDING",
];

/**
 * "Attention" is a pseudo-filter: the server only accepts one status at a
 * time, so the page merges UNKNOWN and REQUIRES_ACTION itself.
 */
type StatusFilter = "" | "ATTENTION" | TargetStatus;

interface ResolutionRequest {
  target: TargetDetail;
  outcome: "PUBLISHED" | "FAILED";
  note: string;
  fromPackage: boolean;
}

const PAGE_SIZE = 20;
const POLL_INTERVAL_MS = 10_000;
const ATTENTION_STATUSES: TargetStatus[] = ["UNKNOWN", "REQUIRES_ACTION"];
// Mirrors the backend lifecycle rules (campaigns/domain.py).
const RETRYABLE_STATUSES = new Set<TargetStatus>(["FAILED"]);
const CANCELLABLE_STATUSES = new Set<TargetStatus>(["PENDING", "SCHEDULED"]);
const RESOLVABLE_STATUSES = new Set<TargetStatus>(["UNKNOWN", "REQUIRES_ACTION"]);
const NON_TERMINAL_STATUSES = new Set<TargetStatus>(["PENDING", "SCHEDULED", "PROCESSING"]);

async function fetchAllTargetsForStatus(status: TargetStatus): Promise<TargetDetail[]> {
  const items: TargetDetail[] = [];
  let currentPage = 1;
  let pages = 1;
  do {
    const response = await api<TargetListPage>(
      `/executions/targets?page=${currentPage}&page_size=100&status=${status}`
    );
    items.push(...response.items);
    pages = response.pages;
    currentPage += 1;
  } while (currentPage <= pages);
  return items;
}

async function loadAttentionPage(page: number): Promise<TargetListPage> {
  const groups = await Promise.all(ATTENTION_STATUSES.map(fetchAllTargetsForStatus));
  // A target can move between the two statuses between requests; keep one row per id.
  const items = Array.from(
    new Map(groups.flat().map((target) => [target.id, target])).values()
  ).sort((a, b) =>
    a.scheduled_at === b.scheduled_at ? 0 : a.scheduled_at < b.scheduled_at ? 1 : -1
  );
  const total = items.length;
  const pages = total ? Math.ceil(total / PAGE_SIZE) : 0;
  const current = Math.min(page, Math.max(pages, 1));
  return {
    items: items.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE),
    total,
    page: current,
    page_size: PAGE_SIZE,
    pages,
  };
}

export default function ExecutionsPage() {
  const { locale, t } = useI18n();
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ATTENTION");
  const [page, setPage] = useState(1);

  const loadTargets = useCallback(async (): Promise<TargetListPage> => {
    if (statusFilter === "ATTENTION") return loadAttentionPage(page);
    const status = statusFilter ? `&status=${statusFilter}` : "";
    return api<TargetListPage>(
      `/executions/targets?page=${page}&page_size=${PAGE_SIZE}${status}`
    );
  }, [statusFilter, page]);

  const { data, error, loading, reload, setData } = useApi(loadTargets, [loadTargets]);
  const settings = useApi(() => api<Settings>("/settings"), []);
  const executionTimezone = settings.data?.timezone ?? "UTC";
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  useEffect(() => {
    if (data) setLastUpdated(new Date());
  }, [data]);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<{
    tone: "success" | "error";
    message: string;
  } | null>(null);

  const [packageData, setPackageData] = useState<ManualPackage | null>(null);
  const [packageTarget, setPackageTarget] = useState<TargetDetail | null>(null);
  const [packageError, setPackageError] = useState<string | null>(null);
  const [resolveNote, setResolveNote] = useState("");
  const [resolution, setResolution] = useState<ResolutionRequest | null>(null);
  const [resolutionError, setResolutionError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const [detailsTarget, setDetailsTarget] = useState<TargetDetail | null>(null);
  const [attempts, setAttempts] = useState<Execution[] | null>(null);
  const [attemptsError, setAttemptsError] = useState<string | null>(null);

  // Live refresh: poll ~10s while the tab is visible and the view still has
  // non-terminal targets, and refresh on focus. Ref-based guards keep the
  // interval stable and stop a poll from racing a user action.
  const dataRef = useRef<TargetListPage | null>(null);
  dataRef.current = data;
  const loaderRef = useRef(loadTargets);
  loaderRef.current = loadTargets;
  const busyRef = useRef(false);
  busyRef.current = busyId !== null;
  const actionEpoch = useRef(0);

  const refreshSilently = useCallback(async () => {
    const epoch = actionEpoch.current;
    const loader = loaderRef.current;
    try {
      const next = await loader();
      if (epoch === actionEpoch.current && loader === loaderRef.current && !busyRef.current) {
        setData(next);
      }
    } catch {
      // A background refresh keeps the last good view; explicit refreshes surface errors.
    }
  }, [setData]);

  useEffect(() => {
    const poll = () => {
      if (document.visibilityState !== "visible" || busyRef.current) return;
      const items = dataRef.current?.items ?? [];
      if (!items.some((target) => NON_TERMINAL_STATUSES.has(target.status))) return;
      void refreshSilently();
    };
    const refreshNow = () => {
      if (busyRef.current) return;
      void refreshSilently();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") refreshNow();
    };
    const timer = window.setInterval(poll, POLL_INTERVAL_MS);
    window.addEventListener("focus", refreshNow);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshNow);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [refreshSilently]);

  function manualRefresh() {
    actionEpoch.current += 1;
    void reload();
  }

  async function act(target: TargetDetail, action: "retry" | "cancel") {
    actionEpoch.current += 1;
    setBusyId(target.id);
    setActionNotice(null);
    try {
      await api(`/executions/targets/${target.id}/${action}`, { method: "POST" });
      setActionNotice({
        tone: "success",
        message: t(action === "retry" ? "Target queued for retry." : "Target cancelled."),
      });
      await reload();
    } catch (err) {
      setActionNotice({ tone: "error", message: errorMessage(err) });
    } finally {
      setBusyId(null);
    }
  }

  async function openPackage(target: TargetDetail) {
    setPackageTarget(target);
    setPackageData(null);
    setPackageError(null);
    setResolveNote("");
    setCopied(false);
    try {
      setPackageData(await api<ManualPackage>(`/executions/targets/${target.id}/package`));
    } catch (err) {
      setPackageError(errorMessage(err));
    }
  }

  function requestResolution(
    target: TargetDetail,
    outcome: "PUBLISHED" | "FAILED",
    note = "",
    fromPackage = false
  ) {
    setResolutionError(null);
    setResolution({ target, outcome, note, fromPackage });
  }

  async function commitResolution() {
    if (!resolution) return;
    const { target, outcome, note, fromPackage } = resolution;
    actionEpoch.current += 1;
    setBusyId(target.id);
    setResolutionError(null);
    try {
      await api(`/executions/targets/${target.id}/resolve`, {
        method: "POST",
        json: { outcome, note: note || null },
      });
      if (fromPackage) {
        setPackageTarget(null);
        setPackageData(null);
      }
      setResolution(null);
      setActionNotice({
        tone: "success",
        message: t(outcome === "PUBLISHED" ? "Target marked published." : "Target marked failed."),
      });
      await reload();
    } catch (err) {
      setResolutionError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  function closePackage() {
    setPackageTarget(null);
    setPackageData(null);
    setResolution((current) => (current?.fromPackage ? null : current));
  }

  async function openDetails(target: TargetDetail) {
    setDetailsTarget(target);
    setAttempts(null);
    setAttemptsError(null);
    try {
      const response = await api<ExecutionListPage>(
        `/executions/attempts?target_id=${target.id}&page_size=50`
      );
      setAttempts(response.items);
    } catch (err) {
      setAttemptsError(errorMessage(err));
    }
  }

  async function copyText(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setPackageError(t("Clipboard unavailable; select the text manually."));
    }
  }

  return (
    <div className="stack">
      <PageHeader
        title="Executions"
        subtitle={t("Per-destination state. Timestamps use {timezone}. Unknown outcomes are never retried automatically.", { timezone: executionTimezone })}
        actions={
          <>
            <Link className="btn btn-secondary" href="/history">
              {t("History")}
            </Link>
            <Button variant="secondary" loading={loading} onClick={manualRefresh}>
              {t("Refresh")}
            </Button>
          </>
        }
      />

      <div className="toolbar">
        <label className="field" style={{ minWidth: 220 }}>
          <span className="field-label">{t("Filter executions by status")}</span>
          <Select
            aria-label={t("Filter executions by status")}
            value={statusFilter}
            onChange={(event) => {
              setStatusFilter(event.target.value as StatusFilter);
              setPage(1);
            }}
          >
            <option value="ATTENTION">{t("Attention")}</option>
            <option value="">{t("All statuses")}</option>
            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {localizedSystemText(locale, humanize(status))}
              </option>
            ))}
          </Select>
        </label>
        {statusFilter === "ATTENTION" ? (
          <span className="muted" style={{ fontSize: "0.82rem" }}>
            {t("Needs attention")} · {t("unknown or requires action")}
          </span>
        ) : null}
        <span className="muted" style={{ fontSize: "0.82rem" }}>
          {lastUpdated
            ? t("Last updated {time} · live refresh every 10 seconds while visible", {
                time: formatDateTime(lastUpdated.toISOString(), executionTimezone, locale),
              })
            : t("Live refresh every 10 seconds while visible")}
        </span>
      </div>

      {error ? <ErrorBox message={error} /> : null}
      {settings.error ? (
        <ErrorBox message={t("Could not load the saved timezone: {error}", { error: settings.error })} />
      ) : null}
      {actionNotice ? (
        <Notice tone={actionNotice.tone} onClose={() => setActionNotice(null)}>
          {actionNotice.message}
        </Notice>
      ) : null}

      <Card busy={loading && Boolean(data)}>
        {loading && !data ? (
          <Spinner label="Loading executions…" />
        ) : !data || data.items.length === 0 ? (
          statusFilter === "ATTENTION" ? (
            <EmptyState
              title="Nothing needs attention"
              hint="Unknown or requires-action targets appear here."
              action={
                <Button variant="secondary" onClick={() => setStatusFilter("")}>
                  {t("All statuses")}
                </Button>
              }
            />
          ) : statusFilter ? (
            <EmptyState
              title="No targets with this status"
              hint="Try a different filter."
              action={
                <Button variant="secondary" onClick={() => setStatusFilter("")}>
                  Clear filter
                </Button>
              }
            />
          ) : (
            <EmptyState title="No targets" hint="Targets appear when you schedule campaigns." />
          )
        ) : (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>{t("Group")}</th>
                    <th>{t("Campaign")}</th>
                    <th>{t("Scheduled")}</th>
                    <th>{t("Status")}</th>
                    <th>{t("Attempts")}</th>
                    <th>{t("Last error")}</th>
                    <th style={{ textAlign: "right" }}>{t("Actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((target) => (
                    <tr key={target.id}>
                      <td>
                        {target.group_snapshot.url ? (
                          <a
                            href={target.group_snapshot.url}
                            target="_blank"
                            rel="noreferrer"
                          >
                            {target.group_snapshot.name ?? target.group_id}
                          </a>
                        ) : (
                          (target.group_snapshot.name ?? target.group_id)
                        )}
                      </td>
                      <td>{target.campaign_name}</td>
                      <td>{formatDateTime(target.scheduled_at, executionTimezone, locale)}</td>
                      <td>
                        <StatusBadge status={target.status} />
                      </td>
                      <td>{new Intl.NumberFormat(locale).format(target.attempt_count)}</td>
                      <td className="cell-error" title={target.last_error ?? undefined}>
                        {target.last_error ? localizedSystemText(locale, target.last_error) : "—"}
                      </td>
                      <td>
                        <div
                          className="row gap wrap"
                          style={{ justifyContent: "flex-end" }}
                        >
                          {RETRYABLE_STATUSES.has(target.status) && (
                            <Button
                              variant="secondary"
                              small
                              loading={busyId === target.id}
                              disabled={busyId !== null}
                              onClick={() => act(target, "retry")}
                            >
                              {t("Retry")}
                            </Button>
                          )}
                          {CANCELLABLE_STATUSES.has(target.status) && (
                            <Button
                              variant="secondary"
                              small
                              loading={busyId === target.id}
                              disabled={busyId !== null}
                              onClick={() => act(target, "cancel")}
                            >
                              {t("Cancel")}
                            </Button>
                          )}
                          {RESOLVABLE_STATUSES.has(target.status) && (
                            <>
                              <Button
                                variant="secondary"
                                small
                                disabled={busyId !== null}
                                onClick={() => requestResolution(target, "PUBLISHED")}
                              >
                                {t("Mark published")}
                              </Button>
                              <Button
                                variant="danger"
                                small
                                disabled={busyId !== null}
                                onClick={() => requestResolution(target, "FAILED")}
                              >
                                {t("Mark failed")}
                              </Button>
                            </>
                          )}
                          <Button variant="ghost" small onClick={() => openPackage(target)}>
                            {t("Package")}
                          </Button>
                          <Button variant="ghost" small onClick={() => openDetails(target)}>
                            Details
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              page={data.page}
              pages={data.pages}
              total={data.total}
              label={data.total === 1 ? "target" : "targets"}
              onPage={setPage}
            />
          </>
        )}
      </Card>

      {/* Manual package */}
      <Modal
        open={packageTarget !== null}
        title="Publication package"
        onClose={closePackage}
        wide
        footer={
          <>
            <Button variant="secondary" onClick={closePackage}>
              Close
            </Button>
            {packageTarget &&
            (packageTarget.status === "UNKNOWN" ||
              packageTarget.status === "REQUIRES_ACTION") ? (
              <>
                <Button
                  variant="danger"
                  loading={busyId === packageTarget.id}
                  disabled={!packageData}
                  onClick={() => requestResolution(packageTarget, "FAILED", resolveNote, true)}
                >
                  {t("Mark failed")}
                </Button>
                <Button
                  loading={busyId === packageTarget.id}
                  disabled={!packageData}
                  onClick={() => requestResolution(packageTarget, "PUBLISHED", resolveNote, true)}
                >
                  {t("Mark published")}
                </Button>
              </>
            ) : null}
          </>
        }
      >
        {packageError ? <ErrorBox message={packageError} /> : null}
        {packageTarget?.status === "UNKNOWN" ? (
            <Notice tone="error">
            {t("Publication outcome is unknown. This post may already be live. Check the destination before publishing again; only mark it failed after confirming the post is absent.")}
          </Notice>
        ) : packageTarget?.status === "REQUIRES_ACTION" ? (
          <Notice tone="info">
            {t("Publish this approved package at the destination, then record whether it was published or failed.")}
          </Notice>
        ) : null}
        {!packageData ? (
          packageError ? (
            <Button
              variant="secondary"
              small
              onClick={() => packageTarget && openPackage(packageTarget)}
            >
              Retry
            </Button>
          ) : (
            <Spinner label="Preparing package…" />
          )
        ) : (
          <div className="stack">
            <div className="row spread wrap gap">
              <div>
                <strong>{packageData.group_name}</strong>
                <div className="muted">{packageData.campaign_name}</div>
              </div>
              <a
                className="btn btn-secondary btn-small"
                href={packageData.group_url}
                target="_blank"
                rel="noreferrer"
              >
                {t("Open group ↗")}
              </a>
            </div>

            {packageTarget ? <StatusBadge status={packageTarget.status} /> : null}

            <Field label="Approved text (exact)">
              <div className="pre-block">{packageData.text || t("(no text)")}</div>
            </Field>
            <div className="row gap">
              <Button variant="secondary" small onClick={() => copyText(packageData.text)}>
                {copied ? "Copied ✓" : "Copy text"}
              </Button>
                <span className="muted" style={{ fontSize: "0.8rem" }}>
                {t("Title: {title}", { title: packageData.title || "—" })}
              </span>
            </div>

            {packageData.media.length > 0 ? (
              <Field label="Media">
                <div className="media-grid">
                  {packageData.media.map((item) => (
                    <div key={item.index} className="stack" style={{ gap: 4 }}>
                      <AuthedImage
                        path={`/executions/targets/${packageData.target_id}/media/${item.index}`}
                        alt={item.file_name}
                      />
                      <span className="muted" style={{ fontSize: "0.72rem" }}>
                        {item.file_name}
                      </span>
                    </div>
                  ))}
                </div>
              </Field>
            ) : null}

            <Field label="Instructions">
              <ul className="list-plain">
                {packageData.instructions.map((instruction) => (
                  <li key={instruction} className="list-row">
                {localizedSystemText(locale, instruction)}
                  </li>
                ))}
              </ul>
            </Field>

            {packageTarget &&
            (packageTarget.status === "UNKNOWN" ||
              packageTarget.status === "REQUIRES_ACTION") ? (
              <Field label="Resolution note" hint="Recorded in the history with your decision.">
                  <Textarea
                  style={{ minHeight: 60 }}
                  value={resolveNote}
                  onChange={(event) => setResolveNote(event.target.value)}
                  placeholder={t("e.g. checked the group, nothing was published")}
                />
              </Field>
            ) : null}
          </div>
        )}
      </Modal>

      {/* Details + attempts */}
      <Modal
        open={detailsTarget !== null}
        title="Target details"
        onClose={() => setDetailsTarget(null)}
        wide
      >
        {detailsTarget ? (
          <div className="stack">
            <div className="row spread wrap gap">
              <div>
                <strong>{detailsTarget.group_snapshot.name ?? detailsTarget.group_id}</strong>
                <div className="muted">{detailsTarget.campaign_name}</div>
              </div>
              <StatusBadge status={detailsTarget.status} />
            </div>
            <div className="form-grid-2">
              <div>
              <div className="field-label">{t("Scheduled")}</div>
                {formatDateTime(detailsTarget.scheduled_at, executionTimezone, locale)}
              </div>
              <div>
                <div className="field-label">{t("Completed")}</div>
                {formatDateTime(detailsTarget.completed_at, executionTimezone, locale)}
              </div>
              <div>
                <div className="field-label">{t("Idempotency key")}</div>
                <span className="mono">{detailsTarget.idempotency_key}</span>
              </div>
              <div>
                <div className="field-label">{t("Attempts")}</div>
                {new Intl.NumberFormat(locale).format(detailsTarget.attempt_count)}
              </div>
            </div>
            {detailsTarget.last_error ? (
              <ErrorBox message={detailsTarget.last_error} />
            ) : null}

            <div>
              <div className="field-label" style={{ marginBottom: 8 }}>
                {t("Attempt history")}
              </div>
              {attemptsError ? <ErrorBox message={attemptsError} /> : null}
              {attempts === null ? (
                attemptsError ? (
                  <Button
                    variant="secondary"
                    small
                    onClick={() => detailsTarget && openDetails(detailsTarget)}
                  >
                    Retry
                  </Button>
                ) : (
                  <Spinner />
                )
              ) : attempts.length === 0 ? (
                <EmptyState title="No attempts recorded" />
              ) : (
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>{t("Adapter")}</th>
                        <th>{t("Status")}</th>
                        <th>{t("Started")}</th>
                        <th>{t("Finished")}</th>
                        <th>{t("External ref")}</th>
                        <th>{t("Error")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {attempts.map((attempt) => (
                        <tr key={attempt.id}>
                          <td>{new Intl.NumberFormat(locale).format(attempt.attempt_number)}</td>
                          <td>{localizedSystemText(locale, attempt.adapter)}</td>
                          <td>
                            <StatusBadge status={attempt.status} />
                          </td>
                          <td>{formatDateTime(attempt.started_at, executionTimezone, locale)}</td>
                          <td>{formatDateTime(attempt.finished_at, executionTimezone, locale)}</td>
                          <td className="mono">{attempt.external_reference ?? "—"}</td>
                          <td className="cell-error">{attempt.error_message ?? "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={resolution !== null}
        title={t(
          resolution?.outcome === "PUBLISHED"
            ? "Confirm published outcome"
            : "Confirm failed outcome"
        )}
        onClose={() => setResolution(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setResolution(null)}>
              {t("Go back")}
            </Button>
            <Button
              variant={resolution?.outcome === "FAILED" ? "danger" : "primary"}
              loading={busyId !== null && busyId === resolution?.target.id}
              onClick={commitResolution}
            >
              {t(resolution?.outcome === "PUBLISHED" ? "Confirm published" : "Confirm failed")}
            </Button>
          </>
        }
      >
        {resolutionError ? <ErrorBox message={resolutionError} /> : null}
        {resolution?.target.status === "UNKNOWN" ? (
          resolution.outcome === "PUBLISHED" ? (
            <p>{t("Confirm that you found this post on the destination and are recording it as published.")}</p>
          ) : (
            <p>{t("Confirm that you checked the destination and the post is absent. Marking it failed makes retry possible.")}</p>
          )
        ) : (
          <p>{t("Confirm this is the outcome you want to record for the destination.")}</p>
        )}
      </Modal>
    </div>
  );
}
