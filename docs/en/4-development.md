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
| `npm run dev` | Development mode (`next dev`) on `127.0.0.1`, default port 3000. | Writes `.next/`. Change the port with `-p` (see [Port and health check](3-operations.md#port-and-health-check)). |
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

The messages of the `db:*` scripts are printed in Hungarian.

## Tests and coverage

The tests are written with vitest and live in `tests/`. A component test is a `.tsx` file that opts into the browser-like jsdom environment with `// @vitest-environment jsdom` at the top; the others run on node. The files run one after the other, each in a process of its own. Every test file gets a database and an upload folder of its own in the temporary folder, so your `data/` folder is never touched.

What is in `tests/`:

- Tests of the server functions, the actions, the pages and the command line scripts (the scripts run as the commands do, inside the test process, so that the coverage counts them).
- Golden files in `tests/golden/`: pages and exports that were rendered once, on the code before the change they guard, and are compared byte for byte. They are not edited by hand. A red golden test means the output changed: look at why first. `UPDATE_GOLDEN=1 npx vitest run <test file>` rewrites a golden, and it is never the way to turn a test green.
- Tests of the gates themselves: the lint rules and their exception lists, the logging rules, the changelog check, the docs check and the pull request template each have a test, so a change to a rule shows up as a red test.

`npm run test:coverage` runs the same tests and measures the code of `src/` and `scripts/` with V8. A file that no test imports counts as uncovered, so the measure covers the code, not only the tested files. Left out: the type declarations, the JSON files, and the Windows launcher and packaging script (`scripts/win/` and `scripts/package-win.mjs`), because they cannot be run on an ordinary development machine.

The floor is 80 percent on statements, lines, functions and branches, read from `coverage-thresholds.json`. Below it the run ends with exit code 1 although every test passed, and prints a line like `ERROR: Coverage for lines (..%) does not meet global threshold (80%)`. The floor is a minimum, not a target.

The result is the table in the terminal and the `coverage/` folder (the HTML report starts at `coverage/lcov-report/index.html`; git ignores the folder). A full run takes a few minutes. The CI shows the same numbers (see the CI section).

A red test is a fault of the code or a change of behaviour you have to mean. Do not change a test to make the run green unless the behaviour is meant to change.

## End-to-end tests

`npm run e2e` runs the journeys in `e2e/` (Playwright, Chromium): a real browser against the built app. Playwright builds and starts the app itself (`npm run build`, then `next start`) on `127.0.0.1`, on a random port, with a database and an upload folder of its own in a temporary folder that is removed at the end. Your `data/` folder and your `.env` file are not touched.

The journeys run in order, in one browser, one at a time: they share one database, and the first one is the first start of an empty app. A failure leaves screenshots and traces in `test-results/`; with `CI` set, the HTML report and `e2e-results.json` are written too (git ignores all of them). The run prints the standalone warning of `next start` and, for the journey that imports a file that is not JSON, a log line `import_file.unreadable`: both are expected.

Install the browser before the first local run: `npx playwright install chromium`. The CI does the same, and on Linux it adds `--with-deps` for the system libraries.

## Adding a feature

When you add a feature, follow the reference slice (the equipment page): its files, helpers and guards are described in [docs/reference-slice.md](../reference-slice.md).

## Building the Windows package

To build the package, use `npm ci --ignore-scripts`, then `npm run package:win`. The release template is in [6-release.md](6-release.md).
