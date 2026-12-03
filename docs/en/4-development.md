# For developers

Running from source (works on Windows, macOS and Linux; Node 22 required):

```bash
npm ci
npm run build
npm start
```

The app starts on the address `127.0.0.1` (default port: 3000). For development mode: `npm run dev`. If `npm ci` stops with a compile error (no C++ compiler on the machine), use `npm ci --ignore-scripts`: the prebuilt version of the database module is included in the package.

Other commands:

```bash
npm test                # tests (vitest)
npm run typecheck       # type checking
npm run lint            # code style
npm run i18n:check      # check translations (missing keys)
npm run docs:check      # check the docs (chapter structure, scripts, environment table, links)
npm run package:win     # build the Windows package (dist/), on Windows x64
```

To build the package, use `npm ci --ignore-scripts`, then `npm run package:win`. The release template is in [6-release.md](6-release.md).

When you add a feature, follow the reference slice (the equipment page): its files, helpers and guards are described in [docs/reference-slice.md](../reference-slice.md).

The stack in brief: Next.js (App Router), React, TypeScript, SQLite (`better-sqlite3` + Drizzle). When run from source, the data goes to the `data/` folder (you can redirect it with the `DATABASE_URL` and `UPLOAD_DIR` environment variables). The Windows package launcher sets the data folder with the `FILAMENT_CATALOG_DATA_DIR` variable.
