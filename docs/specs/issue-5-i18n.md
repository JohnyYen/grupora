# Issue #5: English and Spanish internationalization

## Goal

Deliver the acceptance criteria in [GitHub issue #5](https://github.com/JohnyYen/grupora/issues/5): let users operate Grupora in English or Spanish, localize the supported UI and system-generated messages, preserve user-authored content exactly, and document how to extend the locale catalog.

## Requirements and acceptance criteria

1. Settings offers English and Español. Locale selection changes the rendered UI immediately and persists across navigation/reload.
2. Resolve the initial locale in this order: saved user/tenant setting, localStorage, `navigator.language`, then English. Unsupported locales normalize to English.
3. English is the fallback locale; both catalogs have equivalent key coverage, including auth, dashboard pages, onboarding, shared UI, metadata and accessibility labels.
4. Format localized dates, times, numbers, counts and byte sizes with `Intl`; API timestamps remain UTC/ISO and timezone selection continues to govern scheduled-time display.
5. Localize frontend API errors from stable backend codes and known validation types. Keep canonical backend `detail` text in English; do not make backend responses depend on `Accept-Language`.
6. Localize manual-assist instructions and other system-generated labels shown by the UI. Never translate or rewrite user-authored post content, titles, group names, notes or media names.
7. Add automated coverage for locale precedence/persistence, immediate switching, interpolation/pluralization, formatting and catalog parity; add Playwright coverage for Spanish on core screens/onboarding.
8. Document the process for adding a locale.

## Design and contracts

- Use a small typed client-side dictionary/context rather than introducing a routing-level locale segment or a new i18n dependency. The app is a private single-owner dashboard, so URL locale routing would add complexity without a public localized route requirement.
- Store the explicitly saved language in the existing tenant `app_settings` key/value facility as an optional `language` (`en` or `es`) field. `null` means no explicit server preference, allowing localStorage and browser detection to work. A locale selected in Settings applies immediately and is included in the existing Save settings request.
- Keep localStorage as an immediate local preference and startup fallback. An authenticated settings response supersedes it when it contains a valid explicit language.
- Translation catalogs use English source strings as typed message keys with English fallback. Interpolation and plural branches are explicit APIs; user-provided strings are passed through as data and are not catalog-translated.
- The backend continues returning canonical English `detail` values. `AppError.code` values are the stable localization contract; the frontend maps known codes/validation types to localized safe messages and uses localized status-based fallback text for unknown errors rather than displaying unlocalized raw details.
- Server/API dates remain ISO/UTC. Presentation formatting takes the active locale and, where applicable, the configured IANA timezone.

## Risks and mitigations

- **Locale hydration can briefly use the browser/local preference before the authenticated setting loads.** Render a deterministic initial fallback and update once settings resolve; never gate the entire app on the preference request.
- **Accidental content translation would violate the product's immutability rule.** Translate only explicit UI messages/system labels; leave API user-content fields and post snapshots untouched.
- **Catalog drift would create untranslated UI.** Keep catalogs structurally typed and test key parity; document the locale-add workflow.
- **Dynamic message formatting can bypass locale rules.** Use `Intl` for dates, times, numbers and bytes, and explicit interpolation/plural helpers for counts.

## Traceability

| Requirement | Planned evidence |
| --- | --- |
| Settings selection, precedence, immediate update and persistence | i18n unit tests; settings Playwright flow; locale provider and settings API field |
| English/Spanish coverage and no missing keys | typed catalog parity test; screen/onboarding Playwright assertions |
| Localized date/time/number/count display without API mutation | formatter unit tests; locale-aware UI call sites; API contracts remain ISO |
| Localized backend/validation errors | error-code/validation-message unit tests; API client maps stable code and unknown status fallback |
| User-authored content unchanged | unchanged post/group data paths and Playwright check of a Spanish UI with authored content |
| Locale extension documentation | README i18n section |

## Delivery plan

1. Add typed catalogs, locale resolution/context, shared translation primitives, and focused unit tests.
2. Add optional persisted language to settings API and connect Settings selection; map API failures and localize formatting/system labels.
3. Translate auth, dashboard routes, onboarding and shared controls, preserving all authored data.
4. Add Playwright coverage and README locale-extension instructions.
5. Run frontend unit/type/build checks, backend tests, Playwright, inspect the full diff, commit in coherent conventional work units, push `issue-5-i18n`, and open exactly one PR to `main` without merging or closing the issue.
