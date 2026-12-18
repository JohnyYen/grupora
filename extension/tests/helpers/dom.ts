import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";

export interface LoadedPage {
  dom: JSDOM;
  window: JSDOM["window"];
  document: Document;
}

/** Loads a local HTML fixture. Tests never touch facebook.com. */
export function loadFixture(
  name: string,
  url = "https://www.facebook.com/groups/123456789/",
): LoadedPage {
  const path = fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url));
  const html = readFileSync(path, "utf8");
  const dom = new JSDOM(html, {
    url,
    runScripts: "dangerously",
    pretendToBeVisual: true,
  });
  return { dom, window: dom.window, document: dom.window.document };
}

/** The fixture scripts attach their simulation hooks to window; tests read them through this. */
export function fixtureWindow(window: JSDOM["window"]): Record<string, unknown> {
  return window as unknown as Record<string, unknown>;
}

/** Values produced inside the jsdom realm have foreign prototypes; normalize for deepEqual. */
export function plain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
