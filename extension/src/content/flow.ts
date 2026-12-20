import { base64ToBytes } from "../shared/base64.ts";
import { JOB_TIMEOUT_MS } from "../shared/defaults.ts";
import type { Job, JobResult, MediaPayload } from "../shared/types.ts";
import {
  attachFiles,
  fillText,
  findEditor,
  findFileInput,
  findSubmitButton,
  isSubmitEnabled,
  openComposer,
  type ComposerDeps,
  type DataTransferLike,
} from "./composer.ts";
import { detectInterstitial } from "./interstitials.ts";
import { detectOutcome } from "./outcome.ts";

/**
 * Content-script orchestration for one job: open the group composer, fill it,
 * attach media, submit, then classify the result. Pure DOM + injected clock so
 * the whole flow is testable against a local fake group page.
 */

export interface FlowPayload {
  job: Job;
  media: MediaPayload[];
  timeoutMs: number;
}

export interface FlowDeps {
  doc: Document;
  locationHref: string;
  now(): number;
  sleep(ms: number): Promise<void>;
  createDataTransfer?: () => DataTransferLike;
  log?(message: string, data?: unknown): void;
}

const POLL_MS = 500;
/** Facebook needs a moment to register attached files before submit is reliable. */
const MEDIA_SETTLE_MS = 1_000;

function groupKeyFromUrl(rawUrl: string): string | null {
  try {
    const url = new URL(rawUrl);
    const match = url.pathname.match(/\/groups\/([^/]+)/);
    return match?.[1]?.toLowerCase() ?? null;
  } catch {
    return null;
  }
}

export function urlMatchesGroup(currentHref: string, groupUrl: string): boolean {
  const expected = groupKeyFromUrl(groupUrl);
  // Fail closed: a snapshot without a group key must never let the job run on
  // whatever group tab happens to be open.
  if (!expected) return false;
  const current = groupKeyFromUrl(currentHref);
  return current !== null && current === expected;
}

export function isLoginRedirect(href: string): boolean {
  try {
    const url = new URL(href);
    if (!url.hostname.includes("facebook.com")) return false;
    return url.pathname.startsWith("/login") || url.pathname === "/";
  } catch {
    return false;
  }
}

export async function executeJob(deps: FlowDeps, payload: FlowPayload): Promise<JobResult> {
  const { job, media } = payload;
  const timeoutMs = payload.timeoutMs > 0 ? payload.timeoutMs : JOB_TIMEOUT_MS;
  const deadline = deps.now() + timeoutMs;
  const composerDeps: ComposerDeps = {
    doc: deps.doc,
    now: deps.now,
    sleep: deps.sleep,
    timeoutMs,
    deadline,
    createDataTransfer: deps.createDataTransfer,
    log: deps.log,
  };

  const interstitial = (): JobResult | null => {
    const found = detectInterstitial(deps.doc, deps.locationHref);
    return found
      ? { outcome: "requires_action", reason: found.reason }
      : null;
  };

  if (isLoginRedirect(deps.locationHref)) {
    return { outcome: "requires_action", reason: "facebook_login_required" };
  }

  // A checkpoint redirect takes us off the group page entirely; detect it before
  // complaining that the URL does not match the target group.
  const before = interstitial();
  if (before) return before;

  if (!urlMatchesGroup(deps.locationHref, job.group.url)) {
    return { outcome: "failed", reason: "group_url_mismatch" };
  }

  const opened = await openComposer(composerDeps);
  if (opened === "timeout") {
    return { outcome: "requires_action", reason: "composer_not_found" };
  }
  const afterOpen = interstitial();
  if (afterOpen) return afterOpen;

  const editor = findEditor(deps.doc);
  if (!editor) return { outcome: "requires_action", reason: "composer_not_found" };

  const text = job.post.text ?? "";
  if (text.trim()) {
    const strategy = await fillText(composerDeps, editor, text);
    if (!strategy) return { outcome: "requires_action", reason: "composer_fill_failed" };
  }
  const afterFill = interstitial();
  if (afterFill) return afterFill;

  if (media.length > 0) {
    const input = findFileInput(deps.doc);
    if (!input) return { outcome: "failed", reason: "media_input_not_found" };
    const files = media.map(
      (item) =>
        new File([base64ToBytes(item.base64)], item.fileName, { type: item.mimeType }),
    );
    if (!attachFiles(input, files, deps.createDataTransfer)) {
      return { outcome: "failed", reason: "media_attach_failed" };
    }
    await deps.sleep(MEDIA_SETTLE_MS);
    const afterMedia = interstitial();
    if (afterMedia) return afterMedia;
  }

  for (;;) {
    const submit = findSubmitButton(deps.doc);
    if (submit && isSubmitEnabled(submit)) {
      deps.log?.("flow: clicking submit");
      submit.click();
      break;
    }
    if (deps.now() >= deadline) {
      return { outcome: "requires_action", reason: "submit_not_available" };
    }
    const mid = interstitial();
    if (mid) return mid;
    await deps.sleep(POLL_MS);
  }

  for (;;) {
    const page = detectOutcome(deps.doc, { editor, postText: text });
    const mid = interstitial();
    if (mid) return mid;
    if (page.kind === "failure") return { outcome: "failed", reason: page.reason };
    if (page.kind === "uncertain") {
      // Submit was already clicked: the outcome is unverifiable, not a request
      // for a retry. The backend maps timeout to UNKNOWN for a human to resolve.
      return { outcome: "timeout", reason: page.reason };
    }
    if (page.kind === "success") {
      return { outcome: "published", reason: page.note };
    }
    if (deps.now() >= deadline) {
      return { outcome: "timeout", reason: "publish_timeout" };
    }
    await deps.sleep(POLL_MS);
  }
}
