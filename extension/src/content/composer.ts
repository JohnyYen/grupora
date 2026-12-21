import {
  COMPOSER_DIALOG_SELECTORS,
  CREATE_POST_TEXTS,
  EDITOR_SELECTORS,
  SUBMIT_SELECTORS,
  SUBMIT_TEXTS,
  matchesAnyText,
  normalizeText,
} from "./selectors.ts";

/**
 * Composer automation primitives. Everything here works on a plain Document so
 * it can be unit-tested against a local fake group page without chrome APIs.
 */

export interface DataTransferLike {
  items?: { add(file: File): void };
  files?: FileList | File[];
  setData?(format: string, data: string): void;
  getData?(format: string): string;
}

export interface ComposerDeps {
  doc: Document;
  now(): number;
  sleep(ms: number): Promise<void>;
  timeoutMs: number;
  /** Absolute epoch ms for the whole job; individual waits never outlive it. */
  deadline?: number;
  createDataTransfer?: () => DataTransferLike;
  log?(message: string, data?: unknown): void;
}

export type FillStrategy = "paste" | "insertText" | "textContent";

export type OpenComposerResult = "opened" | "already_open" | "timeout";

const POLL_MS = 250;
const FILL_VERIFY_MS = 3_000;

export function isVisible(element: Element): boolean {
  if (element.closest("[hidden]")) return false;
  if (element.getAttribute("aria-hidden") === "true") return false;
  const view = element.ownerDocument.defaultView;
  const style = view ? view.getComputedStyle(element) : null;
  if (!style) return true;
  return style.display !== "none" && style.visibility !== "hidden";
}

function htmlElementCtor(doc: Document): typeof HTMLElement | null {
  return (doc.defaultView?.HTMLElement as typeof HTMLElement | undefined) ?? null;
}

function viewEventCtor(doc: Document): typeof Event {
  const view = doc.defaultView as (Window & typeof globalThis) | null;
  return (view?.Event as typeof Event | undefined) ?? Event;
}

function createInputEvent(doc: Document, init: InputEventInit): Event {
  const view = doc.defaultView as (Window & typeof globalThis) | null;
  if (view?.InputEvent) return new view.InputEvent("input", init);
  return new (viewEventCtor(doc))("input", { bubbles: init.bubbles });
}

function createPlainEvent(doc: Document, type: string): Event {
  return new (viewEventCtor(doc))(type, { bubbles: true });
}

function firstVisible(doc: Document, selectors: readonly string[]): HTMLElement | null {
  const ctor = htmlElementCtor(doc);
  if (!ctor) return null;
  for (const selector of selectors) {
    for (const element of Array.from(doc.querySelectorAll(selector))) {
      if (element instanceof ctor && isVisible(element)) return element;
    }
  }
  return null;
}

export function findEditor(doc: Document): HTMLElement | null {
  return firstVisible(doc, EDITOR_SELECTORS);
}

/** The post composer's editor: only editors inside an opened composer dialog. */
export function findComposerEditor(doc: Document): HTMLElement | null {
  return firstVisible(doc, COMPOSER_DIALOG_SELECTORS);
}

export function findCreatePostButton(doc: Document): HTMLElement | null {
  const ctor = htmlElementCtor(doc);
  if (!ctor) return null;
  const candidates = Array.from(doc.querySelectorAll('[role="button"], button'));
  for (const element of candidates) {
    if (!(element instanceof ctor) || !isVisible(element)) continue;
    const label = `${element.getAttribute("aria-label") ?? ""} ${element.textContent ?? ""}`;
    if (matchesAnyText(label, CREATE_POST_TEXTS)) return element;
  }
  return null;
}

export function findSubmitButton(doc: Document): HTMLElement | null {
  const direct = firstVisible(doc, SUBMIT_SELECTORS);
  if (direct) return direct;
  const ctor = htmlElementCtor(doc);
  if (!ctor) return null;
  const candidates = Array.from(doc.querySelectorAll('[role="button"], button'));
  for (const element of candidates) {
    if (!(element instanceof ctor) || !isVisible(element)) continue;
    const label = normalizeText(
      `${element.getAttribute("aria-label") ?? ""} ${element.textContent ?? ""}`.trim(),
    );
    if (SUBMIT_TEXTS.some((text) => label === normalizeText(text))) return element;
  }
  return null;
}

function firstMediaInput(
  inputs: readonly HTMLInputElement[],
  allowSingle: boolean,
): HTMLInputElement | null {
  let single: HTMLInputElement | null = null;
  for (const input of inputs) {
    const accept = input.getAttribute("accept") ?? "";
    if (!accept.includes("image")) continue;
    // The composer's media input is multi-file; single-image inputs are
    // profile, cover and comment uploaders.
    if (input.multiple) return input;
    if (allowSingle) single ??= input;
  }
  return single;
}

export function findFileInput(doc: Document): HTMLInputElement | null {
  const dialog = findComposerEditor(doc)?.closest('[role="dialog"]');
  if (dialog) {
    const scoped = firstMediaInput(
      Array.from(dialog.querySelectorAll<HTMLInputElement>('input[type="file"]')),
      true,
    );
    if (scoped) return scoped;
  }
  // Facebook may keep the composer input outside the dialog element, but the
  // page is full of decoy uploaders: only a multi-file image input is trusted
  // out there, and none at all is better than silently attaching to the wrong one.
  return firstMediaInput(
    Array.from(doc.querySelectorAll<HTMLInputElement>('input[type="file"]')),
    false,
  );
}

async function waitUntil(
  deps: ComposerDeps,
  probe: () => boolean,
  windowMs = deps.timeoutMs,
): Promise<boolean> {
  const requested = deps.now() + windowMs;
  const deadline = deps.deadline === undefined ? requested : Math.min(requested, deps.deadline);
  for (;;) {
    if (probe()) return true;
    if (deps.now() >= deadline) return false;
    await deps.sleep(POLL_MS);
  }
}

/**
 * Clicks the "Write something" entry point if the composer is not already open.
 *
 * Two things are deliberately strict here:
 * - the entry point (or a dialog editor) is awaited because the tab-runner
 *   starts the job as soon as the content script answers, which on Facebook's
 *   SPA can be seconds before the feed paints the composer;
 * - only a dialog editor counts as the composer. The bare contenteditables in
 *   a group feed are comment boxes, and filling one would post a comment.
 */
export async function openComposer(deps: ComposerDeps): Promise<OpenComposerResult> {
  if (findComposerEditor(deps.doc)) return "already_open";
  const appeared = await waitUntil(
    deps,
    () => findComposerEditor(deps.doc) !== null || findCreatePostButton(deps.doc) !== null,
  );
  if (!appeared) return "timeout";
  if (findComposerEditor(deps.doc)) return "already_open";
  const button = findCreatePostButton(deps.doc);
  if (!button) return "timeout";
  deps.log?.("composer: opening via create-post button");
  button.click();
  const opened = await waitUntil(deps, () => findComposerEditor(deps.doc) !== null);
  return opened ? "opened" : "timeout";
}

function createPasteEvent(doc: Document, dataTransfer: DataTransferLike): Event {
  const view = doc.defaultView as (Window & typeof globalThis) | null;
  let event: Event;
  try {
    event = view?.ClipboardEvent
      ? new view.ClipboardEvent("paste", {
          bubbles: true,
          cancelable: true,
          clipboardData: dataTransfer as DataTransfer,
        })
      : createPlainEvent(doc, "paste");
  } catch {
    event = createPlainEvent(doc, "paste");
  }
  if (!(event as ClipboardEvent).clipboardData) {
    Object.defineProperty(event, "clipboardData", { value: dataTransfer });
  }
  return event;
}

function applyFillStrategy(
  deps: ComposerDeps,
  editor: HTMLElement,
  text: string,
  strategy: FillStrategy,
): boolean {
  const doc = deps.doc;
  editor.focus();
  if (strategy === "paste") {
    const dataTransfer = deps.createDataTransfer?.();
    if (!dataTransfer?.setData) return false;
    dataTransfer.setData("text/plain", text);
    editor.dispatchEvent(createPasteEvent(doc, dataTransfer));
    return true;
  }
  if (strategy === "insertText") {
    if (typeof doc.execCommand !== "function") return false;
    try {
      return doc.execCommand("insertText", false, text);
    } catch {
      return false;
    }
  }
  editor.textContent = text;
  editor.dispatchEvent(
    createInputEvent(doc, { bubbles: true, inputType: "insertText", data: text }),
  );
  return true;
}

function editorHasText(editor: HTMLElement, expected: string): boolean {
  const wanted = normalizeText(expected).slice(0, 40);
  if (!wanted) return true;
  return normalizeText(editor.textContent).includes(wanted);
}

function waitForText(
  deps: ComposerDeps,
  editor: HTMLElement,
  text: string,
): Promise<boolean> {
  return waitUntil(deps, () => editorHasText(editor, text), FILL_VERIFY_MS);
}

/**
 * Types the post text into the editor. Tries a synthetic paste (the most
 * compatible with Facebook's rich editor), then execCommand, then a direct
 * textContent assignment as the last resort; each attempt is verified.
 */
export async function fillText(
  deps: ComposerDeps,
  editor: HTMLElement,
  text: string,
): Promise<FillStrategy | null> {
  const strategies: FillStrategy[] = ["paste", "insertText", "textContent"];
  for (const strategy of strategies) {
    if (!applyFillStrategy(deps, editor, text, strategy)) continue;
    if (await waitForText(deps, editor, text)) {
      deps.log?.("composer: text filled", { strategy });
      return strategy;
    }
    deps.log?.("composer: fill strategy did not take", { strategy });
  }
  return null;
}

/** Attaches files through the hidden file input using a DataTransfer, like a real paste/drop. */
export function attachFiles(
  input: HTMLInputElement,
  files: readonly File[],
  createDataTransfer?: () => DataTransferLike,
): boolean {
  if (files.length === 0) return true;
  try {
    const dataTransfer = createDataTransfer?.();
    if (!dataTransfer?.items) return false;
    for (const file of files) dataTransfer.items.add(file);
    const fileList = dataTransfer.files ?? [];
    try {
      input.files = fileList as FileList;
    } catch {
      Object.defineProperty(input, "files", { configurable: true, value: fileList });
    }
    input.dispatchEvent(createPlainEvent(input.ownerDocument, "input"));
    input.dispatchEvent(createPlainEvent(input.ownerDocument, "change"));
    return true;
  } catch {
    return false;
  }
}

export function isSubmitEnabled(button: HTMLElement): boolean {
  if (button.getAttribute("aria-disabled") === "true") return false;
  if (button.tagName === "BUTTON" && (button as HTMLButtonElement).disabled) return false;
  return true;
}

/** Waits for the submit button to become enabled (Facebook enables it once the post has text). */
export async function waitForSubmitEnabled(
  deps: ComposerDeps,
  button: HTMLElement,
): Promise<boolean> {
  return waitUntil(deps, () => isSubmitEnabled(button));
}
