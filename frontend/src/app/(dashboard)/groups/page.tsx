"use client";

import { FormEvent, useDeferredValue, useEffect, useState } from "react";

import { StatusBadge } from "@/components/status-badge";
import {
  Button,
  Card,
  ConfirmDialog,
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
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/format";
import { useI18n } from "@/features/i18n/i18n-context";
import { localizedSystemText } from "@/lib/i18n";
import { useApi } from "@/lib/hooks";
import type { Group, GroupPage, GroupStatus, TargetKind } from "@/lib/types";

interface GroupForm {
  name: string;
  url: string;
  description: string;
  notes: string;
  categories: string;
  target_kind: TargetKind;
}

const EMPTY_FORM: GroupForm = {
  name: "",
  url: "",
  description: "",
  notes: "",
  categories: "",
  target_kind: "GROUP",
};

type RowAction = "toggle" | "delete";

interface RowBusy {
  id: string;
  action: RowAction;
}

interface PageNotice {
  tone: "success" | "error";
  message: string;
}

export default function GroupsPage() {
  const { locale, t } = useI18n();
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [statusFilter, setStatusFilter] = useState<"" | GroupStatus>("");
  const [page, setPage] = useState(1);

  const { data, error, loading, reload } = useApi(
    () =>
      api<GroupPage>(
        `/groups?page=${page}&page_size=20&q=${encodeURIComponent(deferredSearch)}${
          statusFilter ? `&status=${statusFilter}` : ""
        }`
      ),
    [deferredSearch, statusFilter, page]
  );

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Group | null>(null);
  const [form, setForm] = useState<GroupForm>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState<RowBusy | null>(null);
  const [notice, setNotice] = useState<PageNotice | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState<Group | null>(null);

  const filtersActive = deferredSearch.length > 0 || statusFilter !== "";

  useEffect(() => {
    if (data && data.items.length === 0 && page > 1) setPage((value) => value - 1);
  }, [data, page]);

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setModalOpen(true);
  }

  function openEdit(group: Group) {
    setEditing(group);
    setForm({
      name: group.name,
      url: group.url,
      description: group.description ?? "",
      notes: group.notes ?? "",
      categories: group.categories.join(", "),
      target_kind: group.target_kind,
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
      url: form.url,
      description: form.description || null,
      notes: form.notes || null,
      categories: form.categories
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean),
      target_kind: form.target_kind,
    };
    try {
      if (editing) {
        await api(`/groups/${editing.id}`, { method: "PATCH", json: payload });
      } else {
        await api("/groups", { method: "POST", json: payload });
      }
      setModalOpen(false);
      setNotice({ tone: "success", message: t(editing ? "Group updated." : "Group registered.") });
      await reload();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function toggleStatus(group: Group) {
    setBusy({ id: group.id, action: "toggle" });
    setNotice(null);
    try {
      const action = group.status === "ACTIVE" ? "deactivate" : "activate";
      await api(`/groups/${group.id}/${action}`, { method: "POST" });
      setNotice({
        tone: "success",
        message: t(action === "activate" ? "Group activated." : "Group deactivated."),
      });
      await reload();
    } catch (err) {
      setNotice({ tone: "error", message: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  }

  async function remove(group: Group) {
    setBusy({ id: group.id, action: "delete" });
    setNotice(null);
    try {
      await api(`/groups/${group.id}`, { method: "DELETE" });
      setNotice({ tone: "success", message: t("Group deleted.") });
      await reload();
    } catch (err) {
      setNotice({ tone: "error", message: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="stack">
      <PageHeader
        title="Groups"
        subtitle="Destinations you publish to. URLs are normalized so the same group cannot be registered twice."
        actions={<Button onClick={openCreate}>New group</Button>}
      />

      <div className="toolbar">
        <Input
          placeholder={t("Search by name or URL…")}
          aria-label={t("Search groups")}
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setPage(1);
          }}
          style={{ minWidth: 260 }}
        />
        <Select
          aria-label={t("Filter groups by status")}
          value={statusFilter}
          onChange={(event) => {
            setStatusFilter(event.target.value as "" | GroupStatus);
            setPage(1);
          }}
        >
          <option value="">{t("All statuses")}</option>
          <option value="ACTIVE">{t("Active")}</option>
          <option value="INACTIVE">{t("Inactive")}</option>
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
          <Spinner label="Loading groups…" />
        ) : !data || data.items.length === 0 ? (
          filtersActive ? (
            <EmptyState
              title="No groups match your filters"
              hint="Try a different search term or status."
              action={
                <Button
                  variant="secondary"
                  onClick={() => {
                    setSearch("");
                    setStatusFilter("");
                    setPage(1);
                  }}
                >
                  Clear filters
                </Button>
              }
            />
          ) : (
            <EmptyState
              title="No groups yet"
              hint="Register the Facebook groups you publish to."
              action={<Button onClick={openCreate}>Register your first group</Button>}
            />
          )
        ) : (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>{t("Name")}</th>
                    <th>{t("URL")}</th>
                    <th>{t("Kind")}</th>
                    <th>{t("Tags")}</th>
                    <th>{t("Status")}</th>
                    <th style={{ textAlign: "right" }}>{t("Actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((group) => {
                    const rowBusy = busy?.id === group.id;
                    return (
                      <tr key={group.id}>
                        <td>
                          <strong>{group.name}</strong>
                          {group.description ? (
                            <div className="muted" style={{ fontSize: "0.78rem", maxWidth: 260 }}>
                              {group.description}
                            </div>
                          ) : null}
                        </td>
                        <td className="cell-error">
                          <a href={group.normalized_url} target="_blank" rel="noreferrer">
                            {group.normalized_url.replace("https://facebook.com", "")}
                          </a>
                        </td>
                        <td>{localizedSystemText(locale, group.target_kind === "GROUP" ? "Facebook Group" : "Facebook Page")}</td>
                        <td>
                          {group.categories.length === 0 ? (
                            <span className="muted">—</span>
                          ) : (
                            group.categories.map((tag) => (
                              <span key={tag} className="tag">
                                {tag}
                              </span>
                            ))
                          )}
                        </td>
                        <td>
                          <StatusBadge status={group.status} />
                        </td>
                        <td>
                          <div className="row gap" style={{ justifyContent: "flex-end" }}>
                            <Button
                              variant="ghost"
                              small
                              disabled={rowBusy}
                              onClick={() => openEdit(group)}
                            >
                              Edit
                            </Button>
                            <Button
                              variant="secondary"
                              small
                              loading={rowBusy && busy?.action === "toggle"}
                              disabled={rowBusy && busy?.action !== "toggle"}
                              onClick={() => toggleStatus(group)}
                            >
                              {group.status === "ACTIVE" ? "Deactivate" : "Activate"}
                            </Button>
                            <Button
                              variant="danger"
                              small
                              loading={rowBusy && busy?.action === "delete"}
                              disabled={rowBusy && busy?.action !== "delete"}
                              onClick={() => setConfirmingDelete(group)}
                            >
                              Delete
                            </Button>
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
              label={data.total === 1 ? t("group") : t("groups")}
              onPage={setPage}
            />
          </>
        )}
      </Card>

      <Modal
        open={modalOpen}
        title={editing ? "Edit group" : "Register group"}
        onClose={() => setModalOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="group-form" loading={saving}>
              {editing ? "Save changes" : "Register"}
            </Button>
          </>
        }
      >
        <form id="group-form" className="form-grid" onSubmit={onSubmit}>
          <Field label="Name">
            <Input
              required
              value={form.name}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
            />
          </Field>
          <Field
            label="Facebook URL"
            hint="https://www.facebook.com/groups/… Tracking parameters are removed automatically."
          >
            <Input
              required
              placeholder="https://www.facebook.com/groups/123456"
              value={form.url}
              onChange={(event) => setForm({ ...form, url: event.target.value })}
            />
          </Field>
          <Field label="Destination kind" hint="Groups use manual assist; pages can use the official Graph API.">
            <Select
              value={form.target_kind}
              onChange={(event) =>
                setForm({ ...form, target_kind: event.target.value as TargetKind })
              }
            >
              <option value="GROUP">{t("Facebook Group")}</option>
              <option value="PAGE">{t("Facebook Page")}</option>
            </Select>
          </Field>
          <Field label="Description">
            <Textarea
              style={{ minHeight: 70 }}
              value={form.description}
              onChange={(event) => setForm({ ...form, description: event.target.value })}
            />
          </Field>
          <Field label="Tags" hint="Comma separated, e.g. devs, jobs, local">
            <Input
              value={form.categories}
              onChange={(event) => setForm({ ...form, categories: event.target.value })}
            />
          </Field>
          <Field label="Notes">
            <Textarea
              style={{ minHeight: 60 }}
              value={form.notes}
              onChange={(event) => setForm({ ...form, notes: event.target.value })}
            />
          </Field>
          {formError ? <ErrorBox message={formError} /> : null}
        </form>
      </Modal>

      <ConfirmDialog
        open={confirmingDelete !== null}
        title={localizedSystemText(locale, "Delete group")}
        message={
          confirmingDelete
            ? t('Delete group "{name}"? Groups with campaign history cannot be deleted.', {
                name: confirmingDelete.name,
              })
            : ""
        }
        confirmLabel={t("Delete")}
        busy={busy?.action === "delete" && busy?.id === confirmingDelete?.id}
        onCancel={() => setConfirmingDelete(null)}
        onConfirm={async () => {
          const target = confirmingDelete;
          if (!target) return;
          await remove(target);
          setConfirmingDelete(null);
        }}
      />
    </div>
  );
}
