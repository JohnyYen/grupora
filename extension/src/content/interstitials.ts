import { findEditor } from "./composer.ts";
import { normalizeText } from "./selectors.ts";

/**
 * Detects Facebook checkpoint / automated-behavior / rate-limit interstitials.
 *
 * Guardrail: the extension never tries to solve or bypass these pages. It only
 * recognizes them so the job can be reported as requires_action and the queue
 * paused.
 */

export type InterstitialKind = "checkpoint" | "automated_warning" | "rate_limit";

export interface Interstitial {
  kind: InterstitialKind;
  /** Stable, short reason sent to the backend. */
  reason: string;
}

interface Pattern {
  kind: InterstitialKind;
  phrases: readonly string[];
  reason: string;
  /** Strong patterns are safe to look for in the whole page; soft ones only in alerts/dialogs. */
  strong: boolean;
}

const PATTERNS: readonly Pattern[] = [
  {
    kind: "checkpoint",
    reason: "Facebook checkpoint: identity confirmation required",
    strong: true,
    phrases: [
      "confirm your identity",
      "confirm it's you",
      "confirm its you",
      "we need to confirm",
      "help us confirm",
      "verify your identity",
      "security check",
      "enter the code we sent",
      "enter the code you received",
      "check your email for a code",
      "suspicious activity",
      "unusual activity",
      "your account has been locked",
      "your account is locked",
      "we locked your account",
      "we've locked your account",
      "your account has been restricted",
      "your account is restricted",
      "complete a security check",
      "captcha",
    ],
  },
  {
    kind: "automated_warning",
    reason: "Facebook automated-behavior warning",
    strong: true,
    phrases: [
      "automated behavior",
      "automated activity",
      "using automation",
      "looks automated",
      "by a computer",
      "doesn't look like a person",
      "does not look like a person",
      "this was automated",
      "in a way that looks automated",
      "inauthentic behavior",
    ],
  },
  {
    kind: "rate_limit",
    reason: "Facebook rate limit: posting temporarily limited",
    strong: false,
    phrases: [
      "posting too fast",
      "you're posting too fast",
      "slow down",
      "we limit how often",
      "temporarily blocked",
      "blocked from posting",
      "can't post right now",
      "cannot post right now",
      "too many posts",
      "try again later",
      "intentaste publicar demasiado rapido",
      "demasiadas publicaciones",
      "intenta de nuevo mas tarde",
    ],
  },
];

const CHECKPOINT_URL_MARKERS = ["/checkpoint", "/suspended"];

const ALERT_CONTAINER_SELECTORS = [
  '[role="alert"]',
  '[role="alertdialog"]',
  '[role="dialog"]',
  '[aria-live="assertive"]',
  '[aria-live="polite"]',
];

/**
 * Facebook ships hidden dialogs and templates with checkpoint-like copy.
 * Only text a user could actually see may count as an interstitial signal.
 */
const HIDDEN_MARKERS = '[hidden], [aria-hidden="true"], [inert]';

function isHidden(element: Element): boolean {
  if (element.closest(HIDDEN_MARKERS)) return true;
  const check = (element as Element & { checkVisibility?: () => boolean }).checkVisibility;
  return typeof check === "function" ? !check.call(element) : false;
}

/** NodeFilter.SHOW_TEXT; the NodeFilter global is not present in every test DOM. */
const SHOW_TEXT = 4;

function visibleText(root: Node): string {
  const doc = root.ownerDocument ?? (root as Document);
  const walker = doc.createTreeWalker(root, SHOW_TEXT);
  const chunks: string[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (!parent || isHidden(parent)) continue;
    chunks.push(node.textContent ?? "");
  }
  return chunks.join(" \n ");
}

function collectContainerText(doc: Document): string {
  const parts: string[] = [];
  for (const selector of ALERT_CONTAINER_SELECTORS) {
    for (const node of Array.from(doc.querySelectorAll(selector))) {
      if (isHidden(node)) continue;
      parts.push(visibleText(node));
    }
  }
  return parts.join(" \n ");
}

function hasCaptcha(doc: Document): boolean {
  return Boolean(
    doc.querySelector(
      '#captcha, iframe[src*="captcha"], [data-testid*="captcha"], [aria-label*="captcha" i]',
    ),
  );
}

export function detectInterstitial(doc: Document, locationHref?: string): Interstitial | null {
  const href = normalizeText(locationHref ?? doc.location?.href ?? "");
  if (href && CHECKPOINT_URL_MARKERS.some((marker) => href.includes(normalizeText(marker)))) {
    return { kind: "checkpoint", reason: "Facebook checkpoint page" };
  }

  if (hasCaptcha(doc)) {
    return { kind: "checkpoint", reason: "Facebook checkpoint: CAPTCHA challenge" };
  }

  const bodyText = normalizeText(visibleText(doc.body ?? doc.documentElement));
  // Never scan the composer: the post text we just typed is not a checkpoint
  // signal (outcome.ts excludes it for the same reason).
  const editorText = normalizeText(findEditor(doc)?.textContent ?? "");
  const pageText = editorText ? bodyText.replace(editorText, " ") : bodyText;
  const containerText = normalizeText(collectContainerText(doc));

  for (const pattern of PATTERNS) {
    const haystack = pattern.strong ? pageText : containerText;
    for (const phrase of pattern.phrases) {
      if (haystack.includes(normalizeText(phrase))) {
        // The matched phrase is part of the reason so the dashboard shows why
        // the job stopped instead of a generic checkpoint message.
        return { kind: pattern.kind, reason: `${pattern.reason} (matched "${phrase}")` };
      }
    }
  }

  return null;
}
