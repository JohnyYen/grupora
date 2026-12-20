import { findEditor, isVisible } from "./composer.ts";
import { normalizeText } from "./selectors.ts";

/** Post-submit outcome detection on the group page. */

export type PageOutcome =
  | { kind: "success"; note?: string }
  | { kind: "failure"; reason: string }
  | { kind: "uncertain"; reason: string }
  | { kind: "pending" };

interface Signal {
  phrases: readonly string[];
  note: string;
}

const SUCCESS_SIGNALS: readonly Signal[] = [
  { phrases: ["your post is now published", "post published", "your post was published"], note: "post published" },
  { phrases: ["your post is pending approval", "pending approval", "waiting for approval", "requires approval"], note: "post submitted, pending moderator approval" },
  { phrases: ["publicación publicada", "tu publicación se publicó", "se publicó tu publicación"], note: "post published" },
  { phrases: ["pendiente de aprobación", "en espera de aprobación"], note: "post submitted, pending moderator approval" },
];

const FAILURE_SIGNALS: readonly Signal[] = [
  { phrases: ["couldn't be posted", "couldn't post", "could not post", "wasn't posted", "not posted", "failed to post"], note: "facebook_rejected_post" },
  { phrases: ["something went wrong", "try again"], note: "facebook_error" },
  { phrases: ["don't have permission", "not allowed to post", "can't post in this group", "cannot post in this group"], note: "not_allowed_in_group" },
  { phrases: ["community standards", "violates"], note: "community_standards" },
  { phrases: ["no se pudo publicar", "no pudimos publicar", "algo salió mal", "intenta de nuevo"], note: "facebook_error" },
  { phrases: ["no tenés permiso", "no tienes permiso"], note: "not_allowed_in_group" },
];

const CONTAINER_SELECTORS = [
  '[role="alert"]',
  '[role="alertdialog"]',
  '[role="dialog"]',
  '[aria-live="assertive"]',
  '[aria-live="polite"]',
];

function containerText(doc: Document): string {
  const editor = findEditor(doc);
  const chunks: string[] = [];
  for (const selector of CONTAINER_SELECTORS) {
    for (const node of Array.from(doc.querySelectorAll(selector))) {
      // Never scan the composer itself: the post text we just typed is not a signal.
      if (editor && (node === editor || node.contains(editor))) continue;
      chunks.push(node.textContent ?? "");
    }
  }
  return normalizeText(chunks.join(" \n "));
}

export interface OutcomeOptions {
  /** The editor we filled; the feed has its own editor that must not confuse us. */
  editor?: HTMLElement | null;
  /** Approved post text, used to confirm it now appears outside the composer. */
  postText?: string;
}

/** Visible page text with the composer's own text removed. */
function pageTextWithout(doc: Document, editor?: HTMLElement | null): string {
  const body = doc.body as (HTMLElement & { innerText?: string }) | null;
  let text = body?.innerText ?? body?.textContent ?? "";
  const editorText = editor?.textContent ?? "";
  if (editorText) text = text.replace(editorText, " ");
  return normalizeText(text);
}

export function detectOutcome(doc: Document, options: OutcomeOptions = {}): PageOutcome {
  const text = containerText(doc);

  for (const signal of FAILURE_SIGNALS) {
    if (signal.phrases.some((phrase) => text.includes(normalizeText(phrase)))) {
      return { kind: "failure", reason: `facebook_error: ${signal.note}` };
    }
  }

  for (const signal of SUCCESS_SIGNALS) {
    if (signal.phrases.some((phrase) => text.includes(normalizeText(phrase)))) {
      return { kind: "success", note: signal.note };
    }
  }

  // Structural fallback: a closed composer is NOT proof of publication - a block
  // page, a rate limit or an unworded error removes it too. Only positive
  // signals above count as success; otherwise the outcome is unverified.
  const editor = options.editor ?? findEditor(doc);
  const composerGone = options.editor
    ? !options.editor.isConnected || !isVisible(options.editor)
    : editor === null;
  const wanted = normalizeText(options.postText ?? "").slice(0, 30);
  const posted = wanted.length > 0 && pageTextWithout(doc, editor).includes(wanted);

  // The post text visible outside the composer is the strongest evidence that
  // the submit went through, even when Facebook never shows a toast.
  if (posted) return { kind: "success", note: "post visible in the group feed" };
  if (composerGone) {
    return { kind: "uncertain", reason: "composer_closed_without_confirmation" };
  }

  return { kind: "pending" };
}
