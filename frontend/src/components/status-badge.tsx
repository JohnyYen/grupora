"use client";

import { Badge } from "@/components/ui";
import { useI18n } from "@/features/i18n/i18n-context";
import { localizedSystemText } from "@/lib/i18n";
import { humanize } from "@/lib/format";

const TONES: Record<string, "neutral" | "success" | "warning" | "danger" | "info" | "muted"> = {
  PUBLISHED: "success",
  COMPLETED: "success",
  CONNECTED: "success",
  ACTIVE: "success",
  READY: "info",
  RUNNING: "info",
  PROCESSING: "info",
  SCHEDULED: "neutral",
  PENDING: "neutral",
  DRAFT: "neutral",
  PARTIAL: "warning",
  REQUIRES_ACTION: "warning",
  UNAVAILABLE: "warning",
  UNKNOWN: "danger",
  FAILED: "danger",
  CANCELLED: "muted",
  INACTIVE: "muted",
  DISCONNECTED: "muted",
  ARCHIVED: "muted",
  NEW: "info",
  CONTACTED: "neutral",
  QUALIFIED: "info",
  APPOINTMENT_SCHEDULED: "warning",
  CONVERTED: "success",
  LOST: "muted",
  NO_SHOW: "danger",
};

export function StatusBadge({ status }: { status: string }) {
  const { locale } = useI18n();
  return <Badge tone={TONES[status] ?? "neutral"}>{localizedSystemText(locale, humanize(status))}</Badge>;
}
