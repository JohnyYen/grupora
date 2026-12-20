import assert from "node:assert/strict";
import test from "node:test";
import { detectInterstitial } from "../src/content/interstitials.ts";
import { loadFixture } from "./helpers/dom.ts";

test("a normal group page has no interstitial, even when feed copy mentions retrying", () => {
  const { document } = loadFixture("fake-group-page.html");
  assert.equal(detectInterstitial(document), null);
});

test("ignores checkpoint wording inside the composer text", () => {
  const { document } = loadFixture("fake-group-page.html");
  const dialog = document.getElementById("composer-dialog");
  if (dialog) dialog.hidden = false;
  const editor = document.querySelector('[contenteditable="true"]');
  assert.ok(editor);
  editor.textContent = "How to spot a captcha and a security check";
  assert.equal(detectInterstitial(document), null);
});

test("detects a checkpoint page by URL", () => {
  const { document } = loadFixture(
    "checkpoint-page.html",
    "https://www.facebook.com/checkpoint/1501092823525282/",
  );
  const found = detectInterstitial(document);
  assert.ok(found);
  assert.equal(found.kind, "checkpoint");
});

test("detects a CAPTCHA challenge without a checkpoint URL", () => {
  const { document } = loadFixture("checkpoint-page.html");
  const found = detectInterstitial(document);
  assert.ok(found);
  assert.equal(found.kind, "checkpoint");
  assert.match(found.reason, /CAPTCHA|checkpoint/i);
});

test("detects an automated-behavior warning", () => {
  const { document } = loadFixture("automated-warning.html");
  const found = detectInterstitial(document);
  assert.ok(found);
  assert.equal(found.kind, "automated_warning");
});

test("detects a rate-limit notice inside an alert container", () => {
  const { document } = loadFixture("rate-limit.html");
  const found = detectInterstitial(document);
  assert.ok(found);
  assert.equal(found.kind, "rate_limit");
});

test("does not treat benign page copy as a rate limit", () => {
  const { document } = loadFixture("fake-group-page.html");
  // The feed contains "try again later" outside any alert/dialog container.
  assert.equal(detectInterstitial(document), null);
});

test("checkpoint wins over other signals on the same page", () => {
  const { document } = loadFixture("checkpoint-page.html");
  document.body.insertAdjacentHTML(
    "beforeend",
    '<div role="alert">You are posting too fast</div>',
  );
  const found = detectInterstitial(document);
  assert.ok(found);
  assert.equal(found.kind, "checkpoint");
});

test("ignores checkpoint wording inside hidden Facebook templates", () => {
  const { document } = loadFixture("fake-group-page.html");
  document.body.insertAdjacentHTML(
    "beforeend",
    '<div aria-hidden="true"><span>Confirm your identity to continue</span></div>' +
      "<div hidden><p>We need to confirm it's you - security check</p></div>",
  );
  assert.equal(detectInterstitial(document), null);
});

test("the checkpoint reason names the matched phrase", () => {
  const { document } = loadFixture("fake-group-page.html");
  document.body.insertAdjacentHTML("beforeend", "<p>Please confirm your identity</p>");
  const found = detectInterstitial(document);
  assert.ok(found);
  assert.equal(found.kind, "checkpoint");
  assert.match(found.reason, /confirm your identity/);
});
