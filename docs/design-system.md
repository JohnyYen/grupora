# Grupora design system

The dashboard uses a single dark theme defined as CSS custom properties in
`frontend/src/app/globals.css`. All screens are expected to consume these tokens and
the primitives in `frontend/src/components/ui.tsx` rather than hard-coding colors or
spacing.

## Tokens

Defined on `:root` in `globals.css`. `color-scheme: dark` is set so native controls
(selects, date inputs, scrollbars) match.

| Token | Role |
| --- | --- |
| `--bg`, `--bg-soft`, `--panel`, `--panel-2` | Background surfaces, lightest to most raised |
| `--border`, `--border-soft` | 1px separators (hard/soft) |
| `--text`, `--muted` | Primary and secondary text |
| `--accent`, `--accent-hover`, `--accent-soft` | Primary action color, hover, and tinted background |
| `--success`, `--warning`, `--danger`, `--info` + `-soft` variants | Status colors; text and tinted backgrounds |
| `--radius` | Card/panel corner radius (10px) |
| `--font`, `--mono` | Sans and monospace font stacks |

### Contrast (WCAG AA)

- `--text` (`#e6edf5`) on `--bg` (`#0b0f14`) ≈ 16:1 — passes.
- `--muted` (`#8fa3b8`) on `--panel` (`#121821`) ≈ 6.3:1 — passes for normal text and
  form labels.
- Status badges use the `-soft` tinted backgrounds with their status color as text and
  are used alongside text labels (never color alone). Automated contrast checking
  (axe) is a documented follow-up.

## Primitives (`components/ui.tsx`)

| Primitive | Purpose |
| --- | --- |
| `Button` | `primary` / `secondary` / `danger` / `ghost`; `loading` shows a spinner and sets `aria-busy`; `small` for dense rows |
| `Input` / `Textarea` / `Select` | Shared form controls with consistent focus ring |
| `Field` | Label + optional hint wrapper; the label is a real `<label>` for the control inside |
| `PageHeader` | Page `<h1>` + subtitle + action cluster |
| `Card` | Section container with optional title/actions and `aria-busy` |
| `Badge` | Status pill (`neutral`, `success`, `warning`, `danger`, `info`, `muted`) |
| `StatCard` | KPI tile |
| `Modal` | Accessible dialog: focus trap, Escape to close, focus restore, body scroll lock, nested-modal stack |
| `ConfirmDialog` | Accessible destructive confirmation built on `Modal` |
| `Spinner` / `ErrorBox` / `Notice` / `EmptyState` / `Pagination` | Feedback states |

### Feedback conventions

- **Loading**: `Spinner` for initial load; `Card busy` for background refetch.
- **Empty**: `EmptyState` with a `title`, an optional `hint`, and one primary `action`.
- **Error**: `ErrorBox` (`role="alert"`) inline; `Notice tone="error"` for recoverable
  action feedback.
- **Success**: `Notice tone="success"` with a dismiss button (`role="status"`).

## Layout and responsiveness

- **Desktop (`> 860px`)**: fixed left sidebar; a collapse toggle narrows it to an icon
  rail (state persisted in localStorage). Content is capped at `1180px`.
- **Mobile/tablet (`<= 860px`)**: a top bar with a hamburger opens the sidebar as an
  off-canvas drawer (backdrop + Escape + focus trap). Tables use `.table-wrap`
  horizontal scroll; modals constrain to `88vh` (94vh on small screens) and scroll
  internally.

## Accessibility conventions

- `:focus-visible` global outline; controls use `aria-label` where they are icon-only.
- `#main-content` is a programmatic focus target for the skip link.
- Modals and the drawer trap focus, restore focus on close, and close on Escape.
- Status is communicated with text labels plus color; async updates use `role="status"`
  or `role="alert"`.
- `prefers-reduced-motion: reduce` disables spinner animation and transitions.
