"use client";

import { useRouter } from "next/navigation";
import { FormEvent, useDeferredValue, useEffect, useRef, useState } from "react";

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
  Textarea,
} from "@/components/ui";
import { api } from "@/lib/api";
import { errorMessage, formatBytes, formatDateTime, humanize } from "@/lib/format";
import { useI18n } from "@/features/i18n/i18n-context";
import { localizedSystemText, type MessageId } from "@/lib/i18n";
import { useApi } from "@/lib/hooks";
import type { Post, PostPage, PostStatus } from "@/lib/types";

const MAX_CONTENT = 63206;
const MAX_IMAGES = 10;
const AUTOSAVE_DELAY_MS = 1000;

const STATUS_DESCRIPTIONS: Record<PostStatus, string> = {
  DRAFT: "Draft — work in progress, not published.",
  READY: "Ready — approved for scheduling.",
  ARCHIVED: "Archived — inactive and hidden from scheduling.",
};

const STATUS_LEGEND: MessageId =
  "Draft = work in progress · Ready = approved for scheduling · Archived = inactive";

type RowAction = "duplicate" | "duplicate_schedule" | "delete" | "status";

type AutosaveState = "idle" | "pending" | "saving" | "saved";

interface RowBusy {
  id: string;
  action: RowAction;
}

interface PageNotice {
  tone: "success" | "error";
  message: string;
}

export default function PostsPage() {
  const { locale, t } = useI18n();
  const router = useRouter();
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [statusFilter, setStatusFilter] = useState<"" | PostStatus>("");
  const [page, setPage] = useState(1);

  const { data, error, loading, reload, setData } = useApi(
    () =>
      api<PostPage>(
        `/posts?page=${page}&page_size=20&q=${encodeURIComponent(deferredSearch)}${
          statusFilter ? `&status=${statusFilter}` : ""
        }`
      ),
    [deferredSearch, statusFilter, page]
  );

  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<Post | null>(null);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [postStatus, setPostStatus] = useState<PostStatus>("DRAFT");
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [editorError, setEditorError] = useState<string | null>(null);
  const [editorStatus, setEditorStatus] = useState<string | null>(null);
  const [autosave, setAutosave] = useState<AutosaveState>("idle");
  const [busy, setBusy] = useState<RowBusy | null>(null);
  const [notice, setNotice] = useState<PageNotice | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const autosaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSaved = useRef<{ title: string; content: string } | null>(null);

  const filtersActive = deferredSearch.length > 0 || statusFilter !== "";

  useEffect(() => {
    if (data && data.items.length === 0 && page > 1) setPage((value) => value - 1);
  }, [data, page]);

  function cancelAutosave() {
    if (autosaveTimer.current) {
      clearTimeout(autosaveTimer.current);
      autosaveTimer.current = null;
    }
    setAutosave("idle");
  }

  function openCreate() {
    cancelAutosave();
    lastSaved.current = null;
    setEditing(null);
    setTitle("");
    setContent("");
    setPostStatus("DRAFT");
    setEditorError(null);
    setEditorStatus(null);
    setEditorOpen(true);
  }

  function openEdit(post: Post) {
    cancelAutosave();
    lastSaved.current = { title: post.title, content: post.content };
    setEditing(post);
    setTitle(post.title);
    setContent(post.content);
    setPostStatus(post.status);
    setEditorError(null);
    setEditorStatus(null);
    setEditorOpen(true);
  }

  function closeEditor() {
    if (saving || uploading) return;
    const hasUnsavedChanges = editing
      ? title !== (lastSaved.current?.title ?? editing.title) ||
        content !== (lastSaved.current?.content ?? editing.content) ||
        postStatus !== editing.status
      : title.trim().length > 0 || content.trim().length > 0;
    if (
      hasUnsavedChanges &&
      !window.confirm(t("Discard your unsaved post changes?"))
    ) {
      return;
    }
    cancelAutosave();
    setEditorOpen(false);
  }

  async function autosavePost(postId: string, values: { title: string; content: string }) {
    setAutosave("saving");
    try {
      const updated = await api<Post>(`/posts/${postId}`, {
        method: "PATCH",
        json: values,
      });
      lastSaved.current = values;
      if (data) {
        setData({
          ...data,
          items: data.items.map((item) =>
            item.id === updated.id
              ? {
                  ...item,
                  title: updated.title,
                  content: updated.content,
                  updated_at: updated.updated_at,
                }
              : item
          ),
        });
      }
      setAutosave("saved");
    } catch (err) {
      setAutosave("idle");
      setEditorError(errorMessage(err));
    }
  }

  useEffect(() => {
    if (!editorOpen || !editing || saving || uploading || autosave === "saving") return;
    const snapshot = lastSaved.current;
    if (!snapshot || !title.trim()) return;
    if (title === snapshot.title && content === snapshot.content) return;
    setAutosave("pending");
    const timer = setTimeout(() => {
      autosaveTimer.current = null;
      void autosavePost(editing.id, { title, content });
    }, AUTOSAVE_DELAY_MS);
    autosaveTimer.current = timer;
    return () => {
      clearTimeout(timer);
      if (autosaveTimer.current === timer) autosaveTimer.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editorOpen, editing, title, content, saving, uploading, autosave]);

  async function refreshEditing(postId: string) {
    const fresh = await api<Post>(`/posts/${postId}`);
    setEditing(fresh);
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setEditorError(null);
    setEditorStatus(null);
    cancelAutosave();
    try {
      if (editing) {
        const updated = await api<Post>(`/posts/${editing.id}`, {
          method: "PATCH",
          json: { title, content, status: postStatus },
        });
        lastSaved.current = { title, content };
        setEditing(updated);
        setEditorStatus(t("Post saved."));
      } else {
        const created = await api<Post>("/posts", {
          method: "POST",
          json: { title, content },
        });
        lastSaved.current = { title, content };
        setEditing(created);
        setPostStatus(created.status);
        setEditorStatus(t("Draft created. You can attach images now."));
      }
      await reload();
    } catch (err) {
      setEditorError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function uploadMedia(files: File[]) {
    if (files.length === 0) return;
    setUploading(true);
    setEditorError(null);
    setEditorStatus(null);
    try {
      let post = editing;
      if (!post) {
        if (!title.trim()) {
          setEditorError(t("Enter a title before attaching images."));
          return;
        }
        if (files.length > MAX_IMAGES) {
          setEditorError(t("A post can have at most {max} images.", { max: MAX_IMAGES }));
          return;
        }
        post = await api<Post>("/posts", { method: "POST", json: { title, content } });
        lastSaved.current = { title, content };
        setEditing(post);
        setPostStatus(post.status);
      } else if (post.media.length + files.length > MAX_IMAGES) {
        setEditorError(t("A post can have at most {max} images.", { max: MAX_IMAGES }));
        return;
      }

      for (const file of files) {
        const body = new FormData();
        body.append("file", file);
        await api(`/posts/${post.id}/media`, { method: "POST", body });
      }
      await refreshEditing(post.id);
      await reload();
      setEditorStatus(
        files.length === 1
          ? t("Image uploaded.")
          : t("{count} images uploaded.", { count: files.length })
      );
    } catch (err) {
      setEditorError(errorMessage(err));
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  async function deleteMedia(mediaId: string) {
    if (!editing) return;
    if (!window.confirm(t("Remove this image from the post?"))) return;
    setEditorError(null);
    setEditorStatus(null);
    try {
      await api(`/posts/${editing.id}/media/${mediaId}`, { method: "DELETE" });
      await refreshEditing(editing.id);
      await reload();
      setEditorStatus(t("Image removed."));
    } catch (err) {
      setEditorError(errorMessage(err));
    }
  }

  async function duplicate(post: Post) {
    setBusy({ id: post.id, action: "duplicate" });
    setNotice(null);
    try {
      await api(`/posts/${post.id}/duplicate`, { method: "POST" });
      setNotice({ tone: "success", message: t("Post duplicated.") });
      await reload();
    } catch (err) {
      setNotice({ tone: "error", message: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  }

  async function duplicateAndSchedule(post: Post) {
    setBusy({ id: post.id, action: "duplicate_schedule" });
    setNotice(null);
    try {
      const copy = await api<Post | undefined>(`/posts/${post.id}/duplicate`, {
        method: "POST",
      });
      await reload();
      if (copy?.id) {
        router.push(`/campaigns?post=${copy.id}`);
        return;
      }
      const copyTitle = `${post.title} (copy)`.slice(0, 255);
      const latest = await api<PostPage>("/posts?page=1&page_size=100");
      const matches = latest.items.filter(
        (item) => item.title === copyTitle && item.status === "DRAFT"
      );
      if (matches.length === 1) {
        router.push(`/campaigns?post=${matches[0].id}`);
        return;
      }
      setNotice({ tone: "success", message: t("Post duplicated.") });
    } catch (err) {
      setNotice({ tone: "error", message: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  }

  async function remove(post: Post) {
    if (!window.confirm(t('Delete post "{name}"? Posts used by campaigns cannot be deleted.', { name: post.title })))
      return;
    setBusy({ id: post.id, action: "delete" });
    setNotice(null);
    try {
      await api(`/posts/${post.id}`, { method: "DELETE" });
      setNotice({ tone: "success", message: t("Post deleted.") });
      await reload();
    } catch (err) {
      setNotice({ tone: "error", message: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  }

  async function changeStatus(post: Post, status: PostStatus) {
    if (status === post.status) return;
    setBusy({ id: post.id, action: "status" });
    setNotice(null);
    try {
      await api<Post>(`/posts/${post.id}`, { method: "PATCH", json: { status } });
      setNotice({
        tone: "success",
        message: t("Status changed to {status}.", {
          status: localizedSystemText(locale, humanize(status)),
        }),
      });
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
        title="Posts"
        subtitle="Content is approved once and never rewritten automatically. Campaigns keep an immutable snapshot."
        actions={<Button onClick={openCreate}>New post</Button>}
      />

      <div className="toolbar">
        <Input
          placeholder={t("Search title or content…")}
          aria-label={t("Search posts")}
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setPage(1);
          }}
          style={{ minWidth: 260 }}
        />
        <Select
          aria-label={t("Filter posts by status")}
          value={statusFilter}
          onChange={(event) => {
            setStatusFilter(event.target.value as "" | PostStatus);
            setPage(1);
          }}
        >
          <option value="">{t("All statuses")}</option>
          <option value="DRAFT">{t("Draft")}</option>
          <option value="READY">{t("Ready")}</option>
          <option value="ARCHIVED">{t("Archived")}</option>
        </Select>
      </div>

      <p className="muted" style={{ fontSize: "0.82rem" }}>
        {t(STATUS_LEGEND)}
      </p>

      {error ? <ErrorBox message={error} /> : null}
      {notice ? (
        <Notice tone={notice.tone} onClose={() => setNotice(null)}>
          {notice.message}
        </Notice>
      ) : null}

      <Card busy={loading && Boolean(data)}>
        {loading && !data ? (
          <Spinner label="Loading posts…" />
        ) : !data || data.items.length === 0 ? (
          filtersActive ? (
            <EmptyState
              title="No posts match your filters"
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
              title="No posts yet"
              hint="Write your first publication."
              action={<Button onClick={openCreate}>Create a post</Button>}
            />
          )
        ) : (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>{t("Title")}</th>
                    <th>{t("Type")}</th>
                    <th>{t("Media")}</th>
                    <th>{t("Status")}</th>
                    <th>{t("Updated")}</th>
                    <th style={{ textAlign: "right" }}>{t("Actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((post) => {
                    const rowBusy = busy?.id === post.id;
                    return (
                      <tr key={post.id}>
                        <td>
                          <strong>{post.title}</strong>
                          <div className="muted" style={{ fontSize: "0.78rem", maxWidth: 340 }}>
                            {post.content.slice(0, 90)}
                            {post.content.length > 90 ? "…" : ""}
                          </div>
                        </td>
                        <td>{localizedSystemText(locale, humanize(post.content_type))}</td>
                        <td>{new Intl.NumberFormat(locale).format(post.media.length)}</td>
                        <td>
                          <div className="stack" style={{ gap: 6 }}>
                            <StatusBadge status={post.status} />
                            <Select
                              aria-label={t('Change status for "{title}"', {
                                title: post.title,
                              })}
                              value={post.status}
                              disabled={rowBusy}
                              aria-busy={rowBusy && busy?.action === "status"}
                              onChange={(event) =>
                                changeStatus(post, event.target.value as PostStatus)
                              }
                            >
                              <option value="DRAFT">{t("Draft")}</option>
                              <option value="READY">{t("Ready")}</option>
                              <option value="ARCHIVED">{t("Archived")}</option>
                            </Select>
                          </div>
                        </td>
                        <td className="muted">{formatDateTime(post.updated_at, undefined, locale)}</td>
                        <td>
                          <div className="row gap" style={{ justifyContent: "flex-end" }}>
                            <Button
                              variant="secondary"
                              small
                              disabled={rowBusy}
                              onClick={() => router.push(`/campaigns?post=${post.id}`)}
                            >
                              {t("Schedule")}
                            </Button>
                            <Button
                              variant="ghost"
                              small
                              disabled={rowBusy}
                              onClick={() => openEdit(post)}
                            >
                              Edit
                            </Button>
                            <Button
                              variant="secondary"
                              small
                              loading={rowBusy && busy?.action === "duplicate"}
                              disabled={rowBusy && busy?.action !== "duplicate"}
                              onClick={() => duplicate(post)}
                            >
                              Duplicate
                            </Button>
                            <Button
                              variant="secondary"
                              small
                              loading={rowBusy && busy?.action === "duplicate_schedule"}
                              disabled={rowBusy && busy?.action !== "duplicate_schedule"}
                              onClick={() => duplicateAndSchedule(post)}
                            >
                              Duplicate &amp; schedule
                            </Button>
                            <Button
                              variant="danger"
                              small
                              loading={rowBusy && busy?.action === "delete"}
                              disabled={rowBusy && busy?.action !== "delete"}
                              onClick={() => remove(post)}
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
              label={data.total === 1 ? t("post") : t("posts")}
              onPage={setPage}
            />
          </>
        )}
      </Card>

      <Modal
        open={editorOpen}
        title={editing ? "Edit post" : "New post"}
        onClose={closeEditor}
        wide
        footer={
          <>
            {editing ? (
              <Button
                variant="secondary"
                onClick={() => router.push(`/campaigns?post=${editing.id}`)}
              >
                {t("Schedule")}
              </Button>
            ) : null}
            <Button variant="secondary" disabled={saving || uploading} onClick={closeEditor}>
              Close
            </Button>
            <Button type="submit" form="post-form" loading={saving}>
              {editing ? "Save changes" : "Create draft"}
            </Button>
          </>
        }
      >
        <form id="post-form" className="form-grid" onSubmit={onSubmit}>
          <div className={editing ? "form-grid-2" : undefined}>
            <Field label="Title">
              <Input
                required
                value={title}
                onChange={(event) => setTitle(event.target.value)}
              />
            </Field>
            {editing ? (
              <Field
                label="Status"
                hint={STATUS_DESCRIPTIONS[postStatus] ?? "Choose the post status."}
              >
                <Select
                  value={postStatus}
                  onChange={(event) => setPostStatus(event.target.value as PostStatus)}
                >
                  <option value="DRAFT">{t("Draft")}</option>
                  <option value="READY">{t("Ready")}</option>
                  <option value="ARCHIVED">{t("Archived")}</option>
                </Select>
              </Field>
            ) : null}
          </div>

          {!editing ? (
            <p className="muted" style={{ fontSize: "0.82rem" }}>
              {t("New posts start as Draft. Mark them Ready once approved for scheduling.")}
            </p>
          ) : null}

          <Field
            label="Content"
            hint={`${t("{count} / {max} characters", {
              count: new Intl.NumberFormat(locale).format(content.length),
              max: new Intl.NumberFormat(locale).format(MAX_CONTENT),
            })}${
              content.length > MAX_CONTENT * 0.9 ? t(" · close to the limit") : ""
            }`}
          >
            <Textarea
              value={content}
              maxLength={MAX_CONTENT}
              onChange={(event) => setContent(event.target.value)}
            placeholder={t("Write exactly what should be published. Nothing will be rewritten.")}
            />
          </Field>

          <Field
            label="Images"
            hint={t("PNG, JPEG, GIF or WEBP up to the configured size (max {max} images).", {
              max: MAX_IMAGES,
            })}
          >
            <div className="stack">
              {editing && editing.media.length > 0 ? (
                <div className="media-grid">
                  {editing.media.map((asset) => (
                    <div key={asset.id} className="stack" style={{ gap: 4 }}>
                      <AuthedImage
                        path={`/posts/${editing.id}/media/${asset.id}/file`}
                        alt={asset.file_name}
                      />
                      <span className="muted" style={{ fontSize: "0.72rem" }}>
                        {formatBytes(asset.file_size, locale)}
                      </span>
                      <Button
                        variant="danger"
                        small
                        onClick={() => deleteMedia(asset.id)}
                        type="button"
                      >
                        Remove
                      </Button>
                    </div>
                  ))}
                </div>
              ) : (
                <span className="muted" style={{ fontSize: "0.82rem" }}>
                  {t("No images attached yet.")}
                </span>
              )}
              <input
                ref={fileInput}
                className="file-input"
                type="file"
                accept="image/png,image/jpeg,image/gif,image/webp"
                multiple
                onChange={(event) => uploadMedia(Array.from(event.target.files ?? []))}
                disabled={uploading}
                aria-label={t("Upload images")}
              />
              {uploading ? <span className="muted">{t("Uploading…")}</span> : null}
            </div>
          </Field>

          <div>
            <div className="field-label" style={{ marginBottom: 6 }}>
              {t("Preview")}
            </div>
            <div className="pre-block">
              {content || t("Nothing to preview yet.")}
              {editing && editing.media.length > 0 ? (
                <div className="media-grid" style={{ marginTop: content ? 10 : 0 }}>
                  {editing.media.map((asset) => (
                    <AuthedImage
                      key={asset.id}
                      path={`/posts/${editing.id}/media/${asset.id}/file`}
                      alt={asset.file_name}
                    />
                  ))}
                </div>
              ) : null}
            </div>
          </div>

          {autosave !== "idle" ? (
            <p className="muted" role="status" style={{ fontSize: "0.78rem", margin: 0 }}>
              {autosave === "saved" ? t("Saved") : t("Saving…")}
            </p>
          ) : null}
          {editorStatus ? (
            <Notice tone="success" onClose={() => setEditorStatus(null)}>
              {editorStatus}
            </Notice>
          ) : null}
          {editorError ? <ErrorBox message={editorError} /> : null}
        </form>
      </Modal>
    </div>
  );
}
