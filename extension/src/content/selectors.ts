/** DOM selector and copy heuristics for Facebook's group composer, kept in one place. */

export function normalizeText(value: string | null | undefined): string {
  return (value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function matchesAnyText(value: string | null | undefined, needles: readonly string[]): boolean {
  const normalized = normalizeText(value);
  if (!normalized) return false;
  return needles.some((needle) => normalized.includes(normalizeText(needle)));
}

/** Buttons/rows that open the composer, in English and Spanish. */
export const CREATE_POST_TEXTS = [
  "write something",
  "create post",
  "create a post",
  "start a post",
  "what's on your mind",
  "escribí algo",
  "escribe algo",
  "crear publicacion",
  "crear publicación",
  "que estas pensando",
  "¿qué estás pensando?",
];

/**
 * Editors that belong to the composer dialog opened from the group entry point.
 * On a group page the bare contenteditables in the feed are comment boxes, so
 * only dialog-scoped editors may be treated as the post composer.
 */
export const COMPOSER_DIALOG_SELECTORS = [
  '[role="dialog"] [contenteditable="true"][role="textbox"]',
  '[role="dialog"] [contenteditable="true"]',
];

export const EDITOR_SELECTORS = [
  ...COMPOSER_DIALOG_SELECTORS,
  '[contenteditable="true"][role="textbox"]',
  '[contenteditable="true"][data-lexical-editor="true"]',
  'div[contenteditable="true"]',
];

export const DIALOG_SELECTORS = ['[role="dialog"]', '[aria-modal="true"]'];

export const FILE_INPUT_SELECTORS = [
  'input[type="file"][accept*="image"]',
  'input[type="file"][accept*="video"]',
  'input[type="file"]',
];

export const SUBMIT_TEXTS = ["post", "publish", "publicar", "postear"];

export const SUBMIT_SELECTORS = [
  '[role="dialog"] [aria-label="Post"]',
  '[role="dialog"] [aria-label="Publicar"]',
  '[aria-label="Post"]',
  '[aria-label="Publicar"]',
];
