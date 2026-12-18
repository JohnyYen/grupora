# Issue #10: Upload images while creating a post

## Goal

Let users attach images from the New post modal before explicitly creating a draft, while preserving the existing post/media contracts and edit flow.

## Requirements and acceptance criteria

- The Images field and upload input are visible in the New post modal before a draft exists.
- Selecting one or more images uploads them immediately and shows upload feedback and attached-image previews.
- Uploading from a new post creates a draft automatically with the entered title and content; those form values remain available for subsequent edits.
- A failed media upload can be retried against the same automatically created draft rather than creating another draft.
- A selection may contain multiple images, but the post cannot exceed the existing 10-image limit.
- The message “Save the draft first to attach images.” is removed.
- Existing edit, add/remove, file type, size, maximum-count, and checksum behavior remains unchanged.
- Automated coverage proves upload-before-explicit-save, persistence, retry behavior, and multi-file handling.

## Design decisions

- Keep the existing authenticated `POST /posts` and `POST /posts/{post_id}/media` contracts. On the first image selection only, create a draft with the current title/content, retain its returned `Post` in editor state, then upload selected files sequentially through the existing media endpoint.
- Require a non-blank title before the first image-triggered draft creation. This avoids creating a draft that the current post API cannot validly represent.
- Retain the created post in editor state even when one upload fails. A retry in the still-open modal therefore reuses the same post ID; successful uploads before a later failure remain attached and visible.
- Keep the form's title/content state independent of refreshed post state so media refreshes do not overwrite user edits. The regular Save action continues to persist subsequent changes.
- Allow multi-file selection and reject a batch that would exceed 10 total images before creating a draft or uploading any file. The backend remains authoritative for accepted MIME/signature, maximum size, and checksums.
- Do not add a backend endpoint or change locale files.

## Contracts

- No API contract changes. New-post image upload uses the existing JSON post creation and multipart media upload endpoints.
- Failed media requests surface the existing API error message; retry is available after the input resets.

## Risks and boundaries

- A draft is intentionally created as soon as the first image upload is requested. If the media upload fails, the draft remains and can be saved or retried.
- The existing API has no idempotency key for an ambiguous network failure during the initial `POST /posts`; this change prevents duplicate drafts for ordinary upload retries after the draft response is received, but cannot resolve a server commit whose response is lost without a server-side idempotency contract.
- This change does not add media deduplication, alter backend validation/storage, change publishing, or modify translations.

## Traceability

| Requirement | Implementation / proof |
| --- | --- |
| Images available in New post and upload before explicit save | `frontend/src/app/(dashboard)/posts/page.tsx`; Playwright posts flow |
| Immediate upload, preserved title/content, preview, persisted media | Existing create/media endpoints; Playwright reload/edit assertions |
| Retry reuses draft after upload failure | Retained `editing` post ID; Playwright one-time upload failure/retry assertion |
| Multiple files up to 10 total | Frontend batch/count guard; Playwright multi-file and over-limit checks |
| Remove old instruction and preserve edit behavior | Posts editor; existing posts e2e and backend media validation tests |
