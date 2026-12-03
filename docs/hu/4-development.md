# Fejlesztőknek

## Beállítás

Forrásból futtatás (Windows, macOS és Linux is így megy; Node 22 kell):

```bash
npm ci
npm run build
npm start
```

Az app a `127.0.0.1` címen indul (alapértelmezett port: 3000). Fejlesztői módban: `npm run dev`. Ha az `npm ci` fordítási hibával áll meg (nincs C++ fordító a gépen), használd az `npm ci --ignore-scripts` parancsot: az adatbázis-modul előre lefordított változata benne van a csomagban.

Az `npm start` kiírja a figyelmeztetést, hogy a `next start` nem az ajánlott indítási mód egy `output: standalone` buildhez. Az app ennek ellenére működik, és az end-to-end tesztek is így indítják. Ugyanez a mondat a [Port és állapotellenőrzés](3-operations.md#port-és-állapotellenőrzés) szakaszban is szerepel.

Technika dióhéjban: Next.js (App Router), React, TypeScript, SQLite (`better-sqlite3` + Drizzle). Forrásból futtatva az adatok a `data/` mappába kerülnek (a `DATABASE_URL` és az `UPLOAD_DIR` környezeti változóval átirányíthatók). A Windows-csomag indítója az adatmappát a `FILAMENT_CATALOG_DATA_DIR` változóval állítja.

## Parancsok

A `package.json` minden scriptje szerepel a táblázatban. A kapcsolók elé `--` kell: az `npm run db:seed -- --reset` átadja a `--reset` kapcsolót a scriptnek, az `npm run db:seed --reset` viszont nem: az `npm` elnyeli a kapcsolót, és a script anélkül fut le.

| Parancs | Mit csinál | Mit ír a lemezre, mire figyelj |
| --- | --- | --- |
| `npm run dev` | Fejlesztői mód (`next dev`) a `127.0.0.1` címen, alapértelmezett port: 3000. | Írja a `.next/` mappát. A portot a `-p` kapcsolóval változtathatod (lásd [Port és állapotellenőrzés](3-operations.md#port-és-állapotellenőrzés)). |
| `npm run build` | Éles build (`next build`, standalone kimenet). | Írja a `.next/` mappát. Az `npm start` előtt futtasd. |
| `npm run start` (vagy `npm start`) | Elindítja az elkészült appot (`next start`) a `127.0.0.1` címen. | Előbb build kell. Kiírja a [Beállítás](#beállítás) szakaszban leírt standalone figyelmeztetést. Nem ír semmit. |
| `npm run lint` | Kódstílus (ESLint), az architektúra-szabályokkal együtt. | Tiszta kódnál nem ír ki semmit. Nem ír semmit a lemezre. |
| `npm run typecheck` | Típusellenőrzés (`tsc --noEmit`). | Nem ír semmit a lemezre. |
| `npm run format` | Prettierrel formázza a fájlokat. | **Átírja a fájlokat.** Utána nézd meg a `git diff`-et. A Markdown, a JSON és néhány további fajta kimarad (`.prettierignore`). |
| `npm run format:check` | Ugyanez írás nélkül: kilistázza a nem formázott fájlokat. | Nem ír semmit a lemezre. Ezt futtatja a CI. |
| `npm run i18n:check` | A fordítások ellenőrzése (hiányzó kulcsok). A `-- --full` hibának számít azt is, ha egy Tuttirial szöveg hiányzik az angol overlay-ből. | Nem ír semmit a lemezre. Hibánál a kilépési kód 1. |
| `npm run docs:check` | A dokumentáció ellenőrzése (fejezetszerkezet, scriptek, környezeti változók táblája, linkek). | Nem ír semmit a lemezre. Hibánál a kilépési kód 1. |
| `npm run tuttirial:dump` | Lapos JSON-ként kiírja a Tuttirial magyar forrását. A `-- --missing` csak azokat a kulcsokat írja ki, amelyek hiányoznak a `src/data/tuttirial.en.json` fájlból: a még lefordítandó szöveget. | A kimenet csak a terminálra megy: irányítsd át, ha meg akarod tartani. |
| `npm run test` (vagy `npm test`) | Tesztek (vitest). | Lásd [Tesztek és lefedettség](#tesztek-és-lefedettség). |
| `npm run test:coverage` | Ugyanezek a tesztek lefedettség-méréssel. | Írja a `coverage/` mappát. A küszöb alatt a kilépési kód 1, akkor is, ha minden teszt zöld. |
| `npm run e2e` | End-to-end tesztek valódi böngészőben. | Lásd [End-to-end tesztek](#end-to-end-tesztek). Írja a `test-results/` mappát. |
| `npm run db:generate` | A `src/db/schema.ts` módosítása után: ha a séma változott, új SQL migrációt ír a `drizzle/` alá. | Told be az új fájlokat. Változatlan sémánál kiírja ezt, és nem ír semmit. |
| `npm run db:migrate` | Megnyitja az adatbázist, lefuttatja a függő migrációkat, és újraépíti a keresőindexet. | Nem kötelező lépés: az app magától lefuttatja a függő migrációkat (lásd [Frissítés](3-operations.md#frissítés)). Ha hiányzik az adatbázisfájl, létrehozza. |
| `npm run db:seed` | Betölti a DEMO adatokat (profilok, tekercsek, vásárlások): ugyanazt, amit a Demo adatok betöltése gomb. Ha már be vannak töltve, ezt kiírja. A `-- --reset` előbb törli a korábbi DEMO rekordokat, majd újra betölti őket. | A valódi adatbázisba ír: abba, amelyet a `DATABASE_URL` megnevez (alapból `data/filament-catalog.db`). Ha ez nem kell, előbb állítsd be a `DATABASE_URL`-t. |
| `npm run db:backup` | Mentést készít az adatbázisról (és a feltöltésekről, ha vannak) a `backups/` mappába. Kapcsolók: `-- --keep <n> --dir <mappa>`. | A fájlnévben az idő UTC. Részletek: [Mentés és visszaállítás parancssorból](3-operations.md#mentés-és-visszaállítás-parancssorból). |
| `npm run db:restore` | Visszaállít egy mentést az adatbázis helyére: `npm run db:restore -- <fájl> --yes`. | **Felülírja** a `DATABASE_URL` által megnevezett adatbázist, előtte biztonsági másolatot készít mellé. Előbb állítsd le az appot. A feltöltéseket nem állítja vissza. Részletek: ugyanabban a szakaszban. |
| `npm run package:win` | Windows-csomag készítése (`dist/`), Windows x64-en. | Lásd [Windows-csomag építése](#windows-csomag-építése). |

A `db:*` scriptek üzenetei magyarul íródnak ki.

## Tesztek és lefedettség

A tesztek vitesttel készülnek, és a `tests/` mappában vannak. A komponensteszt egy `.tsx` fájl, amely a tetején a `// @vitest-environment jsdom` sorral kéri a böngészőszerű jsdom környezetet; a többi nodén fut. A fájlok egymás után futnak, mindegyik a saját folyamatában. Minden tesztfájl külön adatbázist és feltöltési mappát kap az ideiglenes mappában, ezért a saját `data/` mappádhoz soha nem nyúlnak.

Mi van a `tests/` mappában:

- A szerverfüggvények, az actionök, az oldalak és a parancssori scriptek tesztjei (a scriptek úgy futnak, ahogy parancsként, a tesztfolyamaton belül, hogy a lefedettség beszámítsa őket).
- Golden fájlok a `tests/golden/` mappában: oldalak és exportok, amelyeket egyszer renderelt ki a rendszer, az őrzött változtatás előtti kódon, és bájtról bájtra összehasonlít velük. Kézzel nem szerkesztjük őket. Piros golden teszt azt jelenti, hogy a kimenet megváltozott: előbb nézd meg, miért. Az `UPDATE_GOLDEN=1 npx vitest run <tesztfájl>` újraírja a goldent, és soha nem ez a módja annak, hogy egy teszt zöld legyen.
- Maguknak a kapuknak a tesztjei: a lint-szabályoknak és kivétel-listáiknak, a naplózási szabályoknak, a changelog-ellenőrzésnek, a docs-ellenőrzésnek és a pull request sablonnak mind van tesztje, így egy szabály megváltoztatása piros tesztként látszik.

Az `npm run test:coverage` ugyanezeket a teszteket futtatja, és a `src/` és a `scripts/` kódját méri a V8-cal. Az a fájl, amelyet egy teszt sem importál, lefedetlennek számít, így a mérés a kódra vonatkozik, nem csak a tesztelt fájlokra. Kimarad: a típusdeklarációk, a JSON fájlok, valamint a Windows-indító és a csomagoló script (`scripts/win/` és `scripts/package-win.mjs`), mert egy átlagos fejlesztői gépen nem futtathatók.

A küszöb 80 százalék az utasításokon, a sorokon, a függvényeken és az ágakon, a `coverage-thresholds.json` fájlból olvasva. Alatta a futás 1-es kilépési kóddal ér véget, bár minden teszt átment, és kiír egy ilyen sort: `ERROR: Coverage for lines (..%) does not meet global threshold (80%)`. A küszöb alsó határ, nem cél.

Az eredmény a terminálban lévő táblázat és a `coverage/` mappa (a HTML jelentés a `coverage/lcov-report/index.html` fájlnál kezdődik; a git figyelmen kívül hagyja a mappát). Egy teljes futás pár percig tart. A CI ugyanezeket a számokat mutatja (lásd a CI szakaszt).

A piros teszt vagy a kód hibája, vagy egy olyan viselkedésváltozás, amelyet szándékosan kell csinálnod. Ne írj át tesztet azért, hogy zöld legyen a futás, hacsak a viselkedésnek nem kell megváltoznia.

## End-to-end tesztek

Az `npm run e2e` az `e2e/` mappa útjait futtatja (Playwright, Chromium): valódi böngészőt az elkészült app ellen. A Playwright maga építi és indítja az appot (`npm run build`, majd `next start`) a `127.0.0.1` címen, véletlen porton, saját adatbázissal és feltöltési mappával, egy ideiglenes mappában, amelyet a végén töröl. A saját `data/` mappádhoz és a `.env` fájlodhoz nem nyúl.

Az utak sorban futnak, egy böngészőben, egyesével: egy adatbázison osztoznak, és az első egy üres app első indítása. Hiba esetén képernyőképek és nyomok maradnak a `test-results/` mappában; ha a `CI` változó be van állítva, a HTML jelentés és az `e2e-results.json` is elkészül (a git mindet figyelmen kívül hagyja). A futás kiírja a `next start` standalone figyelmeztetését, és annál az útnál, amely nem JSON fájlt importál, egy `import_file.unreadable` naplósort: mindkettő várt.

Az első helyi futás előtt telepítsd a böngészőt: `npx playwright install chromium`. A CI ugyanezt teszi, Linuxon kiegészítve a `--with-deps` kapcsolóval a rendszerkönyvtárak miatt.

## Új funkció hozzáadása

Új funkció írásakor a minta a referencia-szelet (a felszerelés oldal): a fájljait, a segédeket és a védőkorlátokat a [docs/reference-slice.md](../reference-slice.md) fájl írja le.

## Windows-csomag építése

A csomagkészítéshez használd az `npm ci --ignore-scripts` parancsot, majd `npm run package:win`. A kiadási sablon a [6-release.md](6-release.md) fájlban van.
