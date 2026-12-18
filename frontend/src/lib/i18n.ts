import en from "./messages/en.json";
import es from "./messages/es.json";

export const LOCALES = ["en", "es"] as const;
export type Locale = (typeof LOCALES)[number];
export type MessageId = keyof typeof en;
export type MessageValues = Record<string, string | number>;

const catalogs: Record<Locale, Record<MessageId, string>> = { en, es: { ...en, ...es } };

export function normalizeLocale(value: unknown): Locale | null {
  if (typeof value !== "string") return null;
  const language = value.trim().toLowerCase().split(/[-_]/, 1)[0];
  return language === "en" || language === "es" ? language : null;
}

export function resolveLocale(preferences: {
  user?: unknown;
  stored?: unknown;
  navigator?: unknown;
}): Locale {
  return (
    normalizeLocale(preferences.user) ??
    normalizeLocale(preferences.stored) ??
    normalizeLocale(preferences.navigator) ??
    "en"
  );
}

export function translate(
  locale: Locale,
  id: MessageId,
  values: MessageValues = {}
): string {
  const template = catalogs[locale][id] ?? en[id];
  return String(template).replace(/\{([\w]+)\}/g, (match, key: string) =>
    Object.hasOwn(values, key) ? String(values[key]) : match
  );
}

export function plural(
  locale: Locale,
  count: number,
  singular: MessageId,
  pluralForm: MessageId,
  values: Omit<MessageValues, "count"> = {}
): string {
  const id = new Intl.PluralRules(locale).select(count) === "one" ? singular : pluralForm;
  return translate(locale, id, { ...values, count: new Intl.NumberFormat(locale).format(count) });
}

export function localizedSystemText(locale: Locale, text: string): string {
  if (Object.hasOwn(en, text)) return translate(locale, text as MessageId);
  if (text.includes(" · ")) {
    return text
      .split(" · ")
      .map((part) =>
        Object.hasOwn(en, part) ? translate(locale, part as MessageId) : part
      )
      .join(" · ");
  }
  return text;
}

export function apiErrorMessage(
  locale: Locale,
  code: string | undefined,
  status: number
): string {
  const byCode: Record<string, MessageId> = {
    NETWORK_ERROR: "A network error prevented the request. Check your connection and try again.",
    invalid_credentials: "Invalid email or password",
    authentication_error: "You are not authorized. Sign in again.",
    permission_denied: "You do not have permission to perform this action.",
    not_found: "The requested item could not be found.",
    conflict: "This action conflicts with the current state.",
    validation_error: "Some submitted values are invalid. Review the form and try again.",
    setup_required: "Complete the initial setup before continuing.",
    app_error: "The request could not be completed. Try again.",
  };
  if (code && byCode[code]) return translate(locale, byCode[code]);
  if (status === 401) return translate(locale, byCode.authentication_error);
  if (status === 403) return translate(locale, byCode.permission_denied);
  if (status === 404) return translate(locale, byCode.not_found);
  if (status === 409) return translate(locale, byCode.conflict);
  if (status === 422) return translate(locale, byCode.validation_error);
  if (status === 412) return translate(locale, byCode.setup_required);
  if (status >= 500) return translate(locale, "An unexpected server error occurred. Try again later.");
  return translate(locale, "The request could not be completed. Try again.");
}

export function readStoredLocale(storage: Pick<Storage, "getItem"> | null): Locale | null {
  try {
    return normalizeLocale(storage?.getItem("grupora.locale"));
  } catch {
    return null;
  }
}

export function storeLocale(storage: Pick<Storage, "setItem"> | null, locale: Locale): void {
  try {
    storage?.setItem("grupora.locale", locale);
  } catch {
    return;
  }
}

export const MESSAGE_IDS = Object.keys(en) as MessageId[];
export const MESSAGE_CATALOGS = catalogs;
