"use client";

import Link from "next/link";
import { FormEvent, useEffect, useRef, useState } from "react";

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
import { useI18n } from "@/features/i18n/i18n-context";
import { localizedSystemText, plural } from "@/lib/i18n";
import { useApi } from "@/lib/hooks";
import type {
  CampaignDetail,
  CampaignPage,
  CampaignStatus,
  ExtensionDevice,
  ExtensionSettings,
  GroupPage,
  Post,
  PostPage,
  Settings,
  TargetStatus,
} from "@/lib/types";

function ProgressBar({ campaign }: { campaign: CampaignDetail }) {
  const { locale, t } = useI18n();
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
        {t("{published} published · {failed} failed · {attention} need attention · {pending} pending · of {total}", {
          published: new Intl.NumberFormat(locale).format(progress.published),
          failed: new Intl.NumberFormat(locale).format(progress.failed),
          attention: new Intl.NumberFormat(locale).format(attention),
          pending: new Intl.NumberFormat(locale).format(progress.pending + progress.processing),
          total: new Intl.NumberFormat(locale).format(progress.total),
        })}
        {progress.cancelled > 0 ? ` · ${t("{count} cancelled", { count: new Intl.NumberFormat(locale).format(progress.cancelled) })}` : ""}
      </span>
    </div>
  );
}

interface PageNotice {
  tone: "success" | "error";
  message: string;
}

type DetailAction = "cancel" | "reschedule";
type ScheduleMode = "now" | "later";
const MAX_CAMPAIGN_DESTINATIONS = 100;
const LAST_GROUP_SELECTION_KEY = "grupora.lastGroupSelection";
const LIVE_REFRESH_INTERVAL_MS = 10_000;
const TERMINAL_TARGET_STATUSES: ReadonlySet<TargetStatus> = new Set([
  "PUBLISHED",
  "FAILED",
  "CANCELLED",
  "REQUIRES_ACTION",
  "UNKNOWN",
]);

/**
 * Re-runs `refresh` on an interval while `active`, pauses while the tab is
 * hidden, refreshes immediately when the window regains focus and cleans up
 * its timers and listeners on deactivation or unmount.
 */
function useLiveRefresh(active: boolean, intervalMs: number, refresh: () => Promise<void>) {
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  const inFlight = useRef(false);

  useEffect(() => {
    if (!active) return;
    let timer: number | null = null;

    const run = () => {
      if (inFlight.current || document.visibilityState !== "visible") return;
      inFlight.current = true;
      void refreshRef.current().finally(() => {
        inFlight.current = false;
      });
    };

    const stop = () => {
      if (timer !== null) {
        window.clearInterval(timer);
        timer = null;
      }
    };

    const start = () => {
      if (timer === null && document.visibilityState === "visible") {
        timer = window.setInterval(run, intervalMs);
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") start();
      else stop();
    };

    const onFocus = () => {
      if (document.visibilityState !== "visible") return;
      run();
      start();
    };

    start();
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("focus", onFocus);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("focus", onFocus);
    };
  }, [active, intervalMs]);
}

function readLastGroupSelection(): string[] {
  try {
    const raw = window.localStorage.getItem(LAST_GROUP_SELECTION_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === "string")
      : [];
  } catch {
    return [];
  }
}

function saveLastGroupSelection(ids: string[]) {
  try {
    window.localStorage.setItem(LAST_GROUP_SELECTION_KEY, JSON.stringify(ids));
  } catch {
    // localStorage can be unavailable (private mode, blocked storage).
  }
}

export default function CampaignsPage() {
  const { locale, t } = useI18n();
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
    hidden: onboardingHidden,
    error: onboardingError,
    dismiss: dismissOnboarding,
  } = useCampaignOnboarding();
  const [guideOpen, setGuideOpen] = useState(false);

  const [builderOpen, setBuilderOpen] = useState(false);
  const [builderStep, setBuilderStep] = useState<"details" | "review">("details");
  const [name, setName] = useState("");
  const [postId, setPostId] = useState("");
  const [linkedPost, setLinkedPost] = useState<Post | null>(null);
  const [scheduleMode, setScheduleMode] = useState<ScheduleMode>("later");
  const [markReady, setMarkReady] = useState(true);
  const [selectedGroups, setSelectedGroups] = useState<Record<string, boolean>>({});
  const [scheduledAt, setScheduledAt] = useState("");
  const [timezone, setTimezone] = useState(
    () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
  );
  const [groupSearch, setGroupSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [builderError, setBuilderError] = useState<string | null>(null);
  const [extensionState, setExtensionState] = useState<
    "online" | "offline" | "disabled" | null
  >(null);
  const [notice, setNotice] = useState<PageNotice | null>(null);
  const groupSelectionRestored = useRef(false);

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

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const linkedId = params.get("post");
    if (!linkedId) return;
    params.delete("post");
    const query = params.toString();
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`
    );
    setBuilderError(null);
    setBuilderStep("details");
    setGroupSearch("");
    setBuilderOpen(true);
    setPostId(linkedId);
    void api<Post>(`/posts/${linkedId}`)
      .then((post) => {
        setLinkedPost(post);
        setName((current) => current || post.title);
      })
      .catch((err: unknown) => {
        setBuilderError(errorMessage(err));
        setPostId((current) => (current === linkedId ? "" : current));
      });
  }, []);

  useEffect(() => {
    if (!builderOpen) {
      setExtensionState(null);
      return;
    }
    let cancelled = false;
    void Promise.all([
      api<ExtensionSettings>("/settings/extension"),
      api<ExtensionDevice[]>("/extension/devices"),
    ])
      .then(([extensionSettings, devices]) => {
        if (cancelled) return;
        if (!extensionSettings.enabled) {
          setExtensionState("disabled");
          return;
        }
        setExtensionState(
          devices.some((device) => device.online && device.revoked_at === null)
            ? "online"
            : "offline"
        );
      })
      .catch(() => {
        if (!cancelled) setExtensionState(null);
      });
    return () => {
      cancelled = true;
    };
  }, [builderOpen]);

  useEffect(() => {
    if (!builderOpen) {
      groupSelectionRestored.current = false;
      return;
    }
    if (groupSelectionRestored.current || !groups.data) return;
    groupSelectionRestored.current = true;
    const remembered = readLastGroupSelection();
    if (remembered.length === 0) return;
    const activeIds = new Set(groups.data.items.map((group) => group.id));
    setSelectedGroups(
      Object.fromEntries(
        remembered.filter((id) => activeIds.has(id)).map((id) => [id, true])
      )
    );
  }, [builderOpen, groups.data]);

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
    if (!canReview) return;
    setBuilderError(null);
    setBuilderStep("review");
  }

  async function onCreate() {
    setSaving(true);
    setBuilderError(null);
    try {
      const groupIds = Object.entries(selectedGroups)
        .filter(([, checked]) => checked)
        .map(([id]) => id);
      if (selectedPost?.status === "DRAFT" && markReady) {
        await api<Post>(`/posts/${postId}`, { method: "PATCH", json: { status: "READY" } });
      }
      const created = await api<CampaignDetail>("/campaigns", {
        method: "POST",
        json: {
          name,
          post_id: postId,
          group_ids: groupIds,
          scheduled_at:
            scheduleMode === "now"
              ? toDateTimeLocalInTimezone(new Date(), timezone)
              : scheduledAt,
          timezone,
        },
      });
      saveLastGroupSelection(groupIds);
      setBuilderOpen(false);
      setName("");
      setPostId("");
      setLinkedPost(null);
      setSelectedGroups({});
      setMarkReady(true);
      setScheduleMode("later");
      setBuilderStep("details");
      setNotice({ tone: "success", message: t("Campaign scheduled.") });
      setDetailError(null);
      setDetailNotice(null);
      setDetail(created);
      setRescheduleAt(toDateTimeLocalInTimezone(new Date(created.scheduled_at), displayTimezone));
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
    if (!window.confirm(t("Cancel all pending targets of this campaign?"))) return;
    setDetailAction("cancel");
    setDetailError(null);
    setDetailNotice(null);
    try {
      const updated = await api<CampaignDetail>(`/campaigns/${detail.id}/cancel`, {
        method: "POST",
      });
      setDetail(updated);
      setDetailNotice(t("Pending targets cancelled."));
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
      setDetailNotice(t("Pending targets rescheduled."));
      await reload();
    } catch (err) {
      setDetailError(errorMessage(err));
    } finally {
      setDetailAction(null);
    }
  }

  const listHasLiveCampaigns = (data?.items ?? []).some(
    (campaign) => campaign.status === "SCHEDULED" || campaign.status === "RUNNING"
  );
  const detailHasLiveTargets =
    detail !== null &&
    detail.targets.some((target) => !TERMINAL_TARGET_STATUSES.has(target.status));

  useLiveRefresh(
    listHasLiveCampaigns && !saving && detailAction === null,
    LIVE_REFRESH_INTERVAL_MS,
    () => reload()
  );

  useLiveRefresh(
    detailHasLiveTargets && !saving && detailAction === null && detailLoadingId === null,
    LIVE_REFRESH_INTERVAL_MS,
    async () => {
      const campaignId = detail?.id;
      if (!campaignId) return;
      try {
        const fresh = await api<CampaignDetail>(`/campaigns/${campaignId}`);
        setDetail((current) => (current?.id === fresh.id ? fresh : current));
      } catch {
        // A transient refresh failure keeps the last known detail on screen.
      }
    }
  );

  const selectedCount = Object.values(selectedGroups).filter(Boolean).length;
  const minScheduledAt = toDateTimeLocalInTimezone(new Date(), timezone);
  const postOptions = [
    ...(linkedPost && !(posts.data?.items ?? []).some((post) => post.id === linkedPost.id)
      ? [linkedPost]
      : []),
    ...(posts.data?.items ?? []),
  ];
  const selectedPost = postOptions.find((post) => post.id === postId) ?? null;
  const activeGroups = groups.data?.items ?? [];
  const filteredGroups = activeGroups.filter((group) =>
    `${group.name} ${group.url} ${group.target_kind}`.toLowerCase().includes(groupSearch.toLowerCase())
  );
  const selectedGroupItems = activeGroups.filter((group) => selectedGroups[group.id]);
  const allVisibleGroupsSelected =
    filteredGroups.length > 0 && filteredGroups.every((group) => selectedGroups[group.id]);
  const scheduleIsPast =
    scheduleMode === "later" && Boolean(scheduledAt && scheduledAt < minScheduledAt);
  const canReview =
    Boolean(postId) &&
    selectedCount > 0 &&
    (scheduleMode === "now" || (Boolean(scheduledAt) && !scheduleIsPast));
  const cancellable = detail ? detail.progress.pending > 0 : false;
  const reschedulable = detail
    ? detail.progress.total > 0 && detail.progress.pending === detail.progress.total
    : false;

  return (
    <div className="stack">
      <PageHeader
        title="Campaigns"
        subtitle={t("One post, many destinations. Times are shown in {timezone}; each destination runs and fails independently.", { timezone: displayTimezone })}
        actions={
          <>
            <Button variant="ghost" onClick={() => setGuideOpen(true)}>
              {t("Show campaign guide")}
            </Button>
            <Button onClick={openBuilder}>New campaign</Button>
          </>
        }
      />

      {onboardingHidden ? null : (
        <CampaignOnboardingCard
          error={onboardingError}
          onDismiss={() => void dismissOnboarding()}
          onCreate={openBuilder}
        />
      )}

      <div className="toolbar">
        <Select
          aria-label={t("Filter campaigns by status")}
          value={statusFilter}
          onChange={(event) => {
            setStatusFilter(event.target.value as "" | CampaignStatus);
            setPage(1);
          }}
        >
          <option value="">{t("All statuses")}</option>
          {["SCHEDULED", "RUNNING", "COMPLETED", "PARTIAL", "FAILED", "CANCELLED"].map(
            (status) => (
              <option key={status} value={status}>
                {localizedSystemText(locale, humanize(status))}
              </option>
            )
          )}
        </Select>
      </div>

      {error ? <ErrorBox message={error} /> : null}
      {settings.error ? (
        <ErrorBox message={t("Could not load the saved timezone: {error}", { error: settings.error })} />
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
                    Show campaign guide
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
                    <th>{t("Name")}</th>
                    <th>{t("Scheduled")}</th>
                    <th>{t("Status")}</th>
                    <th>{t("Progress")}</th>
                    <th style={{ textAlign: "right" }}>{t("Actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((campaign) => (
                    <tr key={campaign.id}>
                      <td>
                        <strong>{campaign.name}</strong>
                        <div className="muted" style={{ fontSize: "0.78rem" }}>
                          {plural(locale, campaign.targets.length, "{count} destination", "{count} destinations")} · {displayTimezone}
                        </div>
                      </td>
                      <td>{formatDateTime(campaign.scheduled_at, displayTimezone, locale)}</td>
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
              label={data.total === 1 ? t("campaign") : t("campaigns")}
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
                disabled={!canReview}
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
              onChange={(event) => {
                setPostId(event.target.value);
                setMarkReady(true);
              }}
            >
          <option value="">{t("Select a post…")}</option>
              {postOptions.map((post) => (
                <option key={post.id} value={post.id}>
                  {post.title} · {localizedSystemText(locale, post.content_type.replaceAll("_", " ").toLowerCase())}
                  {post.status === "DRAFT" ? ` · ${t("Draft")}` : ""}
                </option>
              ))}
            </Select>
            {posts.loading && !posts.data ? <Spinner label="Loading posts…" /> : null}
            {posts.error ? <ErrorBox message={posts.error} /> : null}
            {posts.data && posts.data.items.length === 0 && !linkedPost ? (
              <EmptyState
                title="No ready posts"
                hint="Create a post, then change its status to Ready before scheduling."
                action={
                  <Link className="btn btn-secondary btn-small" href="/posts">
                    {t("Create or review posts")}
                  </Link>
                }
              />
            ) : null}
          </Field>

          {selectedPost?.status === "DRAFT" ? (
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={markReady}
                onChange={(event) => setMarkReady(event.target.checked)}
              />
              <span>{t("Mark this post as Ready when scheduling")}</span>
            </label>
          ) : null}

          <div className="field">
            <span className="field-label">{t("Schedule")}</span>
            <div className="row gap wrap" role="group" aria-label={t("Schedule")}>
              <Button
                type="button"
                small
                variant={scheduleMode === "later" ? "primary" : "secondary"}
                aria-pressed={scheduleMode === "later"}
                onClick={() => setScheduleMode("later")}
              >
                {t("Schedule for later")}
              </Button>
              <Button
                type="button"
                small
                variant={scheduleMode === "now" ? "primary" : "secondary"}
                aria-pressed={scheduleMode === "now"}
                onClick={() => setScheduleMode("now")}
              >
                {t("Publish now")}
              </Button>
            </div>
          </div>

          <div className="form-grid-2">
            {scheduleMode === "later" ? (
              <Field
                label="Date and time"
                hint={t("Choose a future time in {timezone}.", { timezone })}
              >
                <Input
                  type="datetime-local"
                  required
                  min={minScheduledAt}
                  value={scheduledAt}
                  onChange={(event) => setScheduledAt(event.target.value)}
                />
              </Field>
            ) : null}
            <Field label="Timezone" hint="Matches the timezone saved in Settings.">
              <Input
                required
                value={timezone}
                readOnly
              />
            </Field>
          </div>

          {extensionState === "online" ? (
            <Notice tone="success">
              {t("The extension is connected: group destinations will be published automatically.")}
            </Notice>
          ) : extensionState === "offline" ? (
            <Notice tone="info">
              {t("The extension is offline: group destinations wait until Chrome is open.")}
            </Notice>
          ) : extensionState === "disabled" ? (
            <Notice tone="info">
              {t("Enable extension-assisted publishing")} ·{" "}
              <Link href="/settings">{t("Settings")}</Link>
            </Notice>
          ) : null}

          <Field label={`${t("Destination groups")} (${t("{count} selected", { count: new Intl.NumberFormat(locale).format(selectedCount) })})`}>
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
                    aria-label={t("Search active destination groups")}
                    placeholder={t("Search active groups…")}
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
                      ? t("Clear visible")
                      : selectedCount >= MAX_CAMPAIGN_DESTINATIONS
                        ? t("Selection limit reached")
                        : t("Select visible")}
                  </Button>
                </div>
                <span className="muted" style={{ fontSize: "0.8rem" }}>
                  {t("All {count} active groups loaded. Select up to {max} destinations per campaign.", {
                    count: new Intl.NumberFormat(locale).format(activeGroups.length),
                    max: new Intl.NumberFormat(locale).format(MAX_CAMPAIGN_DESTINATIONS),
                  })}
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
                        · {localizedSystemText(locale, group.target_kind === "GROUP" ? "Facebook Group" : "Facebook Page")}
                      </span>
                    </span>
                  </label>
                ))}
                {filteredGroups.length === 0 ? (
                  <span className="muted">{t("No active groups match this search.")}</span>
                ) : null}
                </div>
              </div>
            )}
          </Field>

          {scheduleIsPast ? (
            <Notice tone="error">{t("Choose a future date and time in {timezone}.", { timezone })}</Notice>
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
                <div className="field-label">{t("Campaign")}</div>
                <strong>{name || t("Untitled campaign")}</strong>
              </div>
              <div>
                <div className="field-label">{t("Scheduled")}</div>
                <strong>
                  {scheduleMode === "now"
                    ? t("Scheduled for now")
                    : `${scheduledAt.replace("T", " ")} · ${timezone}`}
                </strong>
              </div>
            </div>
            <Field label={`${t("Approved post")}${selectedPost ? ` · ${selectedPost.title}` : ""}`}>
              <div className="pre-block">{selectedPost?.content || t("(no text)")}</div>
            </Field>
            {selectedPost?.media.length ? (
              <Field label={`${t("Media")} (${new Intl.NumberFormat(locale).format(selectedPost.media.length)})`}>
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
            <Field label={`${t("Destinations")} (${new Intl.NumberFormat(locale).format(selectedGroupItems.length)})`}>
              <ul className="list-plain">
                {selectedGroupItems.map((group) => (
                  <li key={group.id} className="list-row">
                    {group.name} <span className="muted">· {localizedSystemText(locale, group.target_kind === "GROUP" ? "Facebook Group" : "Facebook Page")}</span>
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
        title={detail ? t("Campaign · {name}", { name: detail.name }) : t("Campaign")}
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
                {t("Scheduled {datetime} · {timezone}", {
                  datetime: formatDateTime(detail.scheduled_at, displayTimezone, locale),
                  timezone: displayTimezone,
                })}
              </span>
            </div>

            <ProgressBar campaign={detail} />

            <div className="row gap wrap">
              <Input
                type="datetime-local"
                aria-label={t("New scheduled date and time")}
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
                {t("Only campaigns whose targets are all still pending can be rescheduled.")}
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
                    <th>{t("Group")}</th>
                    <th>{t("Status")}</th>
                    <th>{t("Attempts")}</th>
                    <th>{t("Last error")}</th>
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
                      <td>{new Intl.NumberFormat(locale).format(target.attempt_count)}</td>
                      <td className="cell-error" title={target.last_error ?? undefined}>
                        {target.last_error ? localizedSystemText(locale, target.last_error) : "—"}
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
