"use client";

import {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
  useEffect,
  useId,
  useRef,
} from "react";

import { useI18n } from "@/features/i18n/i18n-context";
import { localizedSystemText } from "@/lib/i18n";

type ButtonVariant = "primary" | "secondary" | "danger" | "ghost";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  loading?: boolean;
  small?: boolean;
}

export function Button({
  variant = "primary",
  loading = false,
  small = false,
  className = "",
  children,
  disabled,
  ...props
}: ButtonProps) {
  const { locale } = useI18n();
  const label = typeof children === "string" ? localizedSystemText(locale, children) : children;
  return (
    <button
      className={`btn btn-${variant}${small ? " btn-small" : ""} ${className}`}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading ? <span className="btn-spinner" aria-hidden /> : null}
      {label}
    </button>
  );
}

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input className="input" {...props} />;
}

export function Textarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className="input textarea" {...props} />;
}

export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className="input select" {...props} />;
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  const { locale } = useI18n();
  return (
    <label className="field">
      <span className="field-label">{localizedSystemText(locale, label)}</span>
      {children}
      {hint ? <span className="field-hint">{localizedSystemText(locale, hint)}</span> : null}
    </label>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  const { locale } = useI18n();
  return (
    <header className="page-header">
      <div>
        <h1>{localizedSystemText(locale, title)}</h1>
        {subtitle ? <p className="muted">{localizedSystemText(locale, subtitle)}</p> : null}
      </div>
      {actions ? <div className="row gap wrap">{actions}</div> : null}
    </header>
  );
}

export function Card({
  title,
  actions,
  children,
  className = "",
  busy = false,
}: {
  title?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  busy?: boolean;
}) {
  const { locale, t } = useI18n();
  return (
    <section className={`card ${className}`} aria-busy={busy || undefined}>
      {title || actions || busy ? (
        <div className="card-head">
          {title ? <h2>{localizedSystemText(locale, title)}</h2> : <span />}
          <div className="row gap">
            {busy ? (
              <span className="spinner card-spinner" role="status">
                <span className="sr-only">{t("Updating…")}</span>
              </span>
            ) : null}
            {actions}
          </div>
        </div>
      ) : null}
      {children}
    </section>
  );
}

type BadgeTone = "neutral" | "success" | "warning" | "danger" | "info" | "muted";

export function Badge({ tone = "neutral", children }: { tone?: BadgeTone; children: React.ReactNode }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

export function StatCard({
  label,
  value,
  hint,
  tone = "neutral",
}: {
  label: string;
  value: string | number;
  hint?: string;
  tone?: BadgeTone;
}) {
  const { locale } = useI18n();
  return (
    <div className={`stat stat-${tone}`}>
      <span className="stat-label">{localizedSystemText(locale, label)}</span>
      <span className="stat-value">
        {typeof value === "number" ? new Intl.NumberFormat(locale).format(value) : value}
      </span>
      {hint ? <span className="stat-hint">{localizedSystemText(locale, hint)}</span> : null}
    </div>
  );
}

let openModalCount = 0;
let bodyOverflowBeforeModals = "";
const modalStack: HTMLDivElement[] = [];

export function Modal({
  open,
  title,
  onClose,
  children,
  footer,
  wide = false,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  wide?: boolean;
}) {
  const { locale } = useI18n();
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const dialog = dialogRef.current;
    dialog?.focus();
    if (dialog) modalStack.push(dialog);

    const onKeyDown = (event: KeyboardEvent) => {
      if (!dialog || modalStack[modalStack.length - 1] !== dialog) return;
      if (event.key === "Escape") {
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab" || !dialog) return;
      const focusable = dialog.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    openModalCount += 1;
    if (openModalCount === 1) {
      bodyOverflowBeforeModals = document.body.style.overflow;
      document.body.style.overflow = "hidden";
    }

    return () => {
      document.removeEventListener("keydown", onKeyDown);
      const stackIndex = dialog ? modalStack.indexOf(dialog) : -1;
      if (stackIndex >= 0) modalStack.splice(stackIndex, 1);
      openModalCount = Math.max(openModalCount - 1, 0);
      if (openModalCount === 0) document.body.style.overflow = bodyOverflowBeforeModals;
      previouslyFocused?.focus?.();
    };
  }, [open]);

  if (!open) return null;
  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <div
        ref={dialogRef}
        className={`modal${wide ? " modal-wide" : ""}`}
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <div className="modal-head">
          <h2 id={titleId}>{localizedSystemText(locale, title)}</h2>
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            aria-label={localizedSystemText(locale, "Close")}
          >
            ✕
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer ? <div className="modal-foot">{footer}</div> : null}
      </div>
    </div>
  );
}

export function Spinner({ label = "Loading…" }: { label?: string }) {
  const { locale } = useI18n();
  return (
    <div className="spinner-row" role="status">
      <span className="spinner" aria-hidden />
      <span className="muted">{localizedSystemText(locale, label)}</span>
    </div>
  );
}

export function ErrorBox({ message }: { message: string }) {
  return (
    <div className="error-box" role="alert">
      {message}
    </div>
  );
}

type NoticeTone = "info" | "success" | "error";

export function Notice({
  tone = "info",
  children,
  onClose,
}: {
  tone?: NoticeTone;
  children: React.ReactNode;
  onClose?: () => void;
}) {
  const { locale } = useI18n();
  return (
    <div className={`notice notice-${tone}`} role={tone === "error" ? "alert" : "status"}>
      <span className="notice-text">
        {typeof children === "string" ? localizedSystemText(locale, children) : children}
      </span>
      {onClose ? (
        <button
          type="button"
          className="icon-button"
          aria-label={localizedSystemText(locale, "Dismiss")}
          onClick={onClose}
        >
          ✕
        </button>
      ) : null}
    </div>
  );
}

export function Pagination({
  page,
  pages,
  total,
  label,
  onPage,
}: {
  page: number;
  pages: number;
  total: number;
  label: string;
  onPage: (page: number) => void;
}) {
  const { locale, t } = useI18n();
  return (
    <div className="pagination">
      <span className="muted">
        {new Intl.NumberFormat(locale).format(total)} {localizedSystemText(locale, label)}
      </span>
      <div className="row gap">
        <Button variant="secondary" small disabled={page <= 1} onClick={() => onPage(page - 1)}>
          {t("Previous")}
        </Button>
        <span className="muted">
          {new Intl.NumberFormat(locale).format(page)} / {new Intl.NumberFormat(locale).format(Math.max(pages, 1))}
        </span>
        <Button
          variant="secondary"
          small
          disabled={page >= pages}
          onClick={() => onPage(page + 1)}
        >
          {t("Next")}
        </Button>
      </div>
    </div>
  );
}

export function EmptyState({
  title,
  hint,
  action,
}: {
  title: string;
  hint?: string;
  action?: React.ReactNode;
}) {
  const { locale } = useI18n();
  return (
    <div className="empty-state">
      <strong>{localizedSystemText(locale, title)}</strong>
      {hint ? <span className="muted">{localizedSystemText(locale, hint)}</span> : null}
      {action}
    </div>
  );
}

/**
 * Accessible confirmation dialog for destructive or irreversible actions.
 * Reuses `Modal`, so it inherits the focus trap, Escape handling, focus
 * restore, and body scroll lock.
 */
export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  destructive = true,
  busy = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal
      open={open}
      title={title}
      onClose={onCancel}
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button
            variant={destructive ? "danger" : "primary"}
            loading={busy}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div>{message}</div>
    </Modal>
  );
}
