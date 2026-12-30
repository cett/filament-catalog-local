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
| `npm run dev` | Fejlesztői mód (`next dev`) a `127.0.0.1` címen, alapértelmezett port: 3000. | Írja a `.next/` mappát. A portot a `-p` kapcsolóval változtathatod, például `npm run dev -- -p 3100` (lásd [Port és állapotellenőrzés](3-operations.md#port-és-állapotellenőrzés)). |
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

A `db:migrate`, `db:seed`, `db:backup` és `db:restore` scriptek üzenetei magyarul íródnak ki. A `db:generate` a drizzle-kit, és angolul ír.

## Tesztek és lefedettség

A tesztek vitesttel készülnek, és a `tests/` mappában vannak. A komponensteszt egy `.tsx` fájl, amely a tetején a `// @vitest-environment jsdom` sorral kéri a böngészőszerű jsdom környezetet; a többi nodén fut. A fájlok párhuzamosan futnak, mindegyik a saját folyamatában. Minden tesztfájl külön adatbázist és feltöltési mappát kap az ideiglenes mappában, ezért a saját `data/` mappádhoz soha nem nyúlnak.

Mi van a `tests/` mappában:

- A szerverfüggvények, az actionök, az oldalak és a parancssori scriptek tesztjei (a scriptek úgy futnak, ahogy parancsként, a tesztfolyamaton belül, hogy a lefedettség beszámítsa őket).
- Golden fájlok a `tests/golden/` mappában: oldalak és exportok, amelyeket egyszer renderelt ki a rendszer, az őrzött változtatás előtti kódon, és bájtról bájtra összehasonlít velük. Kézzel nem szerkesztjük őket. Piros golden teszt azt jelenti, hogy a kimenet megváltozott: előbb nézd meg, miért. Az `UPDATE_GOLDEN=1 npx vitest run <tesztfájl>` újraírja a goldent: ez csak egy szándékos kimenet-változtatásnál helyes (utána nézd meg a `git diff tests/golden` kimenetét), és soha nem ez a módja annak, hogy egy teszt zöld legyen. Egy refaktor után a `git diff tests/golden` üres kell legyen.
- Maguknak a kapuknak a tesztjei: a lint-szabályoknak és kivétel-listáiknak, a naplózási szabályoknak, a changelog-ellenőrzésnek, a docs-ellenőrzésnek és a pull request sablonnak mind van tesztje, így egy szabály megváltoztatása piros tesztként látszik.

Az `npm run test:coverage` ugyanezeket a teszteket futtatja, és a `src/` és a `scripts/` kódját méri a V8-cal. Az a fájl, amelyet egy teszt sem importál, lefedetlennek számít, így a mérés a kódra vonatkozik, nem csak a tesztelt fájlokra. Kimarad: a típusdeklarációk, a JSON fájlok, valamint a Windows-indító és a csomagoló script (`scripts/win/` és `scripts/package-win.mjs`). Ez a projekt tulajdonosának döntése: Windows-specifikusak, és úgy maradnak, ahogy vannak, nem formázzuk és nem mérjük őket. A két Docker-shellscript (`scripts/docker-*.sh`) is kimarad, mert nem JavaScript: a `tests/docker-update-script.test.ts` a frissítő szkriptet valóban lefuttatja egy `docker`-helyettesítővel szemben, a füstteszt-szkript pedig a `.github/workflows/docker.yml` fájlban fut.

A küszöb 80 százalék az utasításokon, a sorokon, a függvényeken és az ágakon, a `coverage-thresholds.json` fájlból olvasva. Alatta a futás 1-es kilépési kóddal ér véget, bár minden teszt átment, és kiír egy ilyen sort: `ERROR: Coverage for lines (..%) does not meet global threshold (80%)`. A küszöb alsó határ, nem cél.

Az eredmény a terminálban lévő táblázat és a `coverage/` mappa (a HTML jelentés a `coverage/lcov-report/index.html` fájlnál kezdődik; a git figyelmen kívül hagyja a mappát). Egy teljes futás pár percig tart. A CI ugyanezeket a számokat mutatja (lásd [CI](#ci)).

A piros teszt vagy a kód hibája, vagy egy olyan viselkedésváltozás, amelyet szándékosan kell csinálnod. Ne írj át tesztet azért, hogy zöld legyen a futás, hacsak a viselkedésnek nem kell megváltoznia.

## End-to-end tesztek

Az `npm run e2e` az `e2e/` mappa útjait futtatja (Playwright, Chromium): valódi böngészőt az elkészült app ellen. A Playwright maga építi és indítja az appot (`npm run build`, majd `next start`) a `127.0.0.1` címen, véletlen porton, saját adatbázissal és feltöltési mappával, egy ideiglenes mappában, amelyet a végén töröl. A saját `data/` mappádhoz és a `.env` fájlodhoz nem nyúl.

Az utak sorban futnak, egy böngészőben, egyesével: egy adatbázison osztoznak, és az első egy üres app első indítása. Hiba esetén képernyőképek és nyomok maradnak a `test-results/` mappában; ha a `CI` változó be van állítva, a HTML jelentés és az `e2e-results.json` is elkészül (a git mindet figyelmen kívül hagyja). A futás kiírja a `next start` standalone figyelmeztetését, és annál az útnál, amely nem JSON fájlt importál, egy `import_file.unreadable` naplósort: mindkettő várt.

Az első helyi futás előtt telepítsd a böngészőt: `npx playwright install chromium`. A CI ugyanezt teszi, Linuxon kiegészítve a `--with-deps` kapcsolóval a rendszerkönyvtárak miatt.

## Kódstílus és ellenőrzések

Ezek kapuk, nem javaslatok: mindegyik elbuktatja a CI-t.

- Az `npm run lint` (ESLint) a stílusszabályok mellett az architektúra-szabályokat is tartalmazza: a környezetet egy helyen olvassa az app (`src/config/env.ts`), az oldalak és a komponensek nem importálják az adatbázis-réteget, az üzenetes átirányítás egy helyen készül (`src/server/action.ts`), az űrlapok és a táblák a sablonokból jönnek (`Field`, `Select`, `DataTable`), nem kézzel épített vezérlőkből, és a `src/` nem hív `console`-t (használd a `src/lib/log.ts` fájlt). A teljes lista és a tesztek, amelyek rögzítik, a [docs/reference-slice.md](../reference-slice.md) fájlban vannak (angol nyelvű).
- Az `npm run typecheck` a TypeScript-ellenőrzés.
- Az `npm run format:check` a Prettier (sorszélesség 140, dupla idézőjel, pontosvessző, záró vessző mindenhol). Az `npm run format` kijavítja, amit talál, és közben átírja a fájlokat: commit előtt futtasd, és nézd meg a diffet.
- Az `npm run i18n:check` a fordításokat ellenőrzi: minden szöveg megvan a `src/i18n/hu.json` és az `src/i18n/en.json` fájlban, a szabályok a `src/i18n/check.ts` fájlban vannak. A CI a `--full` nélkül futtatja; a Tuttirial fordítási körének a `-- --full` kapcsolóval kell zölden végződnie.
- Az `npm run docs:check` a dokumentációt ellenőrzi: mindkét nyelven ugyanazok a fejezetek vannak ugyanazokkal a címsor-szintekkel, minden npm script szerepel ebben a fejezetben mindkét nyelven, a működtetési fejezet környezeti változók táblája egyezik a `src/config/env.ts` fájllal, a relatív linkek és a horgonyaik léteznek, és a README rövid marad. Egy új script a `package.json`-ban ezért új sort kér a Parancsok táblázatba, mindkét nyelven.

## CI

A `.github/workflows/ci.yml` workflow minden pull requesten és minden `main`-re érkező pushon lefut, Node 22-n (ez a tesztelt verzió). Három jobja van:

- `checks`: `npm ci`, majd ebben a sorrendben typecheck, lint, formázás-ellenőrzés, i18n-ellenőrzés, docs-ellenőrzés, a tesztek lefedettséggel és a build. Egy elbukó lépés elbuktatja a jobot, ugyanígy egy teszt, a lefedettségi küszöb vagy a build is. A lefedettség és a tesztek eredménye a job összefoglalójába és egy artifactba kerül akkor is, ha egy lépés elbukott.
- `e2e`: külön job, hogy egy időnként hibázó böngésző ne takarhassa el a unit tesztek eredményét. Telepíti a böngészőt (a Playwright verziója szerint gyorsítótárazva), és futtatja az `npm run e2e` parancsot. Hiba esetén feltölti a jelentést és a nyomokat.
- `report`: csak az ebből a repóból érkező pull requestre fut (a forkról érkező pull request nem írhat kommentet, ott a job összefoglalója a jelentés), és a Dependabotra nem (az ágai ebben a repóban vannak, de a futása csak olvasható tokent kap, így a komment elbukna, és egy piros keresztet tenne egy olyan pull requestre, amelynek az ellenőrzései zöldek). Egy kommentet tesz ki a lefedettséggel és a tesztek eredményével, amelyet a `<!-- ci-coverage-report -->` jelölő alapján talál meg, és helyben frissít. Akkor is lefut, ha a többi job elbukott, így egy piros fej soha nem tartja meg egy korábbi zöld futás kommentjét.

A `.github/workflows/changelog.yml` workflow a changelog-szabályt ellenőrzi (lásd [Pull request nyitása](#pull-request-nyitása)), és újra lefut, ha átszerkeszted a pull request szövegét.

Mit futtass helyben a pull request nyitása előtt: a `checks` job lépéseit és az `e2e` jobot.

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

(A CI még egy fájlt ír, a JSON teszt-jelentést az összefoglalóhoz; a tesztek és a küszöb ugyanaz.)

## Új funkció hozzáadása

Új funkció írásakor a minta a referencia-szelet (a felszerelés oldal): a fájljait, a segédeket és a védőkorlátokat a [docs/reference-slice.md](../reference-slice.md) fájl írja le. A fájl angol nyelvű.

A referencia-szelet egy ültő helyben végigolvasható: egy action-fájl, egy oldal, egy űrlap, egy szervermodul a zod bemenetével, és tesztek minden rétegre. Akkor nyisd meg, ha oldalt, űrlapot, táblát vagy oszlopot adsz hozzá. Megmondja, mikor melyik sablont használd: az űrlap a `Field`, a `Select` és a `FormErrors` sablonból épül, az actionben `runForm`-mal, a tábla a `DataTable`-ből, az összecsukható szakasz a `Disclosure`-ből, a párbeszédablak a `Dialog`-ból, az üzenetes átirányítás a `guard` és a `back` függvényből. Felsorolja a buildet elbuktató védőkorlátokat is, és egy végigvezetett példával zárul (új szöveges mező egy tekercsen). Ha a `src/db/schema.ts` fájlt módosítod, futtasd az `npm run db:generate` parancsot, és told be a `drizzle/` alatti új fájlokat; a migráció az app első kérésénél magától lefut.

Tekercs szárítása: a tekercs utolsó szárítása (`last_dried_at`, `last_dry_temp_c`, `last_dry_hours`) a legutolsó szárítási esemény gyorsítótára. A `src/server/stock/spool-state.ts` eseményvisszajátszása tartja karban. Az eseménylista az igazság: eseményt csak a visszajátszáson keresztül írj (`addSpoolEvent`, az esemény szerkesztése és törlése, a JSON-import a `syncSpoolDrying`-gel). A `spool_events` közvetlen beszúrása, módosítása vagy törlése bármely más fájlban tilos; egy teszt felsorolja, mely fájlok írhatják. A JSON-export nem tartalmazza a gyorsítótárat.

## Pull request nyitása

- Dolgozz saját, beszédes nevű ágon: `feature/<rövid-név>`.
- A pull request szövegét a `.github/pull_request_template.md` sablonból írd (magyarul és angolul): a változtatás típusa, rövid leírás (a probléma és a technikai megközelítés), a kapcsolódó issue, a changelog-sor és az ellenőrzőlista.
- Kapcsolódó issue: `Closes #N`, ha a pull request lezárja az issue-t, `Refs #N`, ha csak egy szelete a többinek. Ha nincs nyitott issue, írd ki ezt; ne találj ki számot.
- Changelog: a `src/`, `drizzle/` vagy `scripts/win/` alatti változtatás sort kér a `CHANGELOG.md` `[Unreleased]` része alá (angol felsorolásjel, amely ennek a repónak egy issue-jának vagy pull requestjének a számával végződik, vagy teljes URL-lel, ha a sort másik repóból vették át, és a következő sorban a magyar párja `HU:` kezdettel). Ha nincs, a pull request szövegében kell egy `Changelog: none` kezdetű sor, az indoklással ugyanabban a sorban, például `Changelog: none - refactor only`. Ennek hiányában a `Changelog` ellenőrzés elbukik. Az a változtatás, amely ezek közül egyik mappát sem érinti (például a csak dokumentációs), nem kér sort. A szabály a [CONTRIBUTING.md](../../CONTRIBUTING.md) fájlban van; ide nem másoljuk.
- Előbb futtasd a [CI](#ci) szakasz listáját, és frissítsd a `docs/` mappát, ha a változtatás kéri.

## Windows-csomag építése

A csomagkészítéshez használd az `npm ci --ignore-scripts` parancsot, majd `npm run package:win`. Windows x64 gép kell hozzá. A kiadás lépései a [6-release.md](6-release.md) fájlban vannak.

Az `npm run package:win` (`scripts/package-win.mjs`) ebben a sorrendben ezt teszi:

1. Tiszta éles buildet készít standalone módban (nem látja a `DATABASE_URL` és az `UPLOAD_DIR` változódat).
2. Összeállítja az appot: a standalone kimenetet, a statikus fájlokat, a `drizzle/` mappát és az indítót.
3. Letölti a Node futtatót Windows x64-re a `runtime/` mappába (ez gyorsítótár, ezért az első futáshoz hálózat kell), és ellenőrzi a SHA256 értékét a scriptben rögzített értékkel és a nodejs.org által közzétettel is. A csomagolt Node verzióját a script `NODE_VERSION` állandója rögzíti; ha módosítod, a hozzá tartozó ellenőrző összeget is cseréld.
4. Hozzáadja a `start.bat`, a `stop.bat`, a `lan-on.bat`, a `lan-off.bat`, a `README.txt` és a licencfájlokat. Megáll, ha egy csomagolt függőség GPL vagy ismeretlen licencű.
5. Kipróbálja az adatbázis-modult a csomagolt `node.exe`-vel, ellenőrzi a tartalmat és az útvonalak hosszát, és megírja a ZIP-et.

A kimenet a `dist/FilamentCatalog-<verzió>-win-x64.zip` és a `dist/FilamentCatalog-<verzió>-win-x64.zip.sha256` (az ellenőrző összeg, majd a ZIP neve), a kicsomagolt mappa mellett. A `<verzió>` a `package.json` `version` mezője. A `dist/` és a `runtime/` nincs a gitben.

A csomag `README.txt` fájlja a `scripts/win/README.txt` fájlból készül, három helykitöltő kitöltésével: `{{VERSION}}` (a `package.json` verziója), `{{NODE}}` (a csomagolt Node verziója) és `{{PORT}}` (az első port, amelyet az indító megpróbál).

A csomag futtatásához csomagold ki, és indítsd a `start.bat` fájlt: a felhasználói lépések a csomag `README.txt` fájljában és az [1-install.md](1-install.md) fájlban vannak, az adatmappa, a frissítés és az eltávolítás a [3-operations.md](3-operations.md) fájlban. Az indító és a csomagoló script kívül esik a lefedettségen. A `.github/workflows/windows.yml` csak akkor fut, ha a `scripts/win/`, a `scripts/package-win.mjs` vagy maga a workflow változik (és kézzel is indítható): Windows futtatón megépíti a csomagot, és a kicsomagolt csomagon lefuttatja a helyi hálózati próbát. Egy ottani változtatást ezen felül próbálj ki Windows gépen.

### A helyi hálózati mód próbája

```bash
npm run build && node scripts/win/smoke-lan.mjs
```

Bármely gépen fut, átmeneti adatmappával: elindítja az appot, be- és kikapcsolja a módot, és ellenőrzi, mikor érhető el a gép hálózati címén. A próba idejére az app tényleg figyel a helyi hálózaton (üres adatbázissal). Windowson a `--package <kicsomagolt mappa>` kapcsolóval a csomag saját `node.exe` és `.bat` fájljait, valamint a tűzfal-szabályt is ellenőrzi. Nem bizonyítja: a rendszergazdai és a tűzfal-ablakot, a „Magán” / „Nyilvános” profil viselkedését, az elérést másik eszközről és a címke beolvasását telefonnal. Az indító tiszta logikája a `scripts/win/lan.cjs` fájlban van (`tests/lan-launcher.test.ts`), a kikapcsolást a `tests/lan-off.test.ts` próbálja csonk szerverrel.
