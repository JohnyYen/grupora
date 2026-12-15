"use client";

import { FormEvent, useDeferredValue, useRef, useState } from "react";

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
  PageHeader,
  Select,
  Spinner,
  Textarea,
} from "@/components/ui";
import { api } from "@/lib/api";
import { errorMessage, formatBytes, formatDateTime } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { Post, PostPage, PostStatus } from "@/lib/types";

const MAX_CONTENT = 63206;

export default function PostsPage() {
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [statusFilter, setStatusFilter] = useState<"" | PostStatus>("");
  const [page, setPage] = useState(1);

  const { data, error, loading, reload } = useApi(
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
  const fileInput = useRef<HTMLInputElement>(null);

  function openCreate() {
    setEditing(null);
    setTitle("");
    setContent("");
    setPostStatus("DRAFT");
    setEditorError(null);
    setEditorOpen(true);
  }

  function openEdit(post: Post) {
    setEditing(post);
    setTitle(post.title);
    setContent(post.content);
    setPostStatus(post.status);
    setEditorError(null);
    setEditorOpen(true);
  }

  async function refreshEditing(postId: string) {
    const fresh = await api<Post>(`/posts/${postId}`);
    setEditing(fresh);
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setEditorError(null);
    try {
      if (editing) {
        const updated = await api<Post>(`/posts/${editing.id}`, {
          method: "PATCH",
          json: { title, content, status: postStatus },
        });
        setEditing(updated);
      } else {
        const created = await api<Post>("/posts", {
          method: "POST",
          json: { title, content },
        });
        setEditing(created);
        setPostStatus(created.status);
      }
      await reload();
    } catch (err) {
      setEditorError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function uploadMedia(file: File | undefined) {
    if (!file || !editing) return;
    setUploading(true);
    setEditorError(null);
    const body = new FormData();
    body.append("file", file);
    try {
      await api(`/posts/${editing.id}/media`, { method: "POST", body });
      await refreshEditing(editing.id);
      await reload();
    } catch (err) {
      setEditorError(errorMessage(err));
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  async function deleteMedia(mediaId: string) {
    if (!editing) return;
    if (!window.confirm("Remove this image from the post?")) return;
    try {
      await api(`/posts/${editing.id}/media/${mediaId}`, { method: "DELETE" });
      await refreshEditing(editing.id);
      await reload();
    } catch (err) {
      setEditorError(errorMessage(err));
    }
  }

  async function duplicate(post: Post) {
    try {
      await api(`/posts/${post.id}/duplicate`, { method: "POST" });
      await reload();
    } catch (err) {
      alert(errorMessage(err));
    }
  }

  async function remove(post: Post) {
    if (!window.confirm(`Delete "${post.title}"? Posts used by campaigns cannot be deleted.`)) return;
    try {
      await api(`/posts/${post.id}`, { method: "DELETE" });
      await reload();
    } catch (err) {
      alert(errorMessage(err));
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
          placeholder="Search title or content…"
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
            setStatusFilter(event.target.value as "" | PostStatus);
            setPage(1);
          }}
        >
          <option value="">All statuses</option>
          <option value="DRAFT">Draft</option>
          <option value="READY">Ready</option>
          <option value="ARCHIVED">Archived</option>
        </Select>
      </div>

      {error ? <ErrorBox message={error} /> : null}

      <Card>
        {loading && !data ? (
          <Spinner />
        ) : !data || data.items.length === 0 ? (
          <EmptyState
            title="No posts yet"
            hint="Write your first publication."
            action={<Button onClick={openCreate}>Create a post</Button>}
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Title</th>
                    <th>Type</th>
                    <th>Media</th>
                    <th>Status</th>
                    <th>Updated</th>
                    <th style={{ textAlign: "right" }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((post) => (
                    <tr key={post.id}>
                      <td>
                        <strong>{post.title}</strong>
                        <div className="muted" style={{ fontSize: "0.78rem", maxWidth: 340 }}>
                          {post.content.slice(0, 90)}
                          {post.content.length > 90 ? "…" : ""}
                        </div>
                      </td>
                      <td>{post.content_type.replaceAll("_", " ")}</td>
                      <td>{post.media.length}</td>
                      <td>
                        <StatusBadge status={post.status} />
                      </td>
                      <td className="muted">{formatDateTime(post.updated_at)}</td>
                      <td>
                        <div className="row gap" style={{ justifyContent: "flex-end" }}>
                          <Button variant="ghost" small onClick={() => openEdit(post)}>
                            Edit
                          </Button>
                          <Button variant="secondary" small onClick={() => duplicate(post)}>
                            Duplicate
                          </Button>
                          <Button variant="danger" small onClick={() => remove(post)}>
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
              <span className="muted">{data.total} posts</span>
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
        open={editorOpen}
        title={editing ? "Edit post" : "New post"}
        onClose={() => setEditorOpen(false)}
        wide
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditorOpen(false)}>
              Close
            </Button>
            <Button type="submit" form="post-form" loading={saving}>
              {editing ? "Save" : "Create draft"}
            </Button>
          </>
        }
      >
        <form id="post-form" className="form-grid" onSubmit={onSubmit}>
          <div className="form-grid-2">
            <Field label="Title">
              <Input
                required
                value={title}
                onChange={(event) => setTitle(event.target.value)}
              />
            </Field>
            <Field label="Status">
              <Select
                value={postStatus}
                onChange={(event) => setPostStatus(event.target.value as PostStatus)}
              >
                <option value="DRAFT">Draft</option>
                <option value="READY">Ready</option>
                <option value="ARCHIVED">Archived</option>
              </Select>
            </Field>
          </div>

          <Field label="Content" hint={`${content.length} / ${MAX_CONTENT} characters`}>
            <Textarea
              value={content}
              maxLength={MAX_CONTENT}
              onChange={(event) => setContent(event.target.value)}
              placeholder="Write exactly what should be published. Nothing will be rewritten."
            />
          </Field>

          {editing ? (
            <Field label="Images" hint="PNG, JPEG, GIF or WEBP up to the configured size.">
              <div className="stack">
                <div className="media-grid">
                  {editing.media.map((asset) => (
                    <div key={asset.id} className="stack" style={{ gap: 4 }}>
                      <AuthedImage
                        path={`/posts/${editing.id}/media/${asset.id}/file`}
                        alt={asset.file_name}
                      />
                      <span className="muted" style={{ fontSize: "0.72rem" }}>
                        {formatBytes(asset.file_size)}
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
                <input
                  ref={fileInput}
                  type="file"
                  accept="image/png,image/jpeg,image/gif,image/webp"
                  onChange={(event) => uploadMedia(event.target.files?.[0])}
                  disabled={uploading}
                />
                {uploading ? <span className="muted">Uploading…</span> : null}
              </div>
            </Field>
          ) : (
            <span className="muted" style={{ fontSize: "0.82rem" }}>
              Save the draft first to attach images.
            </span>
          )}

          <div>
            <div className="field-label" style={{ marginBottom: 6 }}>
              Preview
            </div>
            <div className="pre-block">{content || "Nothing to preview yet."}</div>
          </div>

          {editorError ? <ErrorBox message={editorError} /> : null}
        </form>
      </Modal>
    </div>
  );
}
