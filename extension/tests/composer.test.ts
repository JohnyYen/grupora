import assert from "node:assert/strict";
import test from "node:test";
import {
  attachFiles,
  fillText,
  findCreatePostButton,
  findEditor,
  findFileInput,
  findSubmitButton,
  isSubmitEnabled,
  openComposer,
  waitForSubmitEnabled,
} from "../src/content/composer.ts";
import { FakeClock } from "./helpers/clock.ts";
import { loadFixture, fixtureWindow, plain } from "./helpers/dom.ts";
import { FakeDataTransfer } from "./helpers/fakes.ts";

function composerDeps(document: Document, clock: FakeClock, timeoutMs = 5_000) {
  return {
    doc: document,
    now: clock.now,
    sleep: clock.sleep,
    timeoutMs,
    createDataTransfer: () => new FakeDataTransfer(),
  };
}

test("finds the create-post entry point and opens the composer", async () => {
  const { document, window } = loadFixture("fake-group-page.html");
  const clock = new FakeClock();
  const deps = composerDeps(document, clock);

  assert.ok(findCreatePostButton(document));
  assert.equal(findEditor(document), null);

  assert.equal(await openComposer(deps), "opened");
  assert.ok(findEditor(document));
  assert.equal(fixtureWindow(window).__forcePostError, false);
});

test("openComposer reports timeout when no entry point exists", async () => {
  const { document } = loadFixture("checkpoint-page.html");
  const clock = new FakeClock();
  assert.equal(await openComposer(composerDeps(document, clock)), "timeout");
});

test("openComposer waits for the entry point to render after the page loads", async () => {
  const { document } = loadFixture("fake-group-page.html");
  const button = document.getElementById("create-post-btn");
  assert.ok(button);
  // The SPA paints the feed after the content script is already answering.
  button.remove();
  const clock = new FakeClock();
  const deps = composerDeps(document, clock);
  const startedAt = clock.now();
  const sleep = deps.sleep;
  deps.sleep = async (ms) => {
    await sleep(ms);
    if (!button.isConnected && clock.now() - startedAt >= 1_500) {
      document.querySelector('[role="main"]')?.append(button);
    }
  };

  assert.equal(await openComposer(deps), "opened");
  assert.ok(findEditor(document));
});

test("openComposer notices a composer dialog that renders on its own while waiting", async () => {
  const { document } = loadFixture("fake-group-page.html");
  document.getElementById("create-post-btn")?.remove();
  const clock = new FakeClock();
  const deps = composerDeps(document, clock);
  const startedAt = clock.now();
  const sleep = deps.sleep;
  deps.sleep = async (ms) => {
    await sleep(ms);
    if (!findEditor(document) && clock.now() - startedAt >= 1_000) {
      const dialog = document.createElement("div");
      dialog.setAttribute("role", "dialog");
      const editor = document.createElement("div");
      editor.setAttribute("contenteditable", "true");
      editor.setAttribute("role", "textbox");
      dialog.append(editor);
      document.querySelector('[role="main"]')?.append(dialog);
    }
  };

  assert.equal(await openComposer(deps), "already_open");
});

test("openComposer ignores a comment box and opens the post composer instead", async () => {
  const { document } = loadFixture("fake-group-page.html");
  // A group feed has visible comment boxes before the composer is opened.
  const commentBox = document.createElement("div");
  commentBox.setAttribute("contenteditable", "true");
  commentBox.setAttribute("role", "textbox");
  commentBox.setAttribute("aria-label", "Comment as John");
  document.querySelector('[role="main"]')?.append(commentBox);

  const opened = await openComposer(composerDeps(document, new FakeClock()));
  assert.equal(opened, "opened");
  const editor = findEditor(document);
  assert.ok(editor);
  assert.equal(editor.closest('[role="dialog"]')?.id, "composer-dialog");
});

test("fills the editor through the paste strategy", async () => {
  const { document } = loadFixture("fake-group-page.html");
  const clock = new FakeClock();
  const deps = composerDeps(document, clock);
  await openComposer(deps);
  const editor = findEditor(document);
  assert.ok(editor);

  const strategy = await fillText(deps, editor, "Scheduled post for the group");
  assert.equal(strategy, "paste");
  assert.match(editor.textContent ?? "", /Scheduled post for the group/);
});

test("falls back to direct text when paste is not handled", async () => {
  const { document } = loadFixture("fake-group-page.html");
  const clock = new FakeClock();
  const deps = composerDeps(document, clock);
  await openComposer(deps);
  const editor = findEditor(document);
  assert.ok(editor);

  // Replace the editor with one that has no paste handler, like an editor that
  // ignores synthetic paste events.
  const coldEditor = document.createElement("div");
  coldEditor.setAttribute("contenteditable", "true");
  coldEditor.setAttribute("role", "textbox");
  editor.replaceWith(coldEditor);

  const strategy = await fillText(deps, coldEditor, "Fallback text");
  assert.equal(strategy, "textContent");
  assert.equal(coldEditor.textContent, "Fallback text");
});

test("attaches media through the file input with a DataTransfer", async () => {
  const { document, window } = loadFixture("fake-group-page.html");
  const clock = new FakeClock();
  const deps = composerDeps(document, clock);
  await openComposer(deps);

  const input = findFileInput(document);
  assert.ok(input);
  const files = [
    new File([new Uint8Array([1, 2, 3])], "photo.png", { type: "image/png" }),
    new File([new Uint8Array([4, 5])], "second.jpg", { type: "image/jpeg" }),
  ];
  assert.equal(attachFiles(input, files, deps.createDataTransfer), true);
  assert.deepEqual(plain(fixtureWindow(window).__attachedFiles), [
    { name: "photo.png", type: "image/png" },
    { name: "second.jpg", type: "image/jpeg" },
  ]);
});

test("findFileInput prefers the composer dialog over the page's decoy uploaders", async () => {
  const { document } = loadFixture("fake-group-page.html");
  const deps = composerDeps(document, new FakeClock());
  await openComposer(deps);

  // The profile/cover inputs come first in the document and accept images too.
  assert.ok(document.getElementById("profile-photo-input"));
  assert.equal(findFileInput(document)?.id, "photo-input");
});

test("findFileInput falls back to a multi-file media input outside the dialog", async () => {
  const { document } = loadFixture("fake-group-page.html");
  const deps = composerDeps(document, new FakeClock());
  await openComposer(deps);
  document.getElementById("photo-input")?.remove();
  document.getElementById("video-input")?.remove();

  const globalInput = document.createElement("input");
  globalInput.type = "file";
  globalInput.id = "global-media-input";
  globalInput.multiple = true;
  globalInput.accept = "image/*,video/*";
  document.body.append(globalInput);

  assert.equal(findFileInput(document)?.id, "global-media-input");
});

test("findFileInput never returns a single-image uploader as the media input", async () => {
  const { document } = loadFixture("fake-group-page.html");
  const deps = composerDeps(document, new FakeClock());
  await openComposer(deps);
  document.getElementById("photo-input")?.remove();
  document.getElementById("video-input")?.remove();

  // Only the profile/cover decoys remain: no media target is better than the wrong one.
  assert.equal(findFileInput(document), null);
});

test("attachFiles reports failure when no DataTransfer is available", () => {
  const { document } = loadFixture("fake-group-page.html");
  const input = findFileInput(document);
  assert.ok(input);
  const file = new File([new Uint8Array([1])], "photo.png", { type: "image/png" });
  assert.equal(attachFiles(input, [file], undefined), false);
});

test("the submit button enables only after the text is filled", async () => {
  const { document } = loadFixture("fake-group-page.html");
  const clock = new FakeClock();
  const deps = composerDeps(document, clock);
  await openComposer(deps);
  const editor = findEditor(document);
  assert.ok(editor);

  const button = findSubmitButton(document);
  assert.ok(button);
  assert.equal(isSubmitEnabled(button), false);

  await fillText(deps, editor, "Ready to post");
  assert.equal(isSubmitEnabled(button), true);
  assert.equal(await waitForSubmitEnabled(deps, button), true);
});
