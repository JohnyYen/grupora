"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";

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
} from "@/components/ui";
import {
  CampaignOnboardingCard,
  CampaignOnboardingModal,
} from "@/features/onboarding/campaign-onboarding";
import { useCampaignOnboarding } from "@/features/onboarding/use-onboarding";
import { api } from "@/lib/api";
import {
  errorMessage,
  formatDateTime,
  humanize,
  toDateTimeLocalInTimezone,
} from "@/lib/format";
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
const MAX_CAMPAIGN_DESTINATIONS = 100;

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
  const [builderStep, setBuilderStep] = useState<"details" | "review">("details");
  const [name, setName] = useState("");
  const [postId, setPostId] = useState("");
  const [selectedGroups, setSelectedGroups] = useState<Record<string, boolean>>({});
  const [scheduledAt, setScheduledAt] = useState("");
  const [timezone, setTimezone] = useState(
    () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
  );
  const [groupSearch, setGroupSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [builderError, setBuilderError] = useState<string | null>(null);
  const [notice, setNotice] = useState<PageNotice | null>(null);

  const posts = useApi(
    () =>
      builderOpen
        ? api<PostPage>("/posts?page_size=100&status=READY")
        : Promise.resolve(null),
    [builderOpen]
  );
  const groups = useApi(
    async () => {
      if (!builderOpen) return null;
      const first = await api<GroupPage>("/groups?page=1&page_size=100&status=ACTIVE");
      if (first.pages <= 1) return first;
      const remaining = await Promise.all(
        Array.from({ length: first.pages - 1 }, (_, index) =>
          api<GroupPage>(`/groups?page=${index + 2}&page_size=100&status=ACTIVE`)
        )
      );
      return {
        ...first,
        items: [...first.items, ...remaining.flatMap((page) => page.items)],
        pages: 1,
      };
    },
    [builderOpen]
  );
  const settings = useApi(
    () => api<Settings>("/settings"),
    []
  );
  const displayTimezone = settings.data?.timezone ?? "UTC";

  useEffect(() => {
    if (!builderOpen || !settings.data) return;
    setTimezone(settings.data.timezone);
    setScheduledAt(
      toDateTimeLocalInTimezone(new Date(Date.now() + 60 * 60 * 1000), settings.data.timezone)
    );
  }, [builderOpen, settings.data]);

  const [detail, setDetail] = useState<CampaignDetail | null>(null);
  const [detailLoadingId, setDetailLoadingId] = useState<string | null>(null);
  const [detailAction, setDetailAction] = useState<DetailAction | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailNotice, setDetailNotice] = useState<string | null>(null);
  const [rescheduleAt, setRescheduleAt] = useState("");

  function openBuilder() {
    setBuilderError(null);
    setBuilderStep("details");
    setGroupSearch("");
    setBuilderOpen(true);
  }

  function closeBuilder() {
    setBuilderOpen(false);
    setBuilderError(null);
    setBuilderStep("details");
  }

  function onReview(event: FormEvent) {
    event.preventDefault();
    if (!postId || selectedCount === 0 || !scheduledAt || scheduledAt < minScheduledAt) return;
    setBuilderError(null);
    setBuilderStep("review");
  }

  async function onCreate() {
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
      setBuilderStep("details");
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
      setRescheduleAt(toDateTimeLocalInTimezone(new Date(fresh.scheduled_at), displayTimezone));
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
        json: { scheduled_at: rescheduleAt, timezone: displayTimezone },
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
  const minScheduledAt = toDateTimeLocalInTimezone(new Date(), timezone);
  const selectedPost = posts.data?.items.find((post) => post.id === postId) ?? null;
  const activeGroups = groups.data?.items ?? [];
  const filteredGroups = activeGroups.filter((group) =>
    `${group.name} ${group.url} ${group.target_kind}`.toLowerCase().includes(groupSearch.toLowerCase())
  );
  const selectedGroupItems = activeGroups.filter((group) => selectedGroups[group.id]);
  const allVisibleGroupsSelected =
    filteredGroups.length > 0 && filteredGroups.every((group) => selectedGroups[group.id]);
  const scheduleIsPast = Boolean(scheduledAt && scheduledAt < minScheduledAt);
  const cancellable = detail ? detail.progress.pending > 0 : false;
  const reschedulable = detail
    ? detail.progress.total > 0 && detail.progress.pending === detail.progress.total
    : false;

  return (
    <div className="stack">
      <PageHeader
        title="Campaigns"
        subtitle={`One post, many destinations. Times are shown in ${displayTimezone}; each destination runs and fails independently.`}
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
      {settings.error ? (
        <ErrorBox message={`Could not load the saved timezone: ${settings.error}`} />
      ) : null}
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
                          {campaign.targets.length === 1 ? "" : "s"} · {displayTimezone}
                        </div>
                      </td>
                      <td>{formatDateTime(campaign.scheduled_at, displayTimezone)}</td>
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
          builderStep === "review" ? (
            <>
              <Button variant="secondary" onClick={() => setBuilderStep("details")}>
                Back
              </Button>
              <Button loading={saving} onClick={onCreate}>
                Confirm schedule
              </Button>
            </>
          ) : (
            <>
              <Button variant="secondary" onClick={closeBuilder}>
                Cancel
              </Button>
              <Button
                type="submit"
                form="campaign-form"
                disabled={selectedCount === 0 || !postId || scheduleIsPast}
              >
                Review schedule
              </Button>
            </>
          )
        }
      >
        {builderStep === "details" ? (
        <form id="campaign-form" className="form-grid" onSubmit={onReview}>
          <Field label="Campaign name">
            <Input required value={name} onChange={(event) => setName(event.target.value)} />
          </Field>

          <Field label="Post" hint="Only posts marked Ready can be scheduled.">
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
            {posts.data && posts.data.items.length === 0 ? (
              <EmptyState
                title="No ready posts"
                hint="Create a post, then change its status to Ready before scheduling."
                action={
                  <Link className="btn btn-secondary btn-small" href="/posts">
                    Create or review posts
                  </Link>
                }
              />
            ) : null}
          </Field>

          <div className="form-grid-2">
            <Field
              label="Date and time"
              hint={`Choose a future time in ${timezone}.`}
            >
              <Input
                type="datetime-local"
                required
                min={minScheduledAt}
                value={scheduledAt}
                onChange={(event) => setScheduledAt(event.target.value)}
              />
            </Field>
            <Field label="Timezone" hint="Matches the timezone saved in Settings.">
              <Input
                required
                value={timezone}
                readOnly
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
              <div className="stack" style={{ gap: 8 }}>
                <div className="row gap wrap">
                  <Input
                    aria-label="Search active destination groups"
                    placeholder="Search active groups…"
                    value={groupSearch}
                    onChange={(event) => setGroupSearch(event.target.value)}
                    style={{ flex: "1 1 220px" }}
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    small
                    disabled={
                      filteredGroups.length === 0 ||
                      (selectedCount >= MAX_CAMPAIGN_DESTINATIONS && !allVisibleGroupsSelected)
                    }
                    onClick={() =>
                      setSelectedGroups((current) => {
                        const next = { ...current };
                        if (allVisibleGroupsSelected) {
                          for (const group of filteredGroups) next[group.id] = false;
                        } else {
                          let count = Object.values(next).filter(Boolean).length;
                          for (const group of filteredGroups) {
                            if (next[group.id]) continue;
                            if (count >= MAX_CAMPAIGN_DESTINATIONS) break;
                            next[group.id] = true;
                            count += 1;
                          }
                        }
                        return next;
                      })
                    }
                  >
                    {allVisibleGroupsSelected
                      ? "Clear visible"
                      : selectedCount >= MAX_CAMPAIGN_DESTINATIONS
                        ? "Selection limit reached"
                        : "Select visible"}
                  </Button>
                </div>
                <span className="muted" style={{ fontSize: "0.8rem" }}>
                  All {activeGroups.length} active groups loaded. Select up to {MAX_CAMPAIGN_DESTINATIONS} destinations per campaign.
                </span>
                <div className="checkbox-list">
                {filteredGroups.map((group) => (
                  <label key={group.id} className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={Boolean(selectedGroups[group.id])}
                      disabled={
                        !selectedGroups[group.id] && selectedCount >= MAX_CAMPAIGN_DESTINATIONS
                      }
                      onChange={(event) =>
                        setSelectedGroups((current) => ({
                          ...current,
                          [group.id]: event.target.checked,
                        }))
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
                {filteredGroups.length === 0 ? (
                  <span className="muted">No active groups match this search.</span>
                ) : null}
                </div>
              </div>
            )}
          </Field>

          {scheduleIsPast ? (
            <Notice tone="error">Choose a future date and time in {timezone}.</Notice>
          ) : null}

          {builderError ? <ErrorBox message={builderError} /> : null}
        </form>
        ) : (
          <div className="stack">
            <Notice tone="info">
              Review the exact approved content and destinations. Scheduling creates an immutable snapshot.
            </Notice>
            <div className="row spread wrap gap">
              <div>
                <div className="field-label">Campaign</div>
                <strong>{name || "Untitled campaign"}</strong>
              </div>
              <div>
                <div className="field-label">Scheduled</div>
                <strong>{scheduledAt.replace("T", " ")} · {timezone}</strong>
              </div>
            </div>
            <Field label={`Approved post${selectedPost ? ` · ${selectedPost.title}` : ""}`}>
              <div className="pre-block">{selectedPost?.content || "(no text)"}</div>
            </Field>
            {selectedPost?.media.length ? (
              <Field label={`Media (${selectedPost.media.length})`}>
                <div className="media-grid">
                  {selectedPost.media.map((asset) => (
                    <div key={asset.id} className="stack" style={{ gap: 4 }}>
                      <AuthedImage
                        path={`/posts/${selectedPost.id}/media/${asset.id}/file`}
                        alt={asset.file_name}
                      />
                      <span className="muted" style={{ fontSize: "0.72rem" }}>
                        {asset.file_name}
                      </span>
                    </div>
                  ))}
                </div>
              </Field>
            ) : null}
            <Field label={`Destinations (${selectedGroupItems.length})`}>
              <ul className="list-plain">
                {selectedGroupItems.map((group) => (
                  <li key={group.id} className="list-row">
                    {group.name} <span className="muted">· {group.target_kind.toLowerCase()}</span>
                  </li>
                ))}
              </ul>
            </Field>
            {builderError ? <ErrorBox message={builderError} /> : null}
          </div>
        )}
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
                Scheduled {formatDateTime(detail.scheduled_at, displayTimezone)} · {displayTimezone}
              </span>
            </div>

            <ProgressBar campaign={detail} />

            <div className="row gap wrap">
              <Input
                type="datetime-local"
                aria-label="New scheduled date and time"
                min={toDateTimeLocalInTimezone(new Date(), displayTimezone)}
                value={rescheduleAt}
                onChange={(event) => setRescheduleAt(event.target.value)}
                style={{ maxWidth: 240 }}
              />
              <Button
                variant="secondary"
                loading={detailAction === "reschedule"}
                disabled={
                  !rescheduleAt ||
                  Boolean(
                    rescheduleAt < toDateTimeLocalInTimezone(new Date(), displayTimezone)
                  ) ||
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
