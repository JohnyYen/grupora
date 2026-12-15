"use client";

import { FormEvent, useDeferredValue, useState } from "react";

import { StatusBadge } from "@/components/status-badge";
import {
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Field,
  Input,
  Modal,
  PageHeader,
  Select,
  Spinner,
  Textarea,
} from "@/components/ui";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/format";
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

export default function GroupsPage() {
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
  const [busyId, setBusyId] = useState<string | null>(null);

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
      await reload();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function toggleStatus(group: Group) {
    setBusyId(group.id);
    try {
      const action = group.status === "ACTIVE" ? "deactivate" : "activate";
      await api(`/groups/${group.id}/${action}`, { method: "POST" });
      await reload();
    } catch (err) {
      alert(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function remove(group: Group) {
    if (!window.confirm(`Delete group "${group.name}"? Groups with campaign history cannot be deleted.`)) return;
    setBusyId(group.id);
    try {
      await api(`/groups/${group.id}`, { method: "DELETE" });
      await reload();
    } catch (err) {
      alert(errorMessage(err));
    } finally {
      setBusyId(null);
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
          placeholder="Search by name or URL…"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setPage(1);
          }}
          style={{ minWidth: 260 }}
        />
        <Select
          value={statusFilter}
          onChange={(event) => {
            setStatusFilter(event.target.value as "" | GroupStatus);
            setPage(1);
          }}
        >
          <option value="">All statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="INACTIVE">Inactive</option>
        </Select>
      </div>

      {error ? <ErrorBox message={error} /> : null}

      <Card>
        {loading && !data ? (
          <Spinner />
        ) : !data || data.items.length === 0 ? (
          <EmptyState
            title="No groups yet"
            hint="Register the Facebook groups you publish to."
            action={<Button onClick={openCreate}>Register your first group</Button>}
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>URL</th>
                    <th>Kind</th>
                    <th>Tags</th>
                    <th>Status</th>
                    <th style={{ textAlign: "right" }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((group) => (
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
                      <td>{group.target_kind}</td>
                      <td>
                        {group.categories.map((tag) => (
                          <span key={tag} className="tag">
                            {tag}
                          </span>
                        ))}
                      </td>
                      <td>
                        <StatusBadge status={group.status} />
                      </td>
                      <td>
                        <div className="row gap" style={{ justifyContent: "flex-end" }}>
                          <Button variant="ghost" small onClick={() => openEdit(group)}>
                            Edit
                          </Button>
                          <Button
                            variant="secondary"
                            small
                            loading={busyId === group.id}
                            onClick={() => toggleStatus(group)}
                          >
                            {group.status === "ACTIVE" ? "Deactivate" : "Activate"}
                          </Button>
                          <Button variant="danger" small onClick={() => remove(group)}>
                            Delete
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="pagination">
              <span className="muted">
                {data.total} group{data.total === 1 ? "" : "s"}
              </span>
              <div className="row gap">
                <Button
                  variant="secondary"
                  small
                  disabled={page <= 1}
                  onClick={() => setPage((value) => value - 1)}
                >
                  Previous
                </Button>
                <span className="muted">
                  {data.page} / {Math.max(data.pages, 1)}
                </span>
                <Button
                  variant="secondary"
                  small
                  disabled={page >= data.pages}
                  onClick={() => setPage((value) => value + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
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
              <option value="GROUP">Facebook Group</option>
              <option value="PAGE">Facebook Page</option>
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
    </div>
  );
}
