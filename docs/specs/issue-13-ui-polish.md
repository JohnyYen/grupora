# Issue #13: General UI/UX polish

## Goal

Deliver a coherent, well-tested slice of the broad UI/UX polish described in issue #13:
document the design tokens and primitives, make the shell responsive (mobile drawer +
desktop collapse), replace native `window.confirm` for destructive actions with an
accessible confirmation dialog, standardize feedback states, and add Playwright smoke
coverage for desktop/mobile/keyboard flows. The issue explicitly allows a complete
slice with the remainder documented as follow-ups.

## Non-goals and boundaries

- No locale file changes; all user-facing strings stay in the existing English style.
- No rewrite of the flows owned by concurrent issues: image upload (#10) and post
  status discoverability (#11). The post editor modal is not restructured.
- No backend contract changes.
- Do not merge the PR or close the issue.

## Acceptance criteria (binding, from the issue)

1. Design tokens/primitives are documented and used consistently.
2. All main pages are usable at desktop and mobile widths (drawer/collapse, tables
   scroll, modals fit small viewports).
3. Primary/secondary/destructive actions and next-step guidance are explicit;
   destructive actions require clear confirmation.
4. Keyboard-only navigation works; modals/forms have focus states, labels, focus trap
   and restore, ESC; contrast meets WCAG AA; reduced motion is respected.
5. Loading/empty/success/error states follow a consistent pattern.
6. Automated UI/e2e smoke tests cover main screens on desktop and mobile; known
   follow-ups are documented.

## Design decisions

- **Design tokens** already live in `frontend/src/app/globals.css` `:root`. Document
  them in `docs/design-system.md` and add a `prefers-reduced-motion` guard rather than
  introducing a token pipeline (no build-time theme generation in this repo).
- **Responsive shell**: implement a mobile drawer (top bar + hamburger, off-canvas
  sidebar with backdrop, ESC + focus trap + focus restore) and a desktop collapse
  toggle (persisted in localStorage) in `(dashboard)/layout.tsx`. The single `<aside>`
  is reused for both, so nav labels/active state stay consistent.
- **Accessible confirmation**: add a reusable `ConfirmDialog` primitive on top of the
  existing `Modal` (which already provides focus trap, ESC, focus restore and a modal
  stack). Convert the destructive `window.confirm` calls on the Groups page (delete)
  and Settings page (disconnect/delete account). Posts and campaign-cancel conversions
  are deferred to avoid touching files owned by concurrent issues (#10/#11) or to keep
  the slice bounded; they are listed as follow-ups.
- **Focus target for skip link**: add `tabIndex={-1}` to `#main-content` so activating
  the skip link moves focus, and suppress the resulting focus outline.
- **Reduced motion**: disable spinner animation and transitions under
  `prefers-reduced-motion: reduce`.
- **Feedback states**: reuse the existing `Spinner` / `EmptyState` / `ErrorBox` /
  `Notice` primitives and document their conventions; no new toast system.

## Contracts

- `ConfirmDialog({ open, title, message, confirmLabel, cancelLabel, destructive, busy, onConfirm, onCancel })` — renders the existing `Modal`; Escape/backdrop click call `onCancel` (disabled while `busy`).
- Sidebar drawer opens/closes via `aria-expanded` + `aria-controls` on the hamburger, and reflects the open state with a `.open` class on the `<aside id="app-sidebar">`.
- Desktop collapse persists `grupora.sidebar.collapsed` in localStorage (`"0"`/`"1"`); collapsed nav links and sign-out keep their accessible name via `aria-label`.

## Risks

- The drawer reuses the modal focus-trap pattern; only one drawer exists so no stack is needed.
- `settings.spec.ts` previously accepted a native `dialog` event for account deletion; that test is updated to assert the new modal confirmation.
- Collapse is a visual enhancement on top of the existing fixed sidebar; the default remains expanded, so existing tests are unaffected.

## Traceability

| Requirement | Implementation / proof |
| --- | --- |
| Tokens documented | `docs/design-system.md`; `globals.css` header comment |
| Main pages usable at both widths | Responsive drawer + collapse; `responsive.spec.ts` desktop loop + mobile drawer tests |
| Destructive confirmation | `ConfirmDialog`; Groups delete + Settings disconnect/delete; `groups.spec.ts` + `settings.spec.ts` |
| Keyboard, focus, ESC, reduced motion | Modal focus trap (existing), drawer focus trap, skip-link focus target, `prefers-reduced-motion`; `responsive.spec.ts` keyboard/modal tests |
| Consistent loading/empty/error/success | Existing primitives reused + documented |
| Desktop/mobile smoke coverage | `e2e/tests/responsive.spec.ts` |
