"use client";

import { useState } from "react";

import { AuthedImage } from "@/components/authed-image";
import { StatusBadge } from "@/components/status-badge";
import {
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Field,
  Input,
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
import { useApi } from "@/lib/hooks";
import type {
  Execution,
  ExecutionListPage,
  ManualPackage,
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

export default function ExecutionsPage() {
  const [statusFilter, setStatusFilter] = useState<"" | TargetStatus>("");
  const [page, setPage] = useState(1);

  const { data, error, loading, reload } = useApi(
    () =>
      api<TargetListPage>(
        `/executions/targets?page=${page}&page_size=20${
          statusFilter ? `&status=${statusFilter}` : ""
        }`
      ),
    [statusFilter, page]
  );

  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<{
    tone: "success" | "error";
    message: string;
  } | null>(null);

  const [packageData, setPackageData] = useState<ManualPackage | null>(null);
  const [packageTarget, setPackageTarget] = useState<TargetDetail | null>(null);
  const [packageError, setPackageError] = useState<string | null>(null);
  const [resolveNote, setResolveNote] = useState("");
  const [copied, setCopied] = useState(false);

  const [detailsTarget, setDetailsTarget] = useState<TargetDetail | null>(null);
  const [attempts, setAttempts] = useState<Execution[] | null>(null);
  const [attemptsError, setAttemptsError] = useState<string | null>(null);

  async function act(target: TargetDetail, action: "retry" | "cancel") {
    setBusyId(target.id);
    setActionNotice(null);
    try {
      await api(`/executions/targets/${target.id}/${action}`, { method: "POST" });
      setActionNotice({
        tone: "success",
        message: action === "retry" ? "Target queued for retry." : "Target cancelled.",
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

  async function resolve(outcome: "PUBLISHED" | "FAILED") {
    if (!packageTarget) return;
    setBusyId(packageTarget.id);
    try {
      await api(`/executions/targets/${packageTarget.id}/resolve`, {
        method: "POST",
        json: { outcome, note: resolveNote || null },
      });
      setPackageTarget(null);
      setPackageData(null);
      setActionNotice({
        tone: "success",
        message: outcome === "PUBLISHED" ? "Target marked published." : "Target marked failed.",
      });
      await reload();
    } catch (err) {
      setPackageError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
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
      setPackageError("Clipboard unavailable; select the text manually.");
    }
  }

  return (
    <div className="stack">
      <PageHeader
        title="Executions"
        subtitle="Per-destination state. Unknown outcomes are never retried automatically."
      />

      <div className="toolbar">
        <Select
          value={statusFilter}
          onChange={(event) => {
            setStatusFilter(event.target.value as "" | TargetStatus);
            setPage(1);
          }}
        >
          <option value="">All statuses</option>
          {STATUSES.map((status) => (
            <option key={status} value={status}>
              {humanize(status)}
            </option>
          ))}
        </Select>
      </div>

      {error ? <ErrorBox message={error} /> : null}
      {actionNotice ? (
        <Notice tone={actionNotice.tone} onClose={() => setActionNotice(null)}>
          {actionNotice.message}
        </Notice>
      ) : null}

      <Card busy={loading && Boolean(data)}>
        {loading && !data ? (
          <Spinner label="Loading executions…" />
        ) : !data || data.items.length === 0 ? (
          statusFilter ? (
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
                    <th>Group</th>
                    <th>Campaign</th>
                    <th>Scheduled</th>
                    <th>Status</th>
                    <th>Attempts</th>
                    <th>Last error</th>
                    <th style={{ textAlign: "right" }}>Actions</th>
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
                      <td>{formatDateTime(target.scheduled_at)}</td>
                      <td>
                        <StatusBadge status={target.status} />
                      </td>
                      <td>{target.attempt_count}</td>
                      <td className="cell-error" title={target.last_error ?? undefined}>
                        {target.last_error ?? "—"}
                      </td>
                      <td>
                        <div
                          className="row gap wrap"
                          style={{ justifyContent: "flex-end" }}
                        >
                          {target.status === "FAILED" && (
                            <Button
                              variant="secondary"
                              small
                              loading={busyId === target.id}
                              onClick={() => act(target, "retry")}
                            >
                              Retry
                            </Button>
                          )}
                          {(target.status === "SCHEDULED" ||
                            target.status === "PENDING") && (
                            <Button
                              variant="secondary"
                              small
                              loading={busyId === target.id}
                              onClick={() => act(target, "cancel")}
                            >
                              Cancel
                            </Button>
                          )}
                          <Button variant="ghost" small onClick={() => openPackage(target)}>
                            Package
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
        onClose={() => setPackageTarget(null)}
        wide
        footer={
          <>
            <Button variant="secondary" onClick={() => setPackageTarget(null)}>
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
                  onClick={() => resolve("FAILED")}
                >
                  Mark failed
                </Button>
                <Button
                  loading={busyId === packageTarget.id}
                  disabled={!packageData}
                  onClick={() => resolve("PUBLISHED")}
                >
                  Mark published
                </Button>
              </>
            ) : null}
          </>
        }
      >
        {packageError ? <ErrorBox message={packageError} /> : null}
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
                Open group ↗
              </a>
            </div>

            {packageTarget ? <StatusBadge status={packageTarget.status} /> : null}

            <Field label="Approved text (exact)">
              <div className="pre-block">{packageData.text || "(no text)"}</div>
            </Field>
            <div className="row gap">
              <Button variant="secondary" small onClick={() => copyText(packageData.text)}>
                {copied ? "Copied ✓" : "Copy text"}
              </Button>
              <span className="muted" style={{ fontSize: "0.8rem" }}>
                Title: {packageData.title || "—"}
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
                    {instruction}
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
                  placeholder="e.g. checked the group, nothing was published"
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
                <div className="field-label">Scheduled</div>
                {formatDateTime(detailsTarget.scheduled_at)}
              </div>
              <div>
                <div className="field-label">Completed</div>
                {formatDateTime(detailsTarget.completed_at)}
              </div>
              <div>
                <div className="field-label">Idempotency key</div>
                <span className="mono">{detailsTarget.idempotency_key}</span>
              </div>
              <div>
                <div className="field-label">Attempts</div>
                {detailsTarget.attempt_count}
              </div>
            </div>
            {detailsTarget.last_error ? (
              <ErrorBox message={detailsTarget.last_error} />
            ) : null}

            <div>
              <div className="field-label" style={{ marginBottom: 8 }}>
                Attempt history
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
                        <th>Adapter</th>
                        <th>Status</th>
                        <th>Started</th>
                        <th>Finished</th>
                        <th>External ref</th>
                        <th>Error</th>
                      </tr>
                    </thead>
                    <tbody>
                      {attempts.map((attempt) => (
                        <tr key={attempt.id}>
                          <td>{attempt.attempt_number}</td>
                          <td>{attempt.adapter}</td>
                          <td>
                            <StatusBadge status={attempt.status} />
                          </td>
                          <td>{formatDateTime(attempt.started_at)}</td>
                          <td>{formatDateTime(attempt.finished_at)}</td>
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
    </div>
  );
}
