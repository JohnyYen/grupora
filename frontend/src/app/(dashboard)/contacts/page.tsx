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
  StatCard,
  Textarea,
} from "@/components/ui";
import { useI18n } from "@/features/i18n/i18n-context";
import { api, apiBlob } from "@/lib/api";
import { errorMessage, humanize } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { localizedSystemText } from "@/lib/i18n";
import type {
  CampaignPage,
  Contact,
  ContactPage,
  ContactSource,
  ContactStatus,
  CrmMetrics,
  GroupPage,
  PostPage,
} from "@/lib/types";

const STATUSES: ContactStatus[] = [
  "NEW",
  "CONTACTED",
  "QUALIFIED",
  "APPOINTMENT_SCHEDULED",
  "CONVERTED",
  "LOST",
];
const SOURCES: ContactSource[] = ["MANUAL", "FORM", "IMPORT", "META_LEAD_FORM", "OTHER"];

interface ContactForm {
  name: string;
  email: string;
  phone: string;
  source: ContactSource;
  status: ContactStatus;
  campaign_id: string;
  group_id: string;
  post_id: string;
  notes: string;
  tags: string;
}

const EMPTY_FORM: ContactForm = {
  name: "",
  email: "",
  phone: "",
  source: "MANUAL",
  status: "NEW",
  campaign_id: "",
  group_id: "",
  post_id: "",
  notes: "",
  tags: "",
};

function percent(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

export default function ContactsPage() {
  const { locale, t } = useI18n();
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [statusFilter, setStatusFilter] = useState<"" | ContactStatus>("");
  const [sourceFilter, setSourceFilter] = useState<"" | ContactSource>("");
  const [page, setPage] = useState(1);

  const contacts = useApi(
    () =>
      api<ContactPage>(
        `/crm/contacts?page=${page}&page_size=20&q=${encodeURIComponent(deferredSearch)}${
          statusFilter ? `&status=${statusFilter}` : ""
        }${sourceFilter ? `&source=${sourceFilter}` : ""}`
      ),
    [deferredSearch, statusFilter, sourceFilter, page]
  );
  const metrics = useApi(() => api<CrmMetrics>("/crm/metrics"), []);
  const groups = useApi(() => api<GroupPage>("/groups?page_size=100"), []);
  const campaigns = useApi(() => api<CampaignPage>("/campaigns?page_size=100"), []);
  const posts = useApi(() => api<PostPage>("/posts?page_size=100"), []);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Contact | null>(null);
  const [form, setForm] = useState<ContactForm>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; message: string } | null>(null);
  const [exporting, setExporting] = useState<"csv" | "json" | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const filtersActive = deferredSearch.length > 0 || statusFilter !== "" || sourceFilter !== "";

  useEffect(() => {
    if (contacts.data && contacts.data.items.length === 0 && page > 1) {
      setPage((value) => value - 1);
    }
  }, [contacts.data, page]);

  async function refreshAll() {
    await Promise.all([contacts.reload(), metrics.reload()]);
  }

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setModalOpen(true);
  }

  function openEdit(contact: Contact) {
    setEditing(contact);
    setForm({
      name: contact.name,
      email: contact.email ?? "",
      phone: contact.phone ?? "",
      source: contact.source,
      status: contact.status,
      campaign_id: contact.campaign_id ?? "",
      group_id: contact.group_id ?? "",
      post_id: contact.post_id ?? "",
      notes: contact.notes ?? "",
      tags: contact.tags.join(", "),
    });
    setFormError(null);
    setModalOpen(true);
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setFormError(null);
    const payload = {
      name: form.name,
      email: form.email || null,
      phone: form.phone || null,
      source: form.source,
      status: form.status,
      campaign_id: form.campaign_id || null,
      group_id: form.group_id || null,
      post_id: form.post_id || null,
      notes: form.notes || null,
      tags: form.tags
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean),
    };
    try {
      if (editing) {
        await api(`/crm/contacts/${editing.id}`, { method: "PATCH", json: payload });
      } else {
        await api("/crm/contacts", { method: "POST", json: payload });
      }
      setModalOpen(false);
      setNotice({
        tone: "success",
        message: editing ? t("Contact updated.") : t("Contact created."),
      });
      await refreshAll();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function remove(contact: Contact) {
    if (
      !window.confirm(
        t('Delete contact "{name}" and its appointments?', { name: contact.name })
      )
    ) {
      return;
    }
    setBusyId(contact.id);
    setNotice(null);
    try {
      await api(`/crm/contacts/${contact.id}`, { method: "DELETE" });
      setNotice({ tone: "success", message: t("Contact deleted.") });
      await refreshAll();
    } catch (err) {
      setNotice({ tone: "error", message: errorMessage(err) });
    } finally {
      setBusyId(null);
    }
  }

  async function download(format: "csv" | "json") {
    setExporting(format);
    setExportError(null);
    try {
      const blob = await apiBlob(`/crm/contacts/export?format=${format}`);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `grupora-contacts.${format}`;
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

  const data = contacts.data;

  return (
    <div className="stack">
      <PageHeader
        title={t("Contacts")}
        subtitle={t("Leads and contacts generated by your publications, with their origin.")}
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
            <Button onClick={openCreate}>{t("New contact")}</Button>
          </>
        }
      />

      {metrics.data ? (
        <div className="stats-grid">
          <StatCard label={t("Contacts")} value={metrics.data.contacts_total} hint={t("all time")} />
          <StatCard
            label={t("New leads")}
            value={metrics.data.contacts_new}
            tone="info"
            hint={t("not contacted yet")}
          />
          <StatCard
            label={t("Appointments")}
            value={metrics.data.appointments_scheduled}
            tone="warning"
            hint={t("scheduled")}
          />
          <StatCard
            label={t("Conversion")}
            value={percent(metrics.data.conversion_rate)}
            tone="success"
            hint={t("{count} converted", { count: metrics.data.contacts_converted })}
          />
        </div>
      ) : null}

      {metrics.data && (metrics.data.by_source.length > 0 || metrics.data.by_campaign.length > 0) ? (
        <div className="grid-2">
          <Card title={t("Conversion by source")}>
            {metrics.data.by_source.length === 0 ? (
              <EmptyState title={t("No contacts yet")} />
            ) : (
              metrics.data.by_source.map((item) => (
                <div key={item.source} className="list-row">
                  <span>{localizedSystemText(locale, humanize(item.source))}</span>
                  <span className="muted">
                    {item.converted}/{item.total} · {percent(item.conversion_rate)}
                  </span>
                </div>
              ))
            )}
          </Card>
          <Card title={t("Conversion by campaign")}>
            {metrics.data.by_campaign.length === 0 ? (
              <EmptyState title={t("No contacts yet")} />
            ) : (
              metrics.data.by_campaign.map((item) => (
                <div key={item.campaign_id ?? "none"} className="list-row">
                  <span>{item.campaign_name}</span>
                  <span className="muted">
                    {item.converted}/{item.total} · {percent(item.conversion_rate)}
                  </span>
                </div>
              ))
            )}
          </Card>
        </div>
      ) : null}

      <div className="toolbar">
        <Input
          placeholder={t("Search by name, email or phone…")}
          aria-label={t("Search contacts")}
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setPage(1);
          }}
          style={{ minWidth: 260 }}
        />
        <Select
          aria-label={t("Filter contacts by status")}
          value={statusFilter}
          onChange={(event) => {
            setStatusFilter(event.target.value as "" | ContactStatus);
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
        <Select
          aria-label={t("Filter contacts by source")}
          value={sourceFilter}
          onChange={(event) => {
            setSourceFilter(event.target.value as "" | ContactSource);
            setPage(1);
          }}
        >
          <option value="">{t("All sources")}</option>
          {SOURCES.map((source) => (
            <option key={source} value={source}>
              {localizedSystemText(locale, humanize(source))}
            </option>
          ))}
        </Select>
      </div>

      {contacts.error ? <ErrorBox message={contacts.error} /> : null}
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

      <Card busy={contacts.loading && Boolean(data)}>
        {contacts.loading && !data ? (
          <Spinner label={t("Loading contacts…")} />
        ) : !data || data.items.length === 0 ? (
          filtersActive ? (
            <EmptyState
              title={t("No contacts match your filters")}
              hint={t("Try a different search term, status or source.")}
              action={
                <Button
                  variant="secondary"
                  onClick={() => {
                    setSearch("");
                    setStatusFilter("");
                    setSourceFilter("");
                    setPage(1);
                  }}
                >
                  {t("Clear filters")}
                </Button>
              }
            />
          ) : (
            <EmptyState
              title={t("No contacts yet")}
              hint={t("Record the people who respond to your publications.")}
              action={<Button onClick={openCreate}>{t("Add your first contact")}</Button>}
            />
          )
        ) : (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>{t("Name")}</th>
                    <th>{t("Source")}</th>
                    <th>{t("Origin")}</th>
                    <th>{t("Status")}</th>
                    <th style={{ textAlign: "right" }}>{t("Actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((contact) => (
                    <tr key={contact.id}>
                      <td>
                        <strong>{contact.name}</strong>
                        <div className="muted" style={{ fontSize: "0.78rem" }}>
                          {contact.email ?? contact.phone ?? t("No contact details")}
                        </div>
                        {contact.tags.length > 0 ? (
                          <div>
                            {contact.tags.map((tag) => (
                              <span key={tag} className="tag">
                                {tag}
                              </span>
                            ))}
                          </div>
                        ) : null}
                      </td>
                      <td>{localizedSystemText(locale, humanize(contact.source))}</td>
                      <td className="muted" style={{ fontSize: "0.82rem" }}>
                        {contact.source_snapshot.campaign_name ??
                          contact.source_snapshot.group_name ??
                          contact.source_snapshot.post_title ??
                          t("Direct")}
                      </td>
                      <td>
                        <StatusBadge status={contact.status} />
                      </td>
                      <td>
                        <div className="row gap" style={{ justifyContent: "flex-end" }}>
                          <Button variant="ghost" small onClick={() => openEdit(contact)}>
                            {t("Edit")}
                          </Button>
                          <Button
                            variant="danger"
                            small
                            loading={busyId === contact.id}
                            disabled={busyId !== null && busyId !== contact.id}
                            onClick={() => remove(contact)}
                          >
                            {t("Delete")}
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
              label={data.total === 1 ? t("contact") : t("contacts")}
              onPage={setPage}
            />
          </>
        )}
      </Card>

      <Modal
        open={modalOpen}
        wide
        title={editing ? t("Edit contact") : t("New contact")}
        onClose={() => setModalOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              {t("Cancel")}
            </Button>
            <Button type="submit" form="contact-form" loading={saving}>
              {editing ? t("Save changes") : t("Create contact")}
            </Button>
          </>
        }
      >
        <form id="contact-form" className="form-grid" onSubmit={onSubmit}>
          <div className="form-grid-2">
            <Field label={t("Name")}>
              <Input
                required
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
              />
            </Field>
            <Field label={t("Status")}>
              <Select
                aria-label={t("Status")}
                value={form.status}
                onChange={(event) =>
                  setForm({ ...form, status: event.target.value as ContactStatus })
                }
              >
                {STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {localizedSystemText(locale, humanize(status))}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="form-grid-2">
            <Field label={t("Email")}>
              <Input
                type="email"
                value={form.email}
                onChange={(event) => setForm({ ...form, email: event.target.value })}
              />
            </Field>
            <Field label={t("Phone")}>
              <Input
                value={form.phone}
                onChange={(event) => setForm({ ...form, phone: event.target.value })}
              />
            </Field>
          </div>
          <div className="form-grid-2">
            <Field label={t("Source")} hint={t("Where the contact came from.")}>
              <Select
                aria-label={t("Source")}
                value={form.source}
                onChange={(event) =>
                  setForm({ ...form, source: event.target.value as ContactSource })
                }
              >
                {SOURCES.map((source) => (
                  <option key={source} value={source}>
                    {localizedSystemText(locale, humanize(source))}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("Tags")} hint={t("Comma separated.")}>
              <Input
                value={form.tags}
                onChange={(event) => setForm({ ...form, tags: event.target.value })}
              />
            </Field>
          </div>
          <div className="form-grid-2">
            <Field label={t("Campaign")} hint={t("Source attribution.")}>
              <Select
                aria-label={t("Campaign")}
                value={form.campaign_id}
                onChange={(event) => setForm({ ...form, campaign_id: event.target.value })}
              >
                <option value="">{t("No campaign")}</option>
                {(campaigns.data?.items ?? []).map((campaign) => (
                  <option key={campaign.id} value={campaign.id}>
                    {campaign.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("Group / Page")} hint={t("Source attribution.")}>
              <Select
                aria-label={t("Group / Page")}
                value={form.group_id}
                onChange={(event) => setForm({ ...form, group_id: event.target.value })}
              >
                <option value="">{t("No group")}</option>
                {(groups.data?.items ?? []).map((group) => (
                  <option key={group.id} value={group.id}>
                    {group.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label={t("Post")} hint={t("Source attribution.")}>
            <Select
              aria-label={t("Post")}
              value={form.post_id}
              onChange={(event) => setForm({ ...form, post_id: event.target.value })}
            >
              <option value="">{t("No post")}</option>
              {(posts.data?.items ?? []).map((post) => (
                <option key={post.id} value={post.id}>
                  {post.title}
                </option>
              ))}
            </Select>
          </Field>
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
