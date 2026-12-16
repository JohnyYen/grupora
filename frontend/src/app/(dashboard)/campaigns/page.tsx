"use client";

import { FormEvent, useEffect, useState } from "react";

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
} from "@/components/ui";
import {
  CampaignOnboardingCard,
  CampaignOnboardingModal,
} from "@/features/onboarding/campaign-onboarding";
import { useCampaignOnboarding } from "@/features/onboarding/use-onboarding";
import { api } from "@/lib/api";
import { errorMessage, formatDateTime, humanize, toDateTimeLocal } from "@/lib/format";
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
  const attention = progress.unknown + progress.requires_action;
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="progress-bar" aria-hidden>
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
          style={{ width: `${(attention / total) * 100}%` }}
        />
        <div
          className="progress-segment progress-pending"
          style={{ width: `${((progress.pending + progress.processing) / total) * 100}%` }}
        />
        <div
          className="progress-segment progress-cancelled"
          style={{ width: `${(progress.cancelled / total) * 100}%` }}
        />
      </div>
      <span className="muted" style={{ fontSize: "0.8rem" }}>
        {progress.published} published · {progress.failed} failed · {attention} need attention ·{" "}
        {progress.pending + progress.processing} pending
        {progress.cancelled > 0 ? ` · ${progress.cancelled} cancelled` : ""} · of{" "}
        {progress.total}
      </span>
    </div>
  );
}

interface PageNotice {
  tone: "success" | "error";
  message: string;
}

type DetailAction = "cancel" | "reschedule";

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

  const {
    ready: onboardingReady,
    hidden: onboardingHidden,
    status: onboardingStatus,
    dismiss: dismissOnboarding,
    complete: completeOnboarding,
  } = useCampaignOnboarding();
  const [guideOpen, setGuideOpen] = useState(false);

  // Anyone who already ran the flow does not need the getting-started guide.
  useEffect(() => {
    if (!onboardingReady || onboardingStatus !== null) return;
    if (data && data.items.length > 0) completeOnboarding();
  }, [onboardingReady, onboardingStatus, data, completeOnboarding]);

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
  const [notice, setNotice] = useState<PageNotice | null>(null);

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
  const [detailLoadingId, setDetailLoadingId] = useState<string | null>(null);
  const [detailAction, setDetailAction] = useState<DetailAction | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailNotice, setDetailNotice] = useState<string | null>(null);
  const [rescheduleAt, setRescheduleAt] = useState("");

  function openBuilder() {
    const tz = settings.data?.timezone;
    if (tz) setTimezone(tz);
    setBuilderError(null);
    setBuilderOpen(true);
  }

  function closeBuilder() {
    setBuilderOpen(false);
    setBuilderError(null);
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
      setNotice({ tone: "success", message: "Campaign scheduled." });
      completeOnboarding();
      await reload();
    } catch (err) {
      setBuilderError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function openDetail(campaignId: string) {
    setDetailError(null);
    setDetailNotice(null);
    setDetailLoadingId(campaignId);
    try {
      const fresh = await api<CampaignDetail>(`/campaigns/${campaignId}`);
      setDetail(fresh);
      setRescheduleAt(toDateTimeLocal(new Date(fresh.scheduled_at)));
    } catch (err) {
      setNotice({ tone: "error", message: errorMessage(err) });
    } finally {
      setDetailLoadingId(null);
    }
  }

  async function cancelCampaign() {
    if (!detail) return;
    if (!window.confirm("Cancel all pending targets of this campaign?")) return;
    setDetailAction("cancel");
    setDetailError(null);
    setDetailNotice(null);
    try {
      const updated = await api<CampaignDetail>(`/campaigns/${detail.id}/cancel`, {
        method: "POST",
      });
      setDetail(updated);
      setDetailNotice("Pending targets cancelled.");
      await reload();
    } catch (err) {
      setDetailError(errorMessage(err));
    } finally {
      setDetailAction(null);
    }
  }

  async function reschedule() {
    if (!detail || !rescheduleAt) return;
    setDetailAction("reschedule");
    setDetailError(null);
    setDetailNotice(null);
    try {
      const updated = await api<CampaignDetail>(`/campaigns/${detail.id}/reschedule`, {
        method: "POST",
        json: { scheduled_at: rescheduleAt, timezone: detail.timezone },
      });
      setDetail(updated);
      setDetailNotice("Pending targets rescheduled.");
      await reload();
    } catch (err) {
      setDetailError(errorMessage(err));
    } finally {
      setDetailAction(null);
    }
  }

  const selectedCount = Object.values(selectedGroups).filter(Boolean).length;
  const cancellable = detail ? detail.progress.pending > 0 : false;
  const reschedulable = detail
    ? detail.progress.total > 0 && detail.progress.pending === detail.progress.total
    : false;

  return (
    <div className="stack">
      <PageHeader
        title="Campaigns"
        subtitle="One post, many destinations. Each destination runs and fails independently."
        actions={
          <>
            <Button variant="ghost" onClick={() => setGuideOpen(true)}>
              How it works
            </Button>
            <Button onClick={openBuilder}>New campaign</Button>
          </>
        }
      />

      {onboardingHidden ? null : (
        <CampaignOnboardingCard
          onDismiss={dismissOnboarding}
          onCreate={openBuilder}
        />
      )}

      <div className="toolbar">
        <Select
          aria-label="Filter campaigns by status"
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
                {humanize(status)}
              </option>
            )
          )}
        </Select>
      </div>

      {error ? <ErrorBox message={error} /> : null}
      {notice ? (
        <Notice tone={notice.tone} onClose={() => setNotice(null)}>
          {notice.message}
        </Notice>
      ) : null}

      <Card busy={loading && Boolean(data)}>
        {loading && !data ? (
          <Spinner label="Loading campaigns…" />
        ) : !data || data.items.length === 0 ? (
          statusFilter ? (
            <EmptyState
              title="No campaigns with this status"
              hint="Try a different filter."
              action={
                <Button variant="secondary" onClick={() => setStatusFilter("")}>
                  Clear filter
                </Button>
              }
            />
          ) : (
            <EmptyState
              title="No campaigns yet"
              hint="Pick a post, choose destination groups and schedule it."
              action={
                <div className="row gap wrap" style={{ justifyContent: "center" }}>
                  <Button onClick={openBuilder}>Create a campaign</Button>
                  <Button variant="secondary" onClick={() => setGuideOpen(true)}>
                    How it works
                  </Button>
                </div>
              }
            />
          )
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
                            loading={detailLoadingId === campaign.id}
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
            <Pagination
              page={data.page}
              pages={data.pages}
              total={data.total}
              label={data.total === 1 ? "campaign" : "campaigns"}
              onPage={setPage}
            />
          </>
        )}
      </Card>

      {/* Builder */}
      <Modal
        open={builderOpen}
        title="New campaign"
        onClose={closeBuilder}
        wide
        footer={
          <>
            <Button variant="secondary" onClick={closeBuilder}>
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
            {posts.loading && !posts.data ? <Spinner label="Loading posts…" /> : null}
            {posts.error ? <ErrorBox message={posts.error} /> : null}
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
            ) : groups.error ? (
              <ErrorBox message={groups.error} />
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
            <Button
              variant="danger"
              loading={detailAction === "cancel"}
              disabled={!cancellable || (detailAction !== null && detailAction !== "cancel")}
              onClick={cancelCampaign}
            >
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
                aria-label="New scheduled date and time"
                value={rescheduleAt}
                onChange={(event) => setRescheduleAt(event.target.value)}
                style={{ maxWidth: 240 }}
              />
              <Button
                variant="secondary"
                loading={detailAction === "reschedule"}
                disabled={
                  !rescheduleAt ||
                  !reschedulable ||
                  (detailAction !== null && detailAction !== "reschedule")
                }
                onClick={reschedule}
              >
                Reschedule pending
              </Button>
            </div>
            {!reschedulable ? (
              <span className="muted" style={{ fontSize: "0.8rem" }}>
                Only campaigns whose targets are all still pending can be rescheduled.
              </span>
            ) : null}

            {detailNotice ? (
              <Notice tone="success" onClose={() => setDetailNotice(null)}>
                {detailNotice}
              </Notice>
            ) : null}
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
                        {target.group_snapshot.url ? (
                          <a href={target.group_snapshot.url} target="_blank" rel="noreferrer">
                            {target.group_snapshot.name ?? target.group_id}
                          </a>
                        ) : (
                          (target.group_snapshot.name ?? target.group_id)
                        )}
                      </td>
                      <td>
                        <StatusBadge status={target.status} />
                      </td>
                      <td>{target.attempt_count}</td>
                      <td className="cell-error" title={target.last_error ?? undefined}>
                        {target.last_error ?? "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </Modal>

      <CampaignOnboardingModal
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        onCreate={() => {
          setGuideOpen(false);
          openBuilder();
        }}
      />
    </div>
  );
}
