import assert from "node:assert/strict";
import test from "node:test";
import { executeJob, urlMatchesGroup } from "../src/content/flow.ts";
import type { Job } from "../src/shared/types.ts";
import { FakeClock } from "./helpers/clock.ts";
import { fixtureWindow, loadFixture, plain } from "./helpers/dom.ts";
import { FakeDataTransfer } from "./helpers/fakes.ts";

const GROUP_URL = "https://www.facebook.com/groups/123456789/";

function makeJob(overrides: Partial<Job> = {}): Job {
  return {
    targetId: "target-1",
    group: { id: "g1", name: "Grupora Test Group", url: GROUP_URL },
    post: { text: "Scheduled post from Grupora", media: [] },
    ...overrides,
  };
}

function flowDeps(document: Document, clock: FakeClock, locationHref = GROUP_URL) {
  return {
    doc: document,
    locationHref,
    now: clock.now,
    sleep: clock.sleep,
    createDataTransfer: () => new FakeDataTransfer(),
  };
}

test("urlMatchesGroup compares the group segment regardless of host or sub-path", () => {
  assert.equal(urlMatchesGroup(GROUP_URL, GROUP_URL), true);
  assert.equal(urlMatchesGroup("https://facebook.com/groups/123456789/posts/1", GROUP_URL), true);
  assert.equal(urlMatchesGroup("https://www.facebook.com/groups/987654321/", GROUP_URL), false);
  assert.equal(urlMatchesGroup("https://www.facebook.com/groups/my-slug/", "https://facebook.com/groups/my-slug"), true);
  assert.equal(urlMatchesGroup("not a url", GROUP_URL), false);
  assert.equal(urlMatchesGroup(GROUP_URL, ""), false);
});

test("publishes a text post with media through the fake group page", async () => {
  const { document, window } = loadFixture("fake-group-page.html");
  const clock = new FakeClock();
  const result = await executeJob(flowDeps(document, clock), {
    job: makeJob(),
    media: [{ fileName: "photo.png", mimeType: "image/png", base64: "aGVsbG8=" }],
    timeoutMs: 30_000,
  });

  assert.deepEqual(result, { outcome: "published", reason: "post published" });
  assert.deepEqual(plain(fixtureWindow(window).__attachedFiles), [
    { name: "photo.png", type: "image/png" },
  ]);
});

test("a checkpoint injected after submit stops the job with requires_action", async () => {
  const { document, window } = loadFixture("fake-group-page.html");
  fixtureWindow(window).__onPostClick = () => {
    document.body.innerHTML =
      '<div role="dialog"><h1>Help us confirm it\'s you</h1></div>';
  };

  const result = await executeJob(flowDeps(document, new FakeClock()), {
    job: makeJob(),
    media: [],
    timeoutMs: 30_000,
  });

  assert.equal(result.outcome, "requires_action");
  assert.match(result.reason ?? "", /checkpoint|confirm/i);
});

test("a checkpoint already on the page is detected before doing anything", async () => {
  const { document } = loadFixture("checkpoint-page.html");
  const result = await executeJob(
    flowDeps(document, new FakeClock(), "https://www.facebook.com/checkpoint/123/"),
    { job: makeJob(), media: [], timeoutMs: 30_000 },
  );
  assert.equal(result.outcome, "requires_action");
});

test("times out into timeout when the composer never closes", async () => {
  const { document, window } = loadFixture("fake-group-page.html");
  fixtureWindow(window).__keepComposerOpen = true;

  const clock = new FakeClock();
  const result = await executeJob(flowDeps(document, clock), {
    job: makeJob(),
    media: [],
    timeoutMs: 20_000,
  });

  assert.deepEqual(result, { outcome: "timeout", reason: "publish_timeout" });
  assert.ok(clock.now() >= Date.parse("2026-12-18T12:00:00Z") + 20_000);
});

test("keeps polling after the composer closes until the feed renders the post", async () => {
  const { document } = loadFixture("fake-group-page.html");
  // Facebook closes the dialog before the feed paints: no toast this time.
  document.getElementById("toast-region")?.remove();
  const clock = new FakeClock();
  const started = clock.now();
  const insertAt = started + 3_000;
  let inserted = false;
  const deps = {
    ...flowDeps(document, clock),
    sleep: async (ms: number) => {
      await clock.sleep(ms);
      if (!inserted && clock.now() >= insertAt) {
        inserted = true;
        document.body.insertAdjacentHTML(
          "beforeend",
          "<article><p>Scheduled post from Grupora</p></article>",
        );
      }
    },
  };

  const result = await executeJob(deps, { job: makeJob(), media: [], timeoutMs: 30_000 });

  assert.deepEqual(result, { outcome: "published", reason: "post visible in the group feed" });
  assert.equal(inserted, true);
  assert.ok(clock.now() - started < 10_000, "success must land inside the grace window");
});

test("a composer that closes with no feed post times out only after the grace window", async () => {
  const { document } = loadFixture("fake-group-page.html");
  document.getElementById("toast-region")?.remove();
  const clock = new FakeClock();
  const started = clock.now();

  const result = await executeJob(flowDeps(document, clock), {
    job: makeJob(),
    media: [],
    timeoutMs: 30_000,
  });

  assert.deepEqual(result, { outcome: "timeout", reason: "composer_closed_without_confirmation" });
  const elapsed = clock.now() - started;
  assert.ok(elapsed >= 10_000, `expected the grace window before giving up, got ${elapsed}ms`);
  assert.ok(elapsed < 30_000, "grace must not run until the global deadline");
});

test("the grace window never outlives the global deadline", async () => {
  const { document } = loadFixture("fake-group-page.html");
  document.getElementById("toast-region")?.remove();
  const clock = new FakeClock();
  const started = clock.now();

  const result = await executeJob(flowDeps(document, clock), {
    job: makeJob(),
    media: [],
    timeoutMs: 5_000,
  });

  assert.deepEqual(result, { outcome: "timeout", reason: "composer_closed_without_confirmation" });
  const elapsed = clock.now() - started;
  assert.ok(elapsed >= 5_000 && elapsed <= 5_500, `expected the deadline to cap the wait, got ${elapsed}ms`);
});

test("a login redirect is reported as requires_action without touching the page", async () => {
  const { document } = loadFixture("fake-group-page.html");
  const result = await executeJob(
    flowDeps(document, new FakeClock(), "https://www.facebook.com/login/?next=%2Fgroups%2F123456789"),
    { job: makeJob(), media: [], timeoutMs: 10_000 },
  );
  assert.deepEqual(result, { outcome: "requires_action", reason: "facebook_login_required" });
});

test("a mismatched group URL fails the job", async () => {
  const { document } = loadFixture("fake-group-page.html");
  const result = await executeJob(
    flowDeps(document, new FakeClock(), "https://www.facebook.com/groups/999/"),
    { job: makeJob(), media: [], timeoutMs: 10_000 },
  );
  assert.deepEqual(result, { outcome: "failed", reason: "group_url_mismatch" });
});

test("a missing file input fails media jobs", async () => {
  const { document } = loadFixture("fake-group-page.html");
  document.getElementById("photo-input")?.remove();
  document.getElementById("video-input")?.remove();

  const result = await executeJob(flowDeps(document, new FakeClock()), {
    job: makeJob(),
    media: [{ fileName: "photo.png", mimeType: "image/png", base64: "aGVsbG8=" }],
    timeoutMs: 10_000,
  });
  assert.deepEqual(result, { outcome: "failed", reason: "media_input_not_found" });
});

test("a Facebook error banner is reported as failed", async () => {
  const { document, window } = loadFixture("fake-group-page.html");
  fixtureWindow(window).__forcePostError = true;

  const result = await executeJob(flowDeps(document, new FakeClock()), {
    job: makeJob(),
    media: [],
    timeoutMs: 10_000,
  });
  assert.equal(result.outcome, "failed");
  assert.match(result.reason ?? "", /facebook_error/);
});
