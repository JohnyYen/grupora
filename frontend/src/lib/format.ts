export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString(undefined, { dateStyle: "medium" });
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function toDateTimeLocal(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

export function humanize(value: string): string {
  return value
    .toLowerCase()
    .replaceAll("_", " ")
    .replace(/^\w/, (char) => char.toUpperCase());
}

const LOCATION_SCOPES = new Set(["body", "query", "path", "header", "cookie"]);

function formatLocation(loc: unknown): string {
  if (!Array.isArray(loc)) return "";
  let out = "";
  for (const part of loc) {
    if (typeof part === "number") {
      out += `[${part}]`;
      continue;
    }
    const text = String(part);
    if (!out && LOCATION_SCOPES.has(text)) continue;
    out += out ? `.${text}` : text;
  }
  return out;
}

/**
 * Turns any API error payload into a readable string.
 *
 * FastAPI sends `detail` as a string for application errors, but Pydantic
 * validation failures (422) send an array of `{ loc, msg, type }` objects.
 * Rendering that array directly is what produced "[object Object]".
 */
export function formatApiDetail(detail: unknown): string {
  if (detail === null || detail === undefined) return "";
  if (typeof detail === "string") return detail;
  if (typeof detail === "number" || typeof detail === "boolean") return String(detail);
  if (Array.isArray(detail)) {
    return detail
      .map((item) => {
        if (typeof item === "string") return item;
        if (item && typeof item === "object") {
          const record = item as Record<string, unknown>;
          const message =
            typeof record.msg === "string"
              ? record.msg
              : typeof record.message === "string"
                ? record.message
                : "";
          const location = formatLocation(record.loc);
          if (message) return location ? `${location}: ${message}` : message;
        }
        return formatApiDetail(item);
      })
      .filter((part) => part.length > 0)
      .join("\n");
  }
  if (typeof detail === "object") {
    const record = detail as Record<string, unknown>;
    for (const key of ["detail", "message", "msg", "error"]) {
      if (record[key] !== undefined) return formatApiDetail(record[key]);
    }
    try {
      return JSON.stringify(detail);
    } catch {
      return String(detail);
    }
  }
  return String(detail);
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    const message: unknown = error.message;
    return typeof message === "string" ? message : formatApiDetail(message);
  }
  return formatApiDetail(error) || "Unexpected error";
}
