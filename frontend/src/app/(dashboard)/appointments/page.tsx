"use client";

import { FormEvent, useDeferredValue, useEffect, useState } from "react";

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
import { useI18n } from "@/features/i18n/i18n-context";
import { api, apiBlob } from "@/lib/api";
import {
  errorMessage,
  formatDateTime,
  humanize,
  toDateTimeLocal,
  toDateTimeLocalInTimezone,
} from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { localizedSystemText, type MessageId } from "@/lib/i18n";
import type {
  Appointment,
  AppointmentPage,
  AppointmentStatus,
  ContactPage,
} from "@/lib/types";

const STATUSES: AppointmentStatus[] = ["SCHEDULED", "COMPLETED", "CANCELLED", "NO_SHOW"];

interface AppointmentForm {
  contact_id: string;
  scheduled_at: string;
  timezone: string;
  notes: string;
}

function defaultTimezone(): string {
  if (typeof window === "undefined") return "UTC";
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

function emptyForm(): AppointmentForm {
  return {
    contact_id: "",
    scheduled_at: toDateTimeLocal(new Date(Date.now() + 60 * 60 * 1000)),
    timezone: defaultTimezone(),
    notes: "",
  };
}

type RowAction = "complete" | "cancel" | "no_show" | "rebook" | "delete";

const ACTION_LABELS: Record<RowAction, MessageId> = {
  complete: "Complete",
  cancel: "Cancel",
  no_show: "No-show",
  rebook: "Rebook",
  delete: "Delete",
};

const ACTION_NOTICES: Record<RowAction, MessageId> = {
  complete: "Appointment completed.",
  cancel: "Appointment cancelled.",
  no_show: "Appointment marked as no-show.",
  rebook: "Appointment rebooked.",
  delete: "Appointment deleted.",
};

const ACTION_TARGET: Record<RowAction, AppointmentStatus | null> = {
  complete: "COMPLETED",
  cancel: "CANCELLED",
  no_show: "NO_SHOW",
  rebook: "SCHEDULED",
  delete: null,
};

export default function AppointmentsPage() {
  const { locale, t } = useI18n();
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [statusFilter, setStatusFilter] = useState<"" | AppointmentStatus>("");
  const [page, setPage] = useState(1);

  const appointments = useApi(
    () =>
      api<AppointmentPage>(
        `/crm/appointments?page=${page}&page_size=20&q=${encodeURIComponent(deferredSearch)}${
          statusFilter ? `&status=${statusFilter}` : ""
        }`
      ),
    [deferredSearch, statusFilter, page]
  );
  const contacts = useApi(() => api<ContactPage>("/crm/contacts?page_size=100"), []);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Appointment | null>(null);
  const [form, setForm] = useState<AppointmentForm>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState<{ id: string; action: RowAction } | null>(null);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; message: string } | null>(null);
  const [exporting, setExporting] = useState<"csv" | "json" | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const contactNames = new Map((contacts.data?.items ?? []).map((c) => [c.id, c.name]));

  const filtersActive = deferredSearch.length > 0 || statusFilter !== "";

  useEffect(() => {
    if (appointments.data && appointments.data.items.length === 0 && page > 1) {
      setPage((value) => value - 1);
    }
  }, [appointments.data, page]);

  function openCreate() {
    setEditing(null);
    setForm(emptyForm());
    setFormError(null);
    setModalOpen(true);
  }

  function openEdit(appointment: Appointment) {
    setEditing(appointment);
    setForm({
      contact_id: appointment.contact_id,
      scheduled_at: toDateTimeLocalInTimezone(
        new Date(appointment.scheduled_at),
        appointment.timezone
      ),
      timezone: appointment.timezone,
      notes: appointment.notes ?? "",
    });
    setFormError(null);
    setModalOpen(true);
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      if (editing) {
        await api(`/crm/appointments/${editing.id}`, {
          method: "PATCH",
          json: {
            scheduled_at: form.scheduled_at,
            timezone: form.timezone,
            notes: form.notes || null,
          },
        });
      } else {
        await api(`/crm/contacts/${form.contact_id}/appointments`, {
          method: "POST",
          json: {
            scheduled_at: form.scheduled_at,
            timezone: form.timezone,
            notes: form.notes || null,
          },
        });
      }
      setModalOpen(false);
      setNotice({
        tone: "success",
        message: editing ? t("Appointment updated.") : t("Appointment scheduled."),
      });
      await appointments.reload();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function act(appointment: Appointment, action: RowAction) {
    if (action === "delete") {
      if (!window.confirm(t("Delete this appointment?"))) return;
    }
    setBusy({ id: appointment.id, action });
    setNotice(null);
    try {
      if (action === "delete") {
        await api(`/crm/appointments/${appointment.id}`, { method: "DELETE" });
      } else {
        const target = ACTION_TARGET[action];
        await api(`/crm/appointments/${appointment.id}/status`, {
          method: "POST",
          json: { status: target },
        });
      }
      setNotice({ tone: "success", message: t(ACTION_NOTICES[action]) });
      await appointments.reload();
    } catch (err) {
      setNotice({ tone: "error", message: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  }

  async function download(format: "csv" | "json") {
    setExporting(format);
    setExportError(null);
    try {
      const blob = await apiBlob(`/crm/appointments/export?format=${format}`);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `grupora-appointments.${format}`;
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

  const data = appointments.data;

  function rowActions(appointment: Appointment): RowAction[] {
    if (appointment.status === "SCHEDULED") return ["complete", "cancel", "no_show", "delete"];
    if (appointment.status === "CANCELLED" || appointment.status === "NO_SHOW") {
      return ["rebook", "delete"];
    }
    return ["delete"];
  }

  return (
    <div className="stack">
      <PageHeader
        title={t("Appointments")}
        subtitle={t("Meetings booked with your contacts, stored in UTC and shown in their timezone.")}
        actions={
          <>
            <Button
              variant="secondary"
              loading={exporting === "csv"}
              onClick={() => download("csv")}
            >
              {t("Export CSV")}
            </Button>
            <Button
              variant="secondary"
              loading={exporting === "json"}
              onClick={() => download("json")}
            >
              {t("Export JSON")}
            </Button>
            <Button onClick={openCreate}>{t("New appointment")}</Button>
          </>
        }
      />

      <div className="toolbar">
        <Input
          placeholder={t("Search by contact name or email…")}
          aria-label={t("Search appointments")}
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setPage(1);
          }}
          style={{ minWidth: 260 }}
        />
        <Select
          aria-label={t("Filter appointments by status")}
          value={statusFilter}
          onChange={(event) => {
            setStatusFilter(event.target.value as "" | AppointmentStatus);
            setPage(1);
          }}
        >
          <option value="">{t("All statuses")}</option>
          {STATUSES.map((status) => (
            <option key={status} value={status}>
              {localizedSystemText(locale, humanize(status))}
            </option>
          ))}
        </Select>
      </div>

      {appointments.error ? <ErrorBox message={appointments.error} /> : null}
      {exportError ? (
        <Notice tone="error" onClose={() => setExportError(null)}>
          {exportError}
        </Notice>
      ) : null}
      {notice ? (
        <Notice tone={notice.tone} onClose={() => setNotice(null)}>
          {notice.message}
        </Notice>
      ) : null}

      <Card busy={appointments.loading && Boolean(data)}>
        {appointments.loading && !data ? (
          <Spinner label={t("Loading appointments…")} />
        ) : !data || data.items.length === 0 ? (
          filtersActive ? (
            <EmptyState
              title={t("No appointments match your filters")}
              hint={t("Try a different search or status.")}
              action={
                <Button
                  variant="secondary"
                  onClick={() => {
                    setSearch("");
                    setStatusFilter("");
                    setPage(1);
                  }}
                >
                  {t("Clear filters")}
                </Button>
              }
            />
          ) : (
            <EmptyState
              title={t("No appointments yet")}
              hint={t("Book a meeting with one of your contacts.")}
              action={<Button onClick={openCreate}>{t("Schedule an appointment")}</Button>}
            />
          )
        ) : (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>{t("Contact")}</th>
                    <th>{t("Scheduled")}</th>
                    <th>{t("Timezone")}</th>
                    <th>{t("Status")}</th>
                    <th style={{ textAlign: "right" }}>{t("Actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((appointment) => {
                    const rowBusy = busy?.id === appointment.id;
                    return (
                      <tr key={appointment.id}>
                        <td>
                          <strong>
                            {contactNames.get(appointment.contact_id) ??
                              appointment.contact_id.slice(0, 8)}
                          </strong>
                          {appointment.notes ? (
                            <div className="muted" style={{ fontSize: "0.78rem", maxWidth: 300 }}>
                              {appointment.notes}
                            </div>
                          ) : null}
                        </td>
                        <td>
                          {formatDateTime(appointment.scheduled_at, appointment.timezone, locale)}
                        </td>
                        <td className="muted">{appointment.timezone}</td>
                        <td>
                          <StatusBadge status={appointment.status} />
                        </td>
                        <td>
                          <div className="row gap" style={{ justifyContent: "flex-end" }}>
                            <Button variant="ghost" small onClick={() => openEdit(appointment)}>
                              {t("Edit")}
                            </Button>
                            {rowActions(appointment).map((action) =>
                              action === "delete" ? (
                                <Button
                                  key={action}
                                  variant="danger"
                                  small
                                  loading={rowBusy && busy?.action === action}
                                  disabled={rowBusy && busy?.action !== action}
                                  onClick={() => act(appointment, action)}
                                >
                                  {t("Delete")}
                                </Button>
                              ) : (
                                <Button
                                  key={action}
                                  variant="secondary"
                                  small
                                  loading={rowBusy && busy?.action === action}
                                  disabled={rowBusy && busy?.action !== action}
                                  onClick={() => act(appointment, action)}
                                >
                                  {t(ACTION_LABELS[action])}
                                </Button>
                              )
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination
              page={data.page}
              pages={data.pages}
              total={data.total}
              label={data.total === 1 ? t("appointment") : t("appointments")}
              onPage={setPage}
            />
          </>
        )}
      </Card>

      <Modal
        open={modalOpen}
        title={editing ? t("Reschedule appointment") : t("New appointment")}
        onClose={() => setModalOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              {t("Cancel")}
            </Button>
            <Button type="submit" form="appointment-form" loading={saving}>
              {editing ? t("Save changes") : t("Schedule")}
            </Button>
          </>
        }
      >
        <form id="appointment-form" className="form-grid" onSubmit={onSubmit}>
          <Field label={t("Contact")}>
            <Select
              required
              aria-label={t("Contact")}
              value={form.contact_id}
              disabled={Boolean(editing)}
              onChange={(event) => setForm({ ...form, contact_id: event.target.value })}
            >
              <option value="">{t("Select a contact…")}</option>
              {(contacts.data?.items ?? []).map((contact) => (
                <option key={contact.id} value={contact.id}>
                  {contact.name}
                </option>
              ))}
            </Select>
          </Field>
          <div className="form-grid-2">
            <Field label={t("Date and time")} hint={t("Local time in the timezone below.")}>
              <Input
                required
                type="datetime-local"
                value={form.scheduled_at}
                onChange={(event) => setForm({ ...form, scheduled_at: event.target.value })}
              />
            </Field>
            <Field
              label={t("Timezone")}
              hint={t("IANA name, e.g. America/Argentina/Buenos_Aires")}
            >
              <Input
                required
                value={form.timezone}
                onChange={(event) => setForm({ ...form, timezone: event.target.value })}
              />
            </Field>
          </div>
          <Field label={t("Notes")}>
            <Textarea
              style={{ minHeight: 70 }}
              value={form.notes}
              onChange={(event) => setForm({ ...form, notes: event.target.value })}
            />
          </Field>
          {formError ? <ErrorBox message={formError} /> : null}
        </form>
      </Modal>
    </div>
  );
}
