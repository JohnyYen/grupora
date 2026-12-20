import assert from "node:assert/strict";
import test from "node:test";
import { detectOutcome } from "../src/content/outcome.ts";
import { loadFixture } from "./helpers/dom.ts";

test("detects a successful publish toast", () => {
  const { document } = loadFixture("fake-group-page.html");
  const toast = document.createElement("div");
  toast.setAttribute("role", "alert");
  toast.textContent = "Your post is now published.";
  document.getElementById("toast-region")?.appendChild(toast);

  const outcome = detectOutcome(document);
  assert.equal(outcome.kind, "success");
});

test("treats pending moderator approval as a submitted post", () => {
  const { document } = loadFixture("fake-group-page.html");
  const toast = document.createElement("div");
  toast.setAttribute("role", "alert");
  toast.textContent = "Your post is pending approval.";
  document.getElementById("toast-region")?.appendChild(toast);

  const outcome = detectOutcome(document);
  assert.equal(outcome.kind, "success");
  if (outcome.kind === "success") assert.match(outcome.note ?? "", /approval/);
});

test("detects a Facebook error banner as failure", () => {
  const { document } = loadFixture("fake-group-page.html");
  const banner = document.getElementById("error-banner");
  assert.ok(banner);
  banner.hidden = false;
  banner.textContent = "Something went wrong. Your post couldn't be posted.";

  const outcome = detectOutcome(document);
  assert.equal(outcome.kind, "failure");
  if (outcome.kind === "failure") assert.match(outcome.reason, /facebook_error/);
});

test("reports pending while the composer stays open with no signal", () => {
  const { document } = loadFixture("fake-group-page.html");
  const dialog = document.getElementById("composer-dialog");
  assert.ok(dialog);
  dialog.hidden = false;

  assert.equal(detectOutcome(document).kind, "pending");
});

test("a closed composer without a toast is unverified, not success", () => {
  const { document } = loadFixture("fake-group-page.html");
  // Dialog stays hidden and no editor is visible: a block page or an unworded
  // error looks the same, so the outcome must not be reported as published.
  assert.equal(detectOutcome(document).kind, "uncertain");
});

test("a post visible in the feed is a success even while another editor exists", () => {
  const { document } = loadFixture("fake-group-page.html");
  const dialog = document.getElementById("composer-dialog");
  assert.ok(dialog);
  dialog.hidden = false;
  const editor = document.querySelector('[contenteditable="true"]') as HTMLElement | null;
  assert.ok(editor);
  editor.textContent = "text still in the composer";
  document.body.insertAdjacentHTML(
    "beforeend",
    "<article><p>Marker text published in the group</p></article>",
  );

  const outcome = detectOutcome(document, { editor, postText: "Marker text published in the group" });
  assert.equal(outcome.kind, "success");
});

test("a detached composer editor without feed text is unverified", () => {
  const { document } = loadFixture("fake-group-page.html");
  const orphan = document.createElement("div");
  orphan.setAttribute("contenteditable", "true");
  orphan.textContent = "orphan";

  const outcome = detectOutcome(document, { editor: orphan, postText: "never posted" });
  assert.equal(outcome.kind, "uncertain");
});
