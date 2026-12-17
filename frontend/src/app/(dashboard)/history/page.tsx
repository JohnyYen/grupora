"use client";

import { useState } from "react";

import { StatusBadge } from "@/components/status-badge";
import {
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Input,
  Notice,
  PageHeader,
  Pagination,
  Select,
  Spinner,
} from "@/components/ui";
import { api, apiBlob } from "@/lib/api";
import { errorMessage, formatDateTime, humanize } from "@/lib/format";
import { useI18n } from "@/features/i18n/i18n-context";
import { localizedSystemText } from "@/lib/i18n";
import { useApi } from "@/lib/hooks";
import type { ActivityPage, CampaignPage, CampaignStatus } from "@/lib/types";

function dateToIso(value: string, endOfDay = false): string | undefined {
  if (!value) return undefined;
  return new Date(`${value}T${endOfDay ? "23:59:59" : "00:00:00"}`).toISOString();
}

export default function HistoryPage() {
  const { locale, t } = useI18n();
  const [statusFilter, setStatusFilter] = useState<"" | CampaignStatus>("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [campaignPage, setCampaignPage] = useState(1);
  const [activityPage, setActivityPage] = useState(1);

  const campaigns = useApi(
    () => {
      const params = new URLSearchParams({
        page: String(campaignPage),
        page_size: "10",
      });
      if (statusFilter) params.set("status", statusFilter);
      const fromIso = dateToIso(from);
      const toIso = dateToIso(to, true);
      if (fromIso) params.set("from", fromIso);
      if (toIso) params.set("to", toIso);
      return api<CampaignPage>(`/history/campaigns?${params.toString()}`);
    },
    [statusFilter, from, to, campaignPage]
  );

  const activity = useApi(
    () => api<ActivityPage>(`/history/activity?page=${activityPage}&page_size=20`),
    [activityPage]
  );

  const [exporting, setExporting] = useState<"csv" | "json" | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  async function download(format: "csv" | "json") {
    setExporting(format);
    setExportError(null);
    try {
      const blob = await apiBlob(`/history/export?format=${format}`);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `grupora-history.${format}`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setExportError(errorMessage(err));
    } finally {
      setExporting(null);
    }
  }

  return (
    <div className="stack">
      <PageHeader
        title="History"
        subtitle="Campaign records and the activity trail. Nothing is deleted when a group is deactivated."
        actions={
          <>
            <Button variant="secondary" loading={exporting === "csv"} onClick={() => download("csv")}>
              Export CSV
            </Button>
            <Button variant="secondary" loading={exporting === "json"} onClick={() => download("json")}>
              Export JSON
            </Button>
          </>
        }
      />

      {exportError ? (
        <Notice tone="error" onClose={() => setExportError(null)}>
          {exportError}
        </Notice>
      ) : null}

      <Card title="Campaign history" busy={campaigns.loading && Boolean(campaigns.data)}>
        <div className="toolbar">
          <Select
            aria-label={t("Filter campaigns by status")}
            value={statusFilter}
            onChange={(event) => {
              setStatusFilter(event.target.value as "" | CampaignStatus);
              setCampaignPage(1);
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
          <Input
            type="date"
            aria-label={t("From date")}
            value={from}
            max={to || undefined}
            onChange={(event) => {
              setFrom(event.target.value);
              setCampaignPage(1);
            }}
            style={{ maxWidth: 170 }}
          />
          <Input
            type="date"
            aria-label={t("To date")}
            value={to}
            min={from || undefined}
            onChange={(event) => {
              setTo(event.target.value);
              setCampaignPage(1);
            }}
            style={{ maxWidth: 170 }}
          />
        </div>

        {campaigns.error ? <ErrorBox message={campaigns.error} /> : null}
        {campaigns.loading && !campaigns.data ? (
          <Spinner />
        ) : !campaigns.data || campaigns.data.items.length === 0 ? (
          <EmptyState
            title="No campaigns in this range"
            hint="Adjust the status or date filters to see more."
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                  <th>{t("Campaign")}</th>
                  <th>{t("Scheduled")}</th>
                  <th>{t("Status")}</th>
                  <th>{t("Destinations")}</th>
                  <th>{t("Published")}</th>
                  <th>{t("Failed")}</th>
                  <th>{t("Attention")}</th>
                  </tr>
                </thead>
                <tbody>
                  {campaigns.data.items.map((campaign) => (
                    <tr key={campaign.id}>
                      <td>{campaign.name}</td>
                      <td>{formatDateTime(campaign.scheduled_at, undefined, locale)}</td>
                      <td>
                        <StatusBadge status={campaign.status} />
                      </td>
                      <td>{new Intl.NumberFormat(locale).format(campaign.progress.total)}</td>
                      <td>{new Intl.NumberFormat(locale).format(campaign.progress.published)}</td>
                      <td>{new Intl.NumberFormat(locale).format(campaign.progress.failed)}</td>
                      <td>{new Intl.NumberFormat(locale).format(campaign.progress.unknown + campaign.progress.requires_action)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              page={campaigns.data.page}
              pages={campaigns.data.pages}
              total={campaigns.data.total}
              label={campaigns.data.total === 1 ? t("campaign") : t("campaigns")}
              onPage={setCampaignPage}
            />
          </>
        )}
      </Card>

      <Card title="Activity log" busy={activity.loading && Boolean(activity.data)}>
        {activity.error ? <ErrorBox message={activity.error} /> : null}
        {activity.loading && !activity.data ? (
          <Spinner />
        ) : !activity.data || activity.data.items.length === 0 ? (
          <EmptyState title="No activity yet" />
        ) : (
          <>
            {activity.data.items.map((entry) => (
              <div key={entry.id} className="activity-row">
                <span className="activity-dot" />
                <div style={{ flex: 1 }}>
                  <div className="row spread">
                    <strong>{localizedSystemText(locale, humanize(entry.action.replaceAll(".", " · ")))}</strong>
                    <span className="muted" style={{ fontSize: "0.78rem" }}>
                      {formatDateTime(entry.created_at, undefined, locale)}
                    </span>
                  </div>
                  <div className="muted" style={{ fontSize: "0.78rem" }}>
                    {localizedSystemText(locale, humanize(entry.entity_type))}
                    {entry.entity_id ? ` · ${entry.entity_id.slice(0, 8)}` : ""}
                    {Object.keys(entry.metadata).length > 0
                      ? ` · ${JSON.stringify(entry.metadata).slice(0, 140)}`
                      : ""}
                  </div>
                </div>
              </div>
            ))}
            <Pagination
              page={activity.data.page}
              pages={activity.data.pages}
              total={activity.data.total}
              label={activity.data.total === 1 ? t("event") : t("events")}
              onPage={setActivityPage}
            />
          </>
        )}
      </Card>
    </div>
  );
}
