"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { StatusBadge } from "@/components/status-badge";
import {
  CampaignOnboardingCard,
  CampaignOnboardingModal,
} from "@/features/onboarding/campaign-onboarding";
import { useCampaignOnboarding } from "@/features/onboarding/use-onboarding";
import {
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Notice,
  PageHeader,
  Spinner,
  StatCard,
} from "@/components/ui";
import { api } from "@/lib/api";
import { formatDateTime, humanize } from "@/lib/format";
import { useI18n } from "@/features/i18n/i18n-context";
import { localizedSystemText, plural } from "@/lib/i18n";
import { useApi } from "@/lib/hooks";
import type { Overview } from "@/lib/types";

export default function OverviewPage() {
  const { locale, t } = useI18n();
  const router = useRouter();
  const [guideOpen, setGuideOpen] = useState(false);
  const {
    hidden: onboardingHidden,
    error: onboardingError,
    dismiss: dismissOnboarding,
  } = useCampaignOnboarding();
  const { data, error, loading } = useApi(() => api<Overview>("/overview"), []);

  const attention = data
    ? (data.targets["UNKNOWN"] ?? 0) + (data.targets["REQUIRES_ACTION"] ?? 0)
    : 0;

  return (
    <div className="stack">
      <PageHeader
        title="Overview"
        subtitle="What is happening across your groups and campaigns."
        actions={
          <>
            <Button variant="ghost" onClick={() => setGuideOpen(true)}>
              {t("Show campaign guide")}
            </Button>
            <Link className="btn btn-secondary" href="/groups">
              {t("Register group")}
            </Link>
            <Link className="btn btn-primary" href="/campaigns">
              {t("New campaign")}
            </Link>
          </>
        }
      />

      {attention > 0 ? (
        <Notice tone="error">
          <strong>
            {t("Needs attention")}: {attention}
          </strong>{" "}
          <Link href="/executions">{t("Executions")}</Link>
        </Notice>
      ) : null}

      {onboardingHidden ? null : (
        <CampaignOnboardingCard
          error={onboardingError}
          onDismiss={() => void dismissOnboarding()}
          onCreate={() => router.push("/campaigns")}
        />
      )}

      {error ? <ErrorBox message={error} /> : null}
      {loading && !data ? <Spinner label="Loading overview…" /> : null}

      {data ? (
        <>
          <div className="stats-grid">
            <StatCard
              label="Posts"
              value={data.posts.total}
              hint={plural(locale, data.posts.drafts, "{count} draft", "{count} drafts")}
            />
            <StatCard
              label="Queued targets"
              value={(data.targets["SCHEDULED"] ?? 0) + (data.targets["PENDING"] ?? 0)}
              tone="info"
              hint="scheduled or pending"
            />
            <StatCard
              label="Needs attention"
              value={attention}
              tone="warning"
              hint="unknown or requires action"
            />
          </div>

          <div className="grid-2">
            <Card
              title="Next executions"
              actions={
                <Link href="/calendar" className="muted" style={{ fontSize: "0.85rem" }}>
                  {t("Calendar view")}
                </Link>
              }
            >
              {data.upcoming.length === 0 ? (
                <EmptyState
                  title="Nothing scheduled"
                  hint="Upcoming campaigns will appear here."
                  action={
                    <Link className="btn btn-secondary btn-small" href="/campaigns">
                      {t("Plan a campaign")}
                    </Link>
                  }
                />
              ) : (
                <ul className="list-plain">
                  {data.upcoming.map((item) => (
                    <li key={item.id} className="list-row">
                      <div>
                        <div>{item.name}</div>
                        <div className="muted" style={{ fontSize: "0.8rem" }}>
                          {formatDateTime(item.scheduled_at, undefined, locale)} · {plural(
                            locale,
                            item.target_count,
                            "{count} destination",
                            "{count} destinations"
                          )}
                        </div>
                      </div>
                      <div className="row gap">
                        <StatusBadge status={item.status} />
                        <Link
                          className="btn btn-secondary btn-small"
                          href="/campaigns"
                          aria-label={t("Open {name} in campaigns", { name: item.name })}
                        >
                          {t("Open")}
                        </Link>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card title="Campaigns by status">
              {Object.values(data.campaigns).every((count) => count === 0) ? (
                <EmptyState title="No campaigns yet" />
              ) : (
                <div className="stack">
                  {Object.entries(data.campaigns)
                    .filter(([, count]) => count > 0)
                    .map(([status, count]) => (
                      <div key={status} className="list-row">
                        <StatusBadge status={status} />
                        <strong>{count}</strong>
                      </div>
                    ))}
                </div>
              )}
            </Card>
          </div>

          <Card
            title="Recent activity"
            actions={
              <Link href="/history" className="muted" style={{ fontSize: "0.85rem" }}>
                {t("View all")}
              </Link>
            }
          >
            {data.recent_activity.length === 0 ? (
              <EmptyState title="No activity yet" hint="Actions you take will be recorded here." />
            ) : (
              data.recent_activity.map((entry) => (
                <div key={entry.id} className="activity-row">
                  <span className="activity-dot" aria-hidden />
                  <div>
                    <div>{localizedSystemText(locale, humanize(entry.action.replaceAll(".", " · ")))}</div>
                    <div className="muted" style={{ fontSize: "0.78rem" }}>
                      {localizedSystemText(locale, humanize(entry.entity_type))} · {formatDateTime(entry.created_at, undefined, locale)}
                    </div>
                  </div>
                </div>
              ))
            )}
          </Card>
        </>
      ) : null}
      <CampaignOnboardingModal
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        onCreate={() => {
          setGuideOpen(false);
          router.push("/campaigns");
        }}
      />
    </div>
  );
}
