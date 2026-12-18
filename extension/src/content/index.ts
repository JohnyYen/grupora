import { executeJob, type FlowPayload } from "./flow.ts";

/** Content script glue: chrome messaging around the testable flow. */

chrome.runtime.onMessage.addListener(
  (message: unknown, _sender, sendResponse: (response?: unknown) => void) => {
    const request = message as { type?: string } | null;
    if (request?.type === "ping") {
      sendResponse({ ready: true });
      return false;
    }
    if (request?.type === "executeJob") {
      const payload = message as FlowPayload;
      executeJob(
        {
          doc: document,
          locationHref: location.href,
          now: () => Date.now(),
          sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
          createDataTransfer: () => new DataTransfer(),
          log: (text, data) => console.debug("[grupora]", text, data ?? ""),
        },
        payload,
      )
        .then((result) => sendResponse(result))
        .catch((error: unknown) =>
          sendResponse({
            outcome: "requires_action",
            reason: `content_error: ${error instanceof Error ? error.message : String(error)}`,
          }),
        );
      return true;
    }
    return false;
  },
);
