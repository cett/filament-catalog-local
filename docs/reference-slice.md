# Reference slice: Equipment

The equipment page (the user's printer and dryer) is the reference slice of this code base: one small feature that uses every template and helper the refactor produced. When you add a feature, copy this shape instead of inventing a new one. Every path below exists in the tree; `docs/` is checked by `npm run format:check` and the paths by the script named at the end.

## Why this feature

- One action file (`src/app/equipment-actions.ts`) whose two save actions return one `FormState` and are built on `runForm`.
- One page, one form component, built on `Field`, `Select` and `FormErrors`.
- One server module with its zod input and translated errors, one shared types and field list.
- Its own tests on every layer (server, action, form, page), and no hand-built control on the allowlist.
- It is small enough to read in one sitting.

Weak points, named on purpose: it has no redirect (`guard` and `back`), no route handler and no log call. Those live in other files, listed under "Not in this slice". And not every action in the file goes through `runForm`: only the two save actions do. `getEquipmentAction`, `clearPrinterAction` and `clearDryerAction` are plain actions (no `runForm`, no flash message), documented exceptions in the header of `src/server/action.ts`.

## The files, in the order you write them

| Step | File                                                                                                          | What it shows                                                                                                                  |
| ---- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| 1    | `src/db/schema.ts` (`printerProfiles`, `dryerProfiles`)                                                       | The table. A new table needs `npm run db:generate`, which writes the SQL under `drizzle/` (the slice has no change to show).   |
| 2    | `src/lib/equipment.ts`                                                                                        | Types and the field list in ONE place (`PRINTER_FIELDS`, `DRYER_FIELDS`, `equipmentLabelKey`); validation and the form read it |
| 3    | `src/server/equipment.ts`                                                                                     | The zod input (`printerInput`, `dryerInput`), the read and write functions, errors through `appMsg`                            |
| 4    | `src/app/equipment-actions.ts`                                                                                | `"use server"`, `runForm` for the failure half, `revalidatePath` for the success half, one `FormState`                         |
| 5    | `src/app/equipment/page.tsx`                                                                                  | A thin server component: `generateMetadata`, `PageHeader`, the stored data handed to the form                                  |
| 5    | `src/components/equipment-form.tsx`                                                                           | `useActionState`, `Field`, `Select`, `FormErrors`                                                                              |
| 6    | `src/i18n/hu.json`, `src/i18n/en.json` (the `equipment.*` keys)                                               | Every user-visible string in both languages; `npm run i18n:check` fails on a missing key                                       |
| 7    | `tests/equipment.test.ts`, `tests/equipment-actions.test.ts`                                                  | Server module and action tests, edge cases included                                                                            |
| 7    | `tests/ui-equipment-form.test.tsx`, `tests/equipment-page.test.ts`                                            | The form component and the page (title in both languages, body)                                                                |
| 7    | `tests/action-contract.test.ts`, `tests/form-errors-markup.test.tsx`                                          | Shared tests that also cover the equipment actions and the error block                                                         |
| 8    | `e2e/05-compare-fit.spec.ts`                                                                                  | The page in a browser journey (optional for a small feature)                                                                   |

## Templates and helpers, one line each

- `src/server/action.ts`: `guard`, `back`, `runForm`, `zmsg`, `flashUrl`, `stringEntries`. The one place that turns an action's outcome into what the user sees. The documented exceptions are in its header.
- `src/server/form-data.ts`: `formString`, `formPositiveInt`. `src/lib/parse.ts`: `emptyToNull`, `optionalDecimal`.
- `src/lib/form-state.ts`: `FormState`.
- `src/server/api-response.ts`: `json`, `jsonError`, `CACHE_NO_STORE`. The response shape of a route handler.
- `src/lib/log.ts`: `log`, `errFields`, `errKind`. The only file in `src` that may call `console`.
- `src/components/field.tsx`: `Field`. `src/components/select.tsx`: `Select`. `src/components/form-errors.tsx`: `FormErrors`.
- `src/components/data-table.tsx`: `DataTable`. `src/components/disclosure.tsx`: `Disclosure`. `src/components/dialog.tsx`: `Dialog`.
- `src/config/env.ts`: every environment variable, in step with `.env.example`.

## The guards that fail the build

- `eslint.config.mjs`: no `process.env` outside `src/config/env.ts`; pages, components and routes do not import `drizzle-orm`, `better-sqlite3` or `src/db`; `redirect` only through `back` and `guard`; no hand-built `select`, `table`, `input` or `textarea` (the `HAND_BUILT_CONTROLS` rule and the `HAND_BUILT_ALLOWED` list); no `console` in `src` except `src/lib/log.ts`.
- `tests/lint-rules.test.ts` and `tests/lint-no-console.test.ts` run the real configuration on small sources, so a loosened rule turns a test red.
- `tests/catch-sites.test.ts`: every `catch` logs, rethrows, reads its error or carries a comment saying why swallowing is right.
- `tests/action-contract.test.ts`: the result contract of the server actions.
- `tests/config-env.test.ts`: the environment list, `.env.example` and the code stay in step.
- `coverage-thresholds.json`: the coverage floor (80 on statements, branches, functions and lines).
- `tests/golden/`: byte-for-byte pins of rendered pages. A change that alters markup regenerates the affected file with `UPDATE_GOLDEN=1 npx vitest run <test file>`; a refactor must leave `git diff tests/golden` empty.

## Not in this slice, look here

- A redirect with an `?ok=` or `?err=` message: `guard` and `back` in `src/server/action.ts`, used by `src/app/actions.ts` (for example `addSpoolAction`).
- A route handler and its response shape: `src/app/api/health/route.ts` with `src/server/api-response.ts`.
- Logging and the catch rules: `src/lib/log.ts`, `tests/log.test.ts`, `tests/catch-sites.test.ts`.
- A feature over several tables or with stock logic: `src/server/stock/spools.ts` (`spoolInput`) and `src/server/stock/purchases.ts`.
- A table, a collapsible section, a modal: the three templates `DataTable`, `Disclosure`, `Dialog`.

## A worked example: a new text field on a spool (for example a lot number)

1. `src/db/schema.ts`: a column on the `spools` table, then `npm run db:generate` (a new file under `drizzle/`).
2. `src/server/stock/spools.ts`: the field in `spoolInput` and in `addSpool` and `updateSpool`.
3. `src/app/actions.ts`: `addSpoolAction` and `updateSpoolAction` read the field from the form data. They use `guard` (the redirect shape), not `runForm`: look at those two, not at the equipment actions.
4. `src/components/filament-page/spool-form.tsx`: a `Field` around the input; `src/components/filament-page/spools.tsx` shows the value.
5. `src/i18n/hu.json` and `src/i18n/en.json`: the label key, then `npm run i18n:check`.
6. Tests: a case for the new field next to the existing spool cases (`tests/stock-extra.test.ts`, `tests/action-contract.test.ts`); the golden page pins change because the markup changes, so regenerate those files and check the diff by eye.
7. The commands below.

The equipment slice shows the zod input (step 2), the `Field` and the form (step 4), the i18n keys (step 5) and the test layers (step 6). It does not show the migration (step 1), `guard` (step 3) or the golden regeneration: those come from "Not in this slice" and the guards list above.

## Known exceptions

These are the named exceptions to the end-state rules, with the reason; each is held by a test or a comment.

- Files over 400 lines: the data and i18n JSON, `src/data/tuttirial.ts`, `src/db/schema.ts` (one schema by design), `scripts/win/launcher.cjs` (out of scope). Tests are not source for this rule. `src/server/profiles.ts` is exactly 400 lines: it has no spare line.
- Hand-built controls: 21 sites in 9 files, listed with a reason each in `eslint.config.mjs` (`HAND_BUILT_ALLOWED`) and pinned by `tests/lint-rules.test.ts`. The language picker keeps its own `role="dialog"` on purpose (see its header).
- Not covered by the rules: 10 raw `<details>` and 23 `<form>` elements.
- Response shape: binary download routes, `api/quit`, and the proxy's plain 403; seven server actions are documented exceptions to `guard` (see the header of `src/server/action.ts`).
- Environment: `scripts/` (the launcher, the packager and two report scripts) read `process.env` themselves.
- An inline `import("@/db/...")` type in `src/app` or `src/components` is not caught by lint (the lint rule sees import declarations only); there is none today.
- `src/db` function coverage is below 80; it is not a page or a component.

## Before you open the PR

```bash
npm run typecheck
npm run lint
npm run format:check
npm run i18n:check
npm test
npm run test:coverage
npm run e2e
```
