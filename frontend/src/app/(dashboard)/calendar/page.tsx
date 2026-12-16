"use client";

import { useMemo, useState } from "react";

import { StatusBadge } from "@/components/status-badge";
import { Button, Card, ErrorBox, PageHeader, Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import { formatDateTime, humanize } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { CalendarResponse } from "@/lib/types";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function monthBounds(cursor: Date): { from: Date; to: Date } {
  const from = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const to = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0, 23, 59, 59);
  return { from, to };
}

function buildGrid(cursor: Date): Date[] {
  const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const offset = (first.getDay() + 6) % 7; // Monday start
  const start = new Date(first);
  start.setDate(first.getDate() - offset);
  return Array.from({ length: 42 }, (_, index) => {
    const day = new Date(start);
    day.setDate(start.getDate() + index);
    return day;
  });
}

function dayKey(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

export default function CalendarPage() {
  const [cursor, setCursor] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });

  const { from, to } = monthBounds(cursor);
  const { data, error, loading } = useApi(
    () =>
      api<CalendarResponse>(
        `/campaigns/calendar?from=${encodeURIComponent(
          from.toISOString()
        )}&to=${encodeURIComponent(to.toISOString())}`
      ),
    [cursor.getFullYear(), cursor.getMonth()]
  );

  const byDay = useMemo(() => {
    const map = new Map<string, CalendarResponse["entries"]>();
    for (const entry of [...(data?.entries ?? [])].sort(
      (a, b) => new Date(a.scheduled_at).getTime() - new Date(b.scheduled_at).getTime()
    )) {
      const key = dayKey(new Date(entry.scheduled_at));
      map.set(key, [...(map.get(key) ?? []), entry]);
    }
    return map;
  }, [data]);

  const grid = useMemo(() => buildGrid(cursor), [cursor]);
  const today = new Date();
  const monthLabel = cursor.toLocaleDateString(undefined, { month: "long", year: "numeric" });

  return (
    <div className="stack">
      <PageHeader
        title="Calendar"
        subtitle="Scheduled campaigns by day, in your local timezone."
        actions={
          <div className="row gap">
            <Button
              variant="secondary"
              aria-label="Previous month"
              onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))}
            >
              ←
            </Button>
            <Button
              variant="secondary"
              onClick={() => setCursor(new Date(today.getFullYear(), today.getMonth(), 1))}
              disabled={
                cursor.getFullYear() === today.getFullYear() &&
                cursor.getMonth() === today.getMonth()
              }
            >
              Today
            </Button>
            <Button
              variant="secondary"
              aria-label="Next month"
              onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))}
            >
              →
            </Button>
          </div>
        }
      />

      {error ? <ErrorBox message={error} /> : null}

      <Card title={monthLabel} busy={loading && Boolean(data)}>
        {loading && !data ? (
          <Spinner label="Loading calendar…" />
        ) : (
          <div className="calendar-scroll">
            <div className="calendar-grid">
              {WEEKDAYS.map((day) => (
                <div key={day} className="calendar-head">
                  {day}
                </div>
              ))}
              {grid.map((day) => {
                const entries = byDay.get(dayKey(day)) ?? [];
                const outside = day.getMonth() !== cursor.getMonth();
                const isToday = dayKey(day) === dayKey(today);
                return (
                  <div
                    key={day.toISOString()}
                    className={`calendar-day${outside ? " outside" : ""}${
                      isToday ? " today" : ""
                    }`}
                    aria-current={isToday ? "date" : undefined}
                  >
                    <span className="calendar-date">{day.getDate()}</span>
                    {entries.map((entry) => (
                      <span
                        key={entry.id}
                        className="calendar-chip"
                        title={`${entry.name} · ${formatDateTime(
                          entry.scheduled_at
                        )} · ${humanize(entry.status)}`}
                      >
                        <time dateTime={entry.scheduled_at}>
                          {new Date(entry.scheduled_at).toLocaleTimeString(undefined, {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </time>{" "}
                        {entry.name}
                      </span>
                    ))}
                  </div>
                );
              })}
            </div>
            {data && data.entries.length === 0 ? (
              <p className="muted" style={{ marginTop: 12, fontSize: "0.86rem" }}>
                No campaigns scheduled this month.
              </p>
            ) : null}
          </div>
        )}
      </Card>

      {data && data.entries.length > 0 ? (
        <Card title="This month">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Campaign</th>
                  <th>Scheduled</th>
                  <th>Status</th>
                  <th>Destinations</th>
                </tr>
              </thead>
              <tbody>
                {data.entries.map((entry) => (
                  <tr key={entry.id}>
                    <td>{entry.name}</td>
                    <td>{formatDateTime(entry.scheduled_at)}</td>
                    <td>
                      <StatusBadge status={entry.status} />
                    </td>
                    <td>{entry.target_count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}
    </div>
  );
}
