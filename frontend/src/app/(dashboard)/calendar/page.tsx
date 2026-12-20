"use client";

import { useEffect, useMemo, useState } from "react";

import { StatusBadge } from "@/components/status-badge";
import { Button, Card, ErrorBox, PageHeader, Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import { formatDateTime, humanize, zonedDateParts } from "@/lib/format";
import { useI18n } from "@/features/i18n/i18n-context";
import { localizedSystemText } from "@/lib/i18n";
import { useApi } from "@/lib/hooks";
import type { CalendarResponse, Settings } from "@/lib/types";

type CalendarView = "month" | "week" | "day";

function dateOnly(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month, day));
}

function addDays(date: Date, amount: number): Date {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + amount);
  return result;
}

function dateKey(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(
    date.getUTCDate()
  ).padStart(2, "0")}`;
}

function dateInTimezone(date: Date, timeZone: string): Date {
  const parts = zonedDateParts(date, timeZone);
  return dateOnly(parts.year, parts.month - 1, parts.day);
}

function startOfWeek(date: Date): Date {
  const mondayOffset = (date.getUTCDay() + 6) % 7;
  return addDays(date, -mondayOffset);
}

function visibleDays(cursor: Date, view: CalendarView): Date[] {
  if (view === "day") return [cursor];
  if (view === "week") {
    const start = startOfWeek(cursor);
    return Array.from({ length: 7 }, (_, index) => addDays(start, index));
  }
  const first = dateOnly(cursor.getUTCFullYear(), cursor.getUTCMonth(), 1);
  const start = startOfWeek(first);
  return Array.from({ length: 42 }, (_, index) => addDays(start, index));
}

function viewLabel(cursor: Date, view: CalendarView, locale: string): string {
  if (view === "month") {
    return cursor.toLocaleDateString(locale, {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    });
  }
  if (view === "day") {
    return cursor.toLocaleDateString(locale, {
      dateStyle: "full",
      timeZone: "UTC",
    });
  }
  const start = startOfWeek(cursor);
  const end = addDays(start, 6);
  const options: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", timeZone: "UTC" };
  return `${start.toLocaleDateString(locale, options)} – ${end.toLocaleDateString(locale, {
    ...options,
    year: "numeric",
  })}`;
}

export default function CalendarPage() {
  const { locale, t } = useI18n();
  const settings = useApi(() => api<Settings>("/settings"), []);
  const timezone = settings.data?.timezone ?? "UTC";
  const [view, setView] = useState<CalendarView>("month");
  const [cursor, setCursor] = useState(() => {
    const now = new Date();
    const parts = zonedDateParts(now, Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
    return dateOnly(parts.year, parts.month - 1, 1);
  });

  useEffect(() => {
    if (!settings.data) return;
    const today = dateInTimezone(new Date(), settings.data.timezone);
    setCursor(dateOnly(today.getUTCFullYear(), today.getUTCMonth(), 1));
  }, [settings.data]);

  const days = useMemo(() => visibleDays(cursor, view), [cursor, view]);
  const visibleStart = days[0];
  const visibleEnd = addDays(days[days.length - 1], 1);
  const from = new Date(visibleStart.getTime() - 2 * 24 * 60 * 60 * 1000);
  const to = new Date(visibleEnd.getTime() + 2 * 24 * 60 * 60 * 1000);

  const { data, error, loading } = useApi(
    () =>
      api<CalendarResponse>(
        `/campaigns/calendar?from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(
          to.toISOString()
        )}`
      ),
    [dateKey(visibleStart), dateKey(visibleEnd), timezone]
  );

  const byDay = useMemo(() => {
    const map = new Map<string, CalendarResponse["entries"]>();
    for (const entry of [...(data?.entries ?? [])].sort(
      (a, b) => new Date(a.scheduled_at).getTime() - new Date(b.scheduled_at).getTime()
    )) {
      const parts = zonedDateParts(new Date(entry.scheduled_at), timezone);
      const key = dateKey(dateOnly(parts.year, parts.month - 1, parts.day));
      map.set(key, [...(map.get(key) ?? []), entry]);
    }
    return map;
  }, [data, timezone]);

  const today = dateInTimezone(new Date(), timezone);
  const label = viewLabel(cursor, view, locale);
  const localizedView = t(view === "day" ? "Day" : view === "week" ? "Week" : "Month");
  const selectedStart =
    view === "month"
      ? dateOnly(cursor.getUTCFullYear(), cursor.getUTCMonth(), 1)
      : days[0];
  const selectedEnd =
    view === "month"
      ? dateOnly(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 0)
      : days[days.length - 1];

  function navigate(direction: -1 | 1) {
    if (view === "month") {
      setCursor(dateOnly(cursor.getUTCFullYear(), cursor.getUTCMonth() + direction, 1));
    } else {
      setCursor(addDays(cursor, direction * (view === "week" ? 7 : 1)));
    }
  }

  function goToday() {
    const current = dateInTimezone(new Date(), timezone);
    setCursor(
      view === "month"
        ? dateOnly(current.getUTCFullYear(), current.getUTCMonth(), 1)
        : current
    );
  }

  return (
    <div className="stack">
      <PageHeader
        title="Calendar"
        subtitle={t("Scheduled campaigns in {timezone}.", { timezone })}
        actions={
          <div className="row gap wrap">
            <div className="row gap" aria-label={t("Calendar view")}>
              {(["day", "week", "month"] as const).map((option) => (
                <Button
                  key={option}
                  variant={view === option ? "primary" : "secondary"}
                  aria-pressed={view === option}
                  onClick={() => setView(option)}
                >
                  {t(option === "day" ? "Day" : option === "week" ? "Week" : "Month")}
                </Button>
              ))}
            </div>
            <div className="row gap">
              <Button variant="secondary" aria-label={t("Previous {view}", { view: localizedView })} onClick={() => navigate(-1)}>
                ←
              </Button>
              <Button variant="secondary" onClick={goToday}>
                Today
              </Button>
              <Button variant="secondary" aria-label={t("Next {view}", { view: localizedView })} onClick={() => navigate(1)}>
                →
              </Button>
            </div>
          </div>
        }
      />

      {settings.error ? <ErrorBox message={settings.error} /> : null}
      {error ? <ErrorBox message={error} /> : null}

      <Card title={label} busy={loading && Boolean(data)}>
        {loading && !data ? (
          <Spinner label="Loading calendar…" />
        ) : (
          <div className="calendar-scroll">
            <div
              className="calendar-grid"
              style={{
                gridTemplateColumns: `repeat(${view === "day" ? 1 : 7}, minmax(0, 1fr))`,
                minWidth: view === "day" ? 0 : undefined,
              }}
            >
              {view !== "day"
                ? (view === "month" ? Array.from({ length: 7 }, (_, index) => {
                    const monday = dateOnly(2024, 0, 1);
                    return addDays(monday, index).toLocaleDateString(locale, {
                      weekday: "short",
                      timeZone: "UTC",
                    });
                  }) : days.map((day) =>
                    day.toLocaleDateString(locale, {
                      weekday: "short",
                      month: "short",
                      day: "numeric",
                      timeZone: "UTC",
                    })
                  )).map((day, index) => (
                    <div key={`${day}-${index}`} className="calendar-head">
                      {day}
                    </div>
                  ))
                : null}
              {days.map((day) => {
                const entries = byDay.get(dateKey(day)) ?? [];
                const outside = view === "month" && day.getUTCMonth() !== cursor.getUTCMonth();
                const isToday = dateKey(day) === dateKey(today);
                return (
                  <div
                    key={dateKey(day)}
                    className={`calendar-day${outside ? " outside" : ""}${isToday ? " today" : ""}`}
                    aria-current={isToday ? "date" : undefined}
                    style={view === "day" ? { minHeight: 300 } : undefined}
                  >
                    <span className="calendar-date">
                      {view === "day"
                        ? day.toLocaleDateString(locale, {
                            dateStyle: "full",
                            timeZone: "UTC",
                          })
                        : new Intl.NumberFormat(locale).format(day.getUTCDate())}
                    </span>
                    {entries.map((entry) => (
                      <span
                        key={entry.id}
                        className="calendar-chip"
                        title={`${entry.name} · ${formatDateTime(entry.scheduled_at, timezone, locale)} · ${localizedSystemText(locale, humanize(entry.status))}`}
                      >
                        <time dateTime={entry.scheduled_at}>
                          {new Date(entry.scheduled_at).toLocaleTimeString(locale, {
                            timeZone: timezone,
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
            {data && days.every((day) => (byDay.get(dateKey(day)) ?? []).length === 0) ? (
              <p className="muted" style={{ marginTop: 12, fontSize: "0.86rem" }}>
                {t("No campaigns scheduled in this {view}.", { view: localizedView })}
              </p>
            ) : null}
          </div>
        )}
      </Card>

      {data && days.some((day) => (byDay.get(dateKey(day)) ?? []).length > 0) ? (
        <Card title={t("Campaigns · {view}", { view: localizedView })}>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>{t("Campaign")}</th>
                  <th>{t("Scheduled ({timezone})", { timezone })}</th>
                  <th>{t("Status")}</th>
                  <th>{t("Destinations")}</th>
                </tr>
              </thead>
              <tbody>
                {data.entries
                  .filter((entry) => {
                    const parts = zonedDateParts(new Date(entry.scheduled_at), timezone);
                    const key = dateKey(dateOnly(parts.year, parts.month - 1, parts.day));
                    return key >= dateKey(selectedStart) && key <= dateKey(selectedEnd);
                  })
                  .map((entry) => (
                    <tr key={entry.id}>
                      <td>{entry.name}</td>
                      <td>{formatDateTime(entry.scheduled_at, timezone, locale)}</td>
                      <td>
                        <StatusBadge status={entry.status} />
                      </td>
                      <td>{new Intl.NumberFormat(locale).format(entry.target_count)}</td>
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
