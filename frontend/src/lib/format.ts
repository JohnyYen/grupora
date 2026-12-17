export function formatDateTime(
  iso: string | null | undefined,
  timeZone?: string,
  locale = "en"
): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(locale, {
    dateStyle: "medium",
    timeStyle: "short",
    ...(timeZone ? { timeZone } : {}),
  });
}

export function formatDate(iso: string | null | undefined, locale = "en"): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString(locale, { dateStyle: "medium" });
}

export function formatBytes(bytes: number, locale = "en"): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format;
  if (bytes < 1024 * 1024) return `${number(bytes / 1024)} KB`;
  return `${number(bytes / 1024 / 1024)} MB`;
}

export function toDateTimeLocal(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

export function toDateTimeLocalInTimezone(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}T${values.hour}:${values.minute}`;
}

export function zonedDateParts(date: Date, timeZone: string): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return { year: Number(values.year), month: Number(values.month), day: Number(values.day) };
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
