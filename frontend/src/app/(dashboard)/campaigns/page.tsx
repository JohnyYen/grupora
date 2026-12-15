"use client";

import { FormEvent, useState } from "react";

import { StatusBadge } from "@/components/status-badge";
import {
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Field,
  Input,
  Modal,
  PageHeader,
  Select,
  Spinner,
} from "@/components/ui";
import { api } from "@/lib/api";
import { errorMessage, formatDateTime, toDateTimeLocal } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type {
  CampaignDetail,
  CampaignPage,
  CampaignStatus,
  GroupPage,
  PostPage,
  Settings,
} from "@/lib/types";

function ProgressBar({ campaign }: { campaign: CampaignDetail }) {
  const { progress } = campaign;
  const total = Math.max(progress.total, 1);
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="progress-bar">
        <div
          className="progress-segment progress-published"
          style={{ width: `${(progress.published / total) * 100}%` }}
        />
        <div
          className="progress-segment progress-failed"
          style={{ width: `${(progress.failed / total) * 100}%` }}
        />
        <div
          className="progress-segment progress-unknown"
          style={{
            width: `${((progress.unknown + progress.requires_action) / total) * 100}%`,
          }}
        />
        <div
          className="progress-segment progress-pending"
          style={{ width: `${((progress.pending + progress.processing) / total) * 100}%` }}
        />
      </div>
      <span className="muted" style={{ fontSize: "0.8rem" }}>
        {progress.published} published · {progress.failed} failed ·{" "}
        {progress.unknown + progress.requires_action} need attention ·{" "}
        {progress.pending + progress.processing} pending
      </span>
    </div>
  );
}

export default function CampaignsPage() {
  const [statusFilter, setStatusFilter] = useState<"" | CampaignStatus>("");
  const [page, setPage] = useState(1);

  const { data, error, loading, reload } = useApi(
    () =>
      api<CampaignPage>(
        `/campaigns?page=${page}&page_size=20${statusFilter ? `&status=${statusFilter}` : ""}`
      ),
    [statusFilter, page]
  );

  const [builderOpen, setBuilderOpen] = useState(false);
  const [name, setName] = useState("");
  const [postId, setPostId] = useState("");
  const [selectedGroups, setSelectedGroups] = useState<Record<string, boolean>>({});
  const [scheduledAt, setScheduledAt] = useState(() =>
    toDateTimeLocal(new Date(Date.now() + 60 * 60 * 1000))
  );
  const [timezone, setTimezone] = useState(
    () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
  );
  const [saving, setSaving] = useState(false);
  const [builderError, setBuilderError] = useState<string | null>(null);

  const posts = useApi(
    () => (builderOpen ? api<PostPage>("/posts?page_size=100") : Promise.resolve(null)),
    [builderOpen]
  );
  const groups = useApi(
    () =>
      builderOpen
        ? api<GroupPage>("/groups?page_size=100&status=ACTIVE")
        : Promise.resolve(null),
    [builderOpen]
  );
  const settings = useApi(
    () => (builderOpen ? api<Settings>("/settings") : Promise.resolve(null)),
    [builderOpen]
  );

  const [detail, setDetail] = useState<CampaignDetail | null>(null);
  const [detailBusy, setDetailBusy] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [rescheduleAt, setRescheduleAt] = useState("");

  function openBuilder() {
    const tz = settings.data?.timezone;
    if (tz) setTimezone(tz);
    setBuilderOpen(true);
  }

  async function onCreate(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setBuilderError(null);
    try {
      await api<CampaignDetail>("/campaigns", {
        method: "POST",
        json: {
          name,
          post_id: postId,
          group_ids: Object.entries(selectedGroups)
            .filter(([, checked]) => checked)
            .map(([id]) => id),
          scheduled_at: scheduledAt,
          timezone,
        },
      });
      setBuilderOpen(false);
      setName("");
      setPostId("");
      setSelectedGroups({});
      await reload();
    } catch (err) {
      setBuilderError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function openDetail(campaignId: string) {
    setDetailError(null);
    setDetailBusy(true);
    try {
      const fresh = await api<CampaignDetail>(`/campaigns/${campaignId}`);
      setDetail(fresh);
      setRescheduleAt(toDateTimeLocal(new Date(fresh.scheduled_at)));
    } catch (err) {
      alert(errorMessage(err));
    } finally {
      setDetailBusy(false);
    }
  }

  async function cancelCampaign() {
    if (!detail) return;
    if (!window.confirm("Cancel all pending targets of this campaign?")) return;
    setDetailBusy(true);
    try {
      const updated = await api<CampaignDetail>(`/campaigns/${detail.id}/cancel`, {
        method: "POST",
      });
      setDetail(updated);
      await reload();
    } catch (err) {
      setDetailError(errorMessage(err));
    } finally {
      setDetailBusy(false);
    }
  }

  async function reschedule() {
    if (!detail) return;
    setDetailBusy(true);
    try {
      const updated = await api<CampaignDetail>(`/campaigns/${detail.id}/reschedule`, {
        method: "POST",
        json: { scheduled_at: rescheduleAt, timezone: detail.timezone },
      });
      setDetail(updated);
      await reload();
    } catch (err) {
      setDetailError(errorMessage(err));
    } finally {
      setDetailBusy(false);
    }
  }

  const selectedCount = Object.values(selectedGroups).filter(Boolean).length;

  return (
    <div className="stack">
      <PageHeader
        title="Campaigns"
        subtitle="One post, many destinations. Each destination runs and fails independently."
        actions={<Button onClick={openBuilder}>New campaign</Button>}
      />

      <div className="toolbar">
        <Select
          value={statusFilter}
          onChange={(event) => {
            setStatusFilter(event.target.value as "" | CampaignStatus);
            setPage(1);
          }}
        >
          <option value="">All statuses</option>
          {["SCHEDULED", "RUNNING", "COMPLETED", "PARTIAL", "FAILED", "CANCELLED"].map(
            (status) => (
              <option key={status} value={status}>
                {status}
              </option>
            )
          )}
        </Select>
      </div>

      {error ? <ErrorBox message={error} /> : null}

      <Card>
        {loading && !data ? (
          <Spinner />
        ) : !data || data.items.length === 0 ? (
          <EmptyState
            title="No campaigns yet"
            hint="Pick a post, choose destination groups and schedule it."
            action={<Button onClick={openBuilder}>Create a campaign</Button>}
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Scheduled</th>
                    <th>Status</th>
                    <th>Progress</th>
                    <th style={{ textAlign: "right" }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((campaign) => (
                    <tr key={campaign.id}>
                      <td>
                        <strong>{campaign.name}</strong>
                        <div className="muted" style={{ fontSize: "0.78rem" }}>
                          {campaign.targets.length} destination
                          {campaign.targets.length === 1 ? "" : "s"} · {campaign.timezone}
                        </div>
                      </td>
                      <td>{formatDateTime(campaign.scheduled_at)}</td>
                      <td>
                        <StatusBadge status={campaign.status} />
                      </td>
                      <td style={{ minWidth: 220 }}>
                        <ProgressBar campaign={campaign} />
                      </td>
                      <td>
                        <div className="row gap" style={{ justifyContent: "flex-end" }}>
                          <Button
                            variant="secondary"
                            small
                            onClick={() => openDetail(campaign.id)}
                          >
                            Details
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="pagination">
              <span className="muted">{data.total} campaigns</span>
              <div className="row gap">
                <Button
                  variant="secondary"
                  small
                  disabled={page <= 1}
                  onClick={() => setPage((value) => value - 1)}
                >
                  Previous
                </Button>
                <span className="muted">
                  {data.page} / {Math.max(data.pages, 1)}
                </span>
                <Button
                  variant="secondary"
                  small
                  disabled={page >= data.pages}
                  onClick={() => setPage((value) => value + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          </>
        )}
      </Card>

      {/* Builder */}
      <Modal
        open={builderOpen}
        title="New campaign"
        onClose={() => setBuilderOpen(false)}
        wide
        footer={
          <>
            <Button variant="secondary" onClick={() => setBuilderOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="campaign-form"
              loading={saving}
              disabled={selectedCount === 0 || !postId}
            >
              Schedule {selectedCount > 0 ? `(${selectedCount} destinations)` : ""}
            </Button>
          </>
        }
      >
        <form id="campaign-form" className="form-grid" onSubmit={onCreate}>
          <Field label="Campaign name">
            <Input required value={name} onChange={(event) => setName(event.target.value)} />
          </Field>

          <Field label="Post" hint="The approved content is snapshotted when you schedule.">
            <Select
              required
              value={postId}
              onChange={(event) => setPostId(event.target.value)}
            >
              <option value="">Select a post…</option>
              {(posts.data?.items ?? []).map((post) => (
                <option key={post.id} value={post.id}>
                  {post.title} · {post.content_type.replaceAll("_", " ").toLowerCase()}
                </option>
              ))}
            </Select>
          </Field>

          <div className="form-grid-2">
            <Field label="Date and time">
              <Input
                type="datetime-local"
                required
                value={scheduledAt}
                onChange={(event) => setScheduledAt(event.target.value)}
              />
            </Field>
            <Field label="Timezone" hint="The time above is interpreted in this timezone.">
              <Input
                required
                value={timezone}
                onChange={(event) => setTimezone(event.target.value)}
              />
            </Field>
          </div>

          <Field label={`Destination groups (${selectedCount} selected)`}>
            {groups.loading && !groups.data ? (
              <Spinner label="Loading groups…" />
            ) : (groups.data?.items.length ?? 0) === 0 ? (
              <EmptyState title="No active groups" hint="Register or activate groups first." />
            ) : (
              <div className="checkbox-list">
                {groups.data?.items.map((group) => (
                  <label key={group.id} className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={Boolean(selectedGroups[group.id])}
                      onChange={(event) =>
                        setSelectedGroups({
                          ...selectedGroups,
                          [group.id]: event.target.checked,
                        })
                      }
                    />
                    <span>
                      {group.name}{" "}
                      <span className="muted" style={{ fontSize: "0.78rem" }}>
                        · {group.target_kind.toLowerCase()}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            )}
          </Field>

          {builderError ? <ErrorBox message={builderError} /> : null}
        </form>
      </Modal>

      {/* Detail */}
      <Modal
        open={detail !== null}
        title={detail ? `Campaign · ${detail.name}` : "Campaign"}
        onClose={() => setDetail(null)}
        wide
        footer={
          <>
            <Button variant="secondary" onClick={() => setDetail(null)}>
              Close
            </Button>
            <Button variant="danger" loading={detailBusy} onClick={cancelCampaign}>
              Cancel pending targets
            </Button>
          </>
        }
      >
        {detail ? (
          <div className="stack">
            <div className="row spread wrap gap">
              <StatusBadge status={detail.status} />
              <span className="muted">
                Scheduled {formatDateTime(detail.scheduled_at)} · {detail.timezone}
              </span>
            </div>

            <ProgressBar campaign={detail} />

            <div className="row gap wrap">
              <Input
                type="datetime-local"
                value={rescheduleAt}
                onChange={(event) => setRescheduleAt(event.target.value)}
                style={{ maxWidth: 240 }}
              />
              <Button variant="secondary" loading={detailBusy} onClick={reschedule}>
                Reschedule pending
              </Button>
            </div>

            {detailError ? <ErrorBox message={detailError} /> : null}

            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Group</th>
                    <th>Status</th>
                    <th>Attempts</th>
                    <th>Last error</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.targets.map((target) => (
                    <tr key={target.id}>
                      <td>
                        <a
                          href={target.group_snapshot.url}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {target.group_snapshot.name ?? target.group_id}
                        </a>
                      </td>
                      <td>
                        <StatusBadge status={target.status} />
                      </td>
                      <td>{target.attempt_count}</td>
                      <td className="cell-error">{target.last_error ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
