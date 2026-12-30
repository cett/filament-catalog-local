# For developers

## Setup

Running from source (works on Windows, macOS and Linux; Node 22 required):

```bash
npm ci
npm run build
npm start
```

The app starts on the address `127.0.0.1` (default port: 3000). For development mode: `npm run dev`. If `npm ci` stops with a compile error (no C++ compiler on the machine), use `npm ci --ignore-scripts`: the prebuilt version of the database module is included in the package.

`npm start` prints a warning that `next start` is not the recommended way to run an `output: standalone` build. The app works nevertheless, and the end-to-end tests start it the same way. The same sentence is in [Port and health check](3-operations.md#port-and-health-check).

The stack in brief: Next.js (App Router), React, TypeScript, SQLite (`better-sqlite3` + Drizzle). When run from source, the data goes to the `data/` folder (you can redirect it with the `DATABASE_URL` and `UPLOAD_DIR` environment variables). The Windows package launcher sets the data folder with the `FILAMENT_CATALOG_DATA_DIR` variable.

## Commands

Every script of `package.json` is in the table. Options go after a `--`: `npm run db:seed -- --reset` hands `--reset` to the script, but `npm run db:seed --reset` does not: `npm` swallows the option and the script runs without it.

| Command | What it does | What it writes, what to watch |
| --- | --- | --- |
| `npm run dev` | Development mode (`next dev`) on `127.0.0.1`, default port 3000. | Writes `.next/`. Change the port with `-p`, for example `npm run dev -- -p 3100` (see [Port and health check](3-operations.md#port-and-health-check)). |
| `npm run build` | Production build (`next build`, standalone output). | Writes `.next/`. Run it before `npm start`. |
| `npm run start` (or `npm start`) | Starts the built app (`next start`) on `127.0.0.1`. | Needs a build first. Prints the standalone warning described in [Setup](#setup). Writes nothing. |
| `npm run lint` | Code style (ESLint), including the architecture rules. | Prints nothing when clean. Writes nothing. |
| `npm run typecheck` | Type checking (`tsc --noEmit`). | Writes nothing. |
| `npm run format` | Formats the files with Prettier. | **Rewrites files.** Look at `git diff` afterwards. Markdown, JSON and a few other kinds are left alone (`.prettierignore`). |
| `npm run format:check` | The same check without writing: lists the files that are not formatted. | Writes nothing. This is what the CI runs. |
| `npm run i18n:check` | Check translations (missing keys). `-- --full` also counts a Tuttirial text that is missing from the English overlay as an error. | Writes nothing. Exit code 1 on an error. |
| `npm run docs:check` | Check the docs (chapter structure, scripts, environment table, links). | Writes nothing. Exit code 1 on a problem. |
| `npm run tuttirial:dump` | Prints the Hungarian source of the Tuttirial as flat JSON. `-- --missing` prints only the keys that `src/data/tuttirial.en.json` lacks: the text still to translate. | Output goes to the terminal only: redirect it to keep it. |
| `npm run test` (or `npm test`) | Tests (vitest). | See [Tests and coverage](#tests-and-coverage). |
| `npm run test:coverage` | The same tests with coverage. | Writes `coverage/`. Exit code 1 below the floor, even when every test passed. |
| `npm run e2e` | End-to-end tests in a real browser. | See [End-to-end tests](#end-to-end-tests). Writes `test-results/`. |
| `npm run db:generate` | After a change in `src/db/schema.ts`: if the schema changed, it writes a new SQL migration under `drizzle/`. | Commit the new files. With an unchanged schema it says so and writes nothing. |
| `npm run db:migrate` | Opens the database, runs the pending migrations and rebuilds the search index. | Not a required step: the app runs the pending migrations itself (see [Update](3-operations.md#update)). Creates the database file if it is missing. |
| `npm run db:seed` | Loads the DEMO data (profiles, spools, purchases): the same as the Load demo data button. If it is loaded already, it says so. `-- --reset` removes the earlier DEMO records first and loads them again. | Writes into your real database: the one `DATABASE_URL` names (default `data/filament-catalog.db`). Set `DATABASE_URL` first if that is not what you want. |
| `npm run db:backup` | Backup of the database (and of the uploads, if there are any) into `backups/`. Options: `-- --keep <n> --dir <folder>`. | The time in the file name is UTC. Details: [Backup and restore from the command line](3-operations.md#backup-and-restore-from-the-command-line). |
| `npm run db:restore` | Restores a backup over the database: `npm run db:restore -- <file> --yes`. | **Overwrites** the database that `DATABASE_URL` names, after a safety copy next to it. Stop the app first. The uploads are not restored. Details: same section as above. |
| `npm run package:win` | Build the Windows package (`dist/`), on Windows x64. | See [Building the Windows package](#building-the-windows-package). |

The messages of `db:migrate`, `db:seed`, `db:backup` and `db:restore` are printed in Hungarian. `db:generate` is drizzle-kit and prints English.

## Tests and coverage

The tests are written with vitest and live in `tests/`. A component test is a `.tsx` file that opts into the browser-like jsdom environment with `// @vitest-environment jsdom` at the top; the others run on node. The files run in parallel, each in a process of its own. Every test file gets a database and an upload folder of its own in the temporary folder, so your `data/` folder is never touched.

What is in `tests/`:

- Tests of the server functions, the actions, the pages and the command line scripts (the scripts run as the commands do, inside the test process, so that the coverage counts them).
- Golden files in `tests/golden/`: pages and exports that were rendered once, on the code before the change they guard, and are compared byte for byte. They are not edited by hand. A red golden test means the output changed: look at why first. `UPDATE_GOLDEN=1 npx vitest run <test file>` rewrites a golden: that is right only for an output change you meant to make (look at `git diff tests/golden` afterwards), and it is never the way to turn a test green. A refactor must leave `git diff tests/golden` empty.
- Tests of the gates themselves: the lint rules and their exception lists, the logging rules, the changelog check, the docs check and the pull request template each have a test, so a change to a rule shows up as a red test.

`npm run test:coverage` runs the same tests and measures the code of `src/` and `scripts/` with V8. A file that no test imports counts as uncovered, so the measure covers the code, not only the tested files. Left out: the type declarations, the JSON files, and the Windows launcher and packaging script (`scripts/win/` and `scripts/package-win.mjs`). That is the decision of the project owner: they are Windows only, and they are kept as they are, not formatted and not measured. The two Docker shell scripts (`scripts/docker-*.sh`) are left out as well, because they are not JavaScript: `tests/docker-update-script.test.ts` runs the update script for real against a stand-in `docker`, and the smoke script runs in `.github/workflows/docker.yml`.

The floor is 80 percent on statements, lines, functions and branches, read from `coverage-thresholds.json`. Below it the run ends with exit code 1 although every test passed, and prints a line like `ERROR: Coverage for lines (..%) does not meet global threshold (80%)`. The floor is a minimum, not a target.

The result is the table in the terminal and the `coverage/` folder (the HTML report starts at `coverage/lcov-report/index.html`; git ignores the folder). A full run takes a few minutes. The CI shows the same numbers (see [CI](#ci)).

A red test is a fault of the code or a change of behaviour you have to mean. Do not change a test to make the run green unless the behaviour is meant to change.

## End-to-end tests

`npm run e2e` runs the journeys in `e2e/` (Playwright, Chromium): a real browser against the built app. Playwright builds and starts the app itself (`npm run build`, then `next start`) on `127.0.0.1`, on a random port, with a database and an upload folder of its own in a temporary folder that is removed at the end. Your `data/` folder and your `.env` file are not touched.

The journeys run in order, in one browser, one at a time: they share one database, and the first one is the first start of an empty app. A failure leaves screenshots and traces in `test-results/`; with `CI` set, the HTML report and `e2e-results.json` are written too (git ignores all of them). The run prints the standalone warning of `next start` and, for the journey that imports a file that is not JSON, a log line `import_file.unreadable`: both are expected.

Install the browser before the first local run: `npx playwright install chromium`. The CI does the same, and on Linux it adds `--with-deps` for the system libraries.

## Code style and checks

These are gates, not suggestions: each one fails the CI.

- `npm run lint` (ESLint) holds the architecture rules next to the style rules: the environment is read in one place (`src/config/env.ts`), pages and components do not import the database layer, a redirect with a message is built in one place (`src/server/action.ts`), forms and tables come from the templates (`Field`, `Select`, `DataTable`) and not from hand-built controls, and `src/` does not call `console` (use `src/lib/log.ts`). The full list and the tests that pin it are in [docs/reference-slice.md](../reference-slice.md).
- `npm run typecheck` is the TypeScript check.
- `npm run format:check` is Prettier (line width 140, double quotes, semicolons, trailing commas). `npm run format` fixes what it finds, and it rewrites files: run it before you commit and look at the diff.
- `npm run i18n:check` checks the translations: every text exists in `src/i18n/hu.json` and `src/i18n/en.json`, and the rules are in `src/i18n/check.ts`. The CI runs it without `--full`; the translation pass of the Tuttirial must end green with `-- --full`.
- `npm run docs:check` checks the documentation: both languages have the same chapters with the same heading levels, every npm script is named in this chapter in both languages, the environment table of the operations chapter matches `src/config/env.ts`, relative links and their anchors exist, and the README stays short. A new script in `package.json` therefore needs a row in the Commands table, in both languages.

## CI

The workflow `.github/workflows/ci.yml` runs on every pull request and on every push to `main`, on Node 22 (the tested version). It has three jobs:

- `checks`: `npm ci`, then typecheck, lint, format check, i18n check, docs check, the tests with coverage and the build, in this order. A failing step fails the job, and so does a test, the coverage floor or the build. The coverage and test result go into the job summary and into an artifact even when a step failed.
- `e2e`: a job of its own, so that a flaky browser cannot hide the unit test result. It installs the browser (cached by Playwright version) and runs `npm run e2e`. A failure uploads the report and the traces.
- `report`: only for a pull request from this repository (a pull request from a fork cannot write comments, and there the job summary is the report), and not for Dependabot (its branches are in this repository, but its run gets a read-only token, so the comment would fail and put a red cross on a pull request whose checks are green). It posts one comment with the coverage and the test result, found by its marker `<!-- ci-coverage-report -->` and updated in place. It runs when the other jobs failed too, so a red head never keeps the comment of an earlier green run.

The workflow `.github/workflows/changelog.yml` checks the changelog rule (see [Opening a pull request](#opening-a-pull-request)) and runs again when you edit the pull request text.

What to run locally before you open the pull request: the steps of the `checks` job, and the `e2e` job.

```bash
npm run typecheck
npm run lint
npm run format:check
npm run i18n:check
npm run docs:check
npm run test:coverage
npm run build
npm run e2e
```

(The CI writes one more file, the JSON test report, for its summary; the tests and the floor are the same.)

## Adding a feature

When you add a feature, follow the reference slice (the equipment page): its files, helpers and guards are described in [docs/reference-slice.md](../reference-slice.md).

The reference slice is small enough to read in one sitting: one action file, one page, one form, one server module with its zod input, and tests on every layer. Open it when you add a page, a form, a table or a column. It says which template to use for what: a form is built from `Field`, `Select` and `FormErrors` with `runForm` in the action, a table from `DataTable`, a collapsible section from `Disclosure`, a modal from `Dialog`, a redirect with a message from `guard` and `back`. It also lists the guards that fail the build, and it ends with a worked example (a new text field on a spool). If you change `src/db/schema.ts`, run `npm run db:generate` and commit the new files under `drizzle/`; the migration runs by itself at the app's first request.

Spool drying: the last drying of a spool (`last_dried_at`, `last_dry_temp_c`, `last_dry_hours`) is a cache of its latest dry event. The event replay in `src/server/stock/spool-state.ts` keeps it. The event list is the truth: write events only through the replay (`addSpoolEvent`, the event edit and delete, the JSON import with `syncSpoolDrying`). A direct insert, update or delete of `spool_events` in any other file is not allowed; a test lists the files that may write it. The JSON export does not carry the cache.

## Opening a pull request

- Work on a branch of your own with a descriptive name, `feature/<short-name>`.
- Write the pull request text from the template `.github/pull_request_template.md` (Hungarian and English): the type of change, a short summary (the problem and the technical approach), the related issue, the changelog line and the checklist.
- Related issue: `Closes #N` when the pull request finishes the issue, `Refs #N` when it is one slice of several. If there is no open issue, say so; do not invent a number.
- Changelog: a change under `src/`, `drizzle/` or `scripts/win/` needs a line under `[Unreleased]` in `CHANGELOG.md` (an English bullet that ends with the number of an issue or pull request of this repository, or with the full URL when the line is taken over from another repository, and its Hungarian twin on the next line, starting with `HU:`). If there is none, the text of the pull request needs a line that starts with `Changelog: none` and gives the reason on the same line, for example `Changelog: none - refactor only`. The `Changelog` check fails otherwise. A change that touches none of those folders, a docs-only change for example, needs no line. The rule is in [CONTRIBUTING.md](../../CONTRIBUTING.md); it is not copied here.
- Run the list from the [CI](#ci) section first, and update `docs/` if the change needs it.

## Building the Windows package

To build the package, use `npm ci --ignore-scripts`, then `npm run package:win`. It needs a Windows x64 machine. The release steps are in [6-release.md](6-release.md).

`npm run package:win` (`scripts/package-win.mjs`) does, in this order:

1. A clean production build in standalone mode (it does not see your `DATABASE_URL` or `UPLOAD_DIR`).
2. Assembles the app: the standalone output, the static files, `drizzle/` and the launcher.
3. Fetches the Node runtime for Windows x64 into `runtime/` (a cache, so the first run needs the network) and checks its SHA256 against the value pinned in the script and against the one nodejs.org publishes. The bundled Node version is the `NODE_VERSION` constant of the script; when you change it, change the checksum with it.
4. Adds `start.bat`, `stop.bat`, `lan-on.bat`, `lan-off.bat`, `README.txt` and the licence files. It stops if a bundled dependency has a GPL or an unknown licence.
5. Tries the database module with the bundled `node.exe`, checks the content and the length of the paths, and writes the ZIP.

The output is `dist/FilamentCatalog-<version>-win-x64.zip` and `dist/FilamentCatalog-<version>-win-x64.zip.sha256` (the checksum, then the name of the ZIP), next to the unpacked folder. `<version>` is the `version` in `package.json`. `dist/` and `runtime/` are not in git.

The `README.txt` of the package comes from `scripts/win/README.txt`, with three placeholders filled in: `{{VERSION}}` (the version of `package.json`), `{{NODE}}` (the bundled Node version) and `{{PORT}}` (the first port the launcher tries).

To run the package, extract it and start `start.bat`: the steps for a user are in the `README.txt` of the package and in [1-install.md](1-install.md), the data folder, the update and the uninstall in [3-operations.md](3-operations.md). The launcher and the packaging script are outside the coverage. `.github/workflows/windows.yml` runs only when `scripts/win/`, `scripts/package-win.mjs` or the workflow itself changes (and can be started by hand): on a Windows runner it builds the package and runs the local network smoke test on the extracted package. Try a change there on a Windows machine as well.

### The smoke test of local network mode

```bash
npm run build && node scripts/win/smoke-lan.mjs
```

It runs on any computer, with a temporary data folder: it starts the app, switches the mode on and off, and checks when the app can be reached on the network address of the computer. While it runs the app really listens on the local network (with an empty database). On Windows, with `--package <extracted folder>`, it also checks the package's own `node.exe` and `.bat` files and the firewall rule. It does not prove the administrator and firewall dialogs, the behaviour of the "Private" / "Public" profile, reaching the app from another device, or scanning a label with a phone. The pure logic of the launcher is in `scripts/win/lan.cjs` (`tests/lan-launcher.test.ts`); `tests/lan-off.test.ts` tries the switch-off with a stub server.
