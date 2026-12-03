# Fejlesztőknek

Forrásból futtatás (Windows, macOS és Linux is így megy; Node 22 kell):

```bash
npm ci
npm run build
npm start
```

Az app a `127.0.0.1` címen indul (alapértelmezett port: 3000). Fejlesztői módban: `npm run dev`. Ha az `npm ci` fordítási hibával áll meg (nincs C++ fordító a gépen), használd az `npm ci --ignore-scripts` parancsot: az adatbázis-modul előre lefordított változata benne van a csomagban.

Egyéb parancsok:

```bash
npm test                # tesztek (vitest)
npm run typecheck       # típusellenőrzés
npm run lint            # kódstílus
npm run i18n:check      # a fordítások ellenőrzése (hiányzó kulcsok)
npm run docs:check      # a dokumentáció ellenőrzése (fejezetszerkezet, scriptek, környezeti változók táblája, linkek)
npm run package:win     # Windows-csomag készítése (dist/), Windows x64-en
```

A csomagkészítéshez használd az `npm ci --ignore-scripts` parancsot, majd `npm run package:win`. A kiadási sablon a [6-release.md](6-release.md) fájlban van.

Új funkció írásakor a minta a referencia-szelet (a felszerelés oldal): a fájljait, a segédeket és a védőkorlátokat a [docs/reference-slice.md](../reference-slice.md) fájl írja le.

Technika dióhéjban: Next.js (App Router), React, TypeScript, SQLite (`better-sqlite3` + Drizzle). Forrásból futtatva az adatok a `data/` mappába kerülnek (a `DATABASE_URL` és az `UPLOAD_DIR` környezeti változóval átirányíthatók). A Windows-csomag indítója az adatmappát a `FILAMENT_CATALOG_DATA_DIR` változóval állítja.
