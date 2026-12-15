"use client";

import { useState } from "react";

import { StatusBadge } from "@/components/status-badge";
import {
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Input,
  PageHeader,
  Select,
  Spinner,
} from "@/components/ui";
import { api, apiBlob } from "@/lib/api";
import { errorMessage, formatDateTime, humanize } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { ActivityPage, CampaignPage, CampaignStatus } from "@/lib/types";

function dateToIso(value: string, endOfDay = false): string | undefined {
  if (!value) return undefined;
  return new Date(`${value}T${endOfDay ? "23:59:59" : "00:00:00"}`).toISOString();
}

export default function HistoryPage() {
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
      anchor.click();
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

      {exportError ? <ErrorBox message={exportError} /> : null}

      <Card title="Campaign history">
        <div className="toolbar">
          <Select
            value={statusFilter}
            onChange={(event) => {
              setStatusFilter(event.target.value as "" | CampaignStatus);
              setCampaignPage(1);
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
          <Input
            type="date"
            value={from}
            onChange={(event) => {
              setFrom(event.target.value);
              setCampaignPage(1);
            }}
            style={{ maxWidth: 170 }}
          />
          <Input
            type="date"
            value={to}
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
          <EmptyState title="No campaigns in this range" />
        ) : (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Campaign</th>
                    <th>Scheduled</th>
                    <th>Status</th>
                    <th>Destinations</th>
                    <th>Published</th>
                    <th>Failed</th>
                    <th>Attention</th>
                  </tr>
                </thead>
                <tbody>
                  {campaigns.data.items.map((campaign) => (
                    <tr key={campaign.id}>
                      <td>{campaign.name}</td>
                      <td>{formatDateTime(campaign.scheduled_at)}</td>
                      <td>
                        <StatusBadge status={campaign.status} />
                      </td>
                      <td>{campaign.progress.total}</td>
                      <td>{campaign.progress.published}</td>
                      <td>{campaign.progress.failed}</td>
                      <td>{campaign.progress.unknown + campaign.progress.requires_action}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="pagination">
              <span className="muted">{campaigns.data.total} campaigns</span>
              <div className="row gap">
                <Button
                  variant="secondary"
                  small
                  disabled={campaignPage <= 1}
                  onClick={() => setCampaignPage((value) => value - 1)}
                >
                  Previous
                </Button>
                <span className="muted">
                  {campaignPage} / {Math.max(campaigns.data.pages, 1)}
                </span>
                <Button
                  variant="secondary"
                  small
                  disabled={campaignPage >= campaigns.data.pages}
                  onClick={() => setCampaignPage((value) => value + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          </>
        )}
      </Card>

      <Card title="Activity log">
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
                    <strong>{humanize(entry.action.replaceAll(".", " · "))}</strong>
                    <span className="muted" style={{ fontSize: "0.78rem" }}>
                      {formatDateTime(entry.created_at)}
                    </span>
                  </div>
                  <div className="muted" style={{ fontSize: "0.78rem" }}>
                    {entry.entity_type}
                    {entry.entity_id ? ` · ${entry.entity_id.slice(0, 8)}` : ""}
                    {Object.keys(entry.metadata).length > 0
                      ? ` · ${JSON.stringify(entry.metadata).slice(0, 140)}`
                      : ""}
                  </div>
                </div>
              </div>
            ))}
            <div className="pagination">
              <span className="muted">{activity.data.total} events</span>
              <div className="row gap">
                <Button
                  variant="secondary"
                  small
                  disabled={activityPage <= 1}
                  onClick={() => setActivityPage((value) => value - 1)}
                >
                  Previous
                </Button>
                <span className="muted">
                  {activityPage} / {Math.max(activity.data.pages, 1)}
                </span>
                <Button
                  variant="secondary"
                  small
                  disabled={activityPage >= activity.data.pages}
                  onClick={() => setActivityPage((value) => value + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
