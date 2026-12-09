# Changelog

<!--
How to add a line (the full rules are in CONTRIBUTING.md):
- One bullet per change the user can see, in English, under [Unreleased], in the right heading (Added, Changed, Fixed,
  Removed, Security). End it with the number of an issue or pull request of this repository, for example (#42). A line taken
  over from another repository, a fork for example, ends with the full URL instead, because a bare number would mean a
  different issue or pull request here.
- On the next line, indented by two spaces, the Hungarian twin that starts with `HU:`.
- A pure refactor or test change gets no line: write `Changelog: none - <reason>` in the pull request text instead.
-->

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions: [Semantic Versioning](https://semver.org/) in the 0.x form.
HU: Formátum: Keep a Changelog. Verziózás: Semantic Versioning, a 0.x alakban.

## [Unreleased]

### Added

- The app can run in Docker: the repository has a `Dockerfile` (a Linux image with the same standalone build as the Windows package, an unprivileged user, the data in one `/data` volume, a health check), a `docker-compose.example.yml` that publishes the port on the local machine only, and `scripts/docker-update.sh` for a manual update (builds the new image while the old container runs, takes a snapshot of the database files, starts the new one and waits for it to be healthy; it never rolls back by itself). A CI workflow builds the image and smoke-tests it. There is no published image and nothing is scheduled; the docs have a new "Running in Docker" section. (https://github.com/cett/filament-catalog-local/pull/60)
  HU: Az app futtatható Dockerben: a tárolóban van `Dockerfile` (Linux-kép a Windows-csomaggal azonos önálló builddel, jogosultság nélküli felhasználóval, az adatokkal egyetlen `/data` kötetben, állapotellenőrzéssel), egy `docker-compose.example.yml`, amely a portot csak a helyi gépen teszi közzé, és a `scripts/docker-update.sh` a kézi frissítéshez (az új képet a régi konténer futása közben építi, pillanatképet készít az adatbázis fájljairól, elindítja az újat, és megvárja, hogy egészséges legyen; magától soha nem lép vissza). Egy CI-munkafolyamat felépíti a képet és füstpróbát futtat rajta. Kész kép nincs közzétéve, és semmi nincs ütemezve; a dokumentációban új "Futtatás Dockerben" szakasz van. (https://github.com/cett/filament-catalog-local/pull/60)
- The Docker image can be reached on the address of the machine and behind a reverse proxy: the new optional setting `FILAMENT_CATALOG_ALLOWED_HOSTS` lists host names (exact match, no port, no wildcard; for example `filament.home,192.168.1.20`) that the host check accepts besides `127.0.0.1`, `localhost` and `[::1]`. Without the setting, a request on any other name gets `403`. Unset, nothing changes; the list is not a sign-in. The compose example and the docs say how to use it, and the Docker smoke test checks a foreign name is still refused and a listed one is answered. (https://github.com/cett/filament-catalog-local/pull/61)
  HU: A Docker-kép elérhető a gép címén és fordított proxy mögött: az új, opcionális `FILAMENT_CATALOG_ALLOWED_HOSTS` beállítás gépneveket sorol fel (pontos egyezés, port és helyettesítő karakter nélkül, például `filament.home,192.168.1.20`), amelyeket a Host-ellenőrzés a `127.0.0.1`, a `localhost` és a `[::1]` mellett elfogad. A beállítás nélkül minden más néven érkező kérés `403`-at kap. Beállítás nélkül semmi nem változik; a lista nem bejelentkezés. A compose-példa és a dokumentáció leírja a használatát, a Docker füstpróba pedig ellenőrzi, hogy az idegen név továbbra is elutasított, a felvett név pedig kap választ. (https://github.com/cett/filament-catalog-local/pull/61)

## [0.2.2] - 2026-12-08

### Fixed

- JSON import, purchases: two different purchases that share only the header (seller, order reference, date, currency, total) both stay, because the items are part of what makes a purchase the same. A purchase with an item of a skipped, uncertain profile is left out together with the spools of its items and reported in the result line. (https://github.com/theGoodOldDeveloper/filament-catalog-local/pull/12)
  HU: JSON-import, rendelések: két különböző rendelés, amely csak a fejlécen (eladó, rendelésszám, dátum, pénznem, végösszeg) egyezik, mindkettő megmarad, mert a tételek is beleszámítanak abba, hogy két rendelés ugyanaz-e. A kihagyott, bizonytalan profilú tételt tartalmazó rendelés kimarad a tételeinek tekercseivel együtt, és az eredménysor jelzi. (https://github.com/theGoodOldDeveloper/filament-catalog-local/pull/12)
- Importing your own full JSON export again no longer doubles the profiles. A profile without a SKU and without a raw material name is now recognised as the same one, and a profile the import cannot tell apart with certainty is skipped (as in the CSV import) and counted on its own in the result line, with the first three names. Profiles that earlier imports already doubled stay as they are. (https://github.com/cett/filament-catalog-local/issues/11)
  HU: A saját teljes JSON export újraimportálása már nem duplázza meg a profilokat. Az SKU és nyers anyagnév nélküli profilt az import azonosnak ismeri fel, a bizonytalanul azonosíthatót pedig kihagyja (mint a CSV import), és külön számolja az eredménysorban, az első három névvel. A korábbi importok által már megduplázott profilok megmaradnak. (https://github.com/cett/filament-catalog-local/issues/11)
- In the compare view, "differences only" no longer hides every row when a single material is chosen. (https://github.com/cett/filament-catalog-local/pull/13)
  HU: Az összehasonlításnál a "csak az eltérők" kapcsoló egyetlen kiválasztott anyagnál már nem rejti el az összes sort. (https://github.com/cett/filament-catalog-local/pull/13)
- The success message of an action (for example "Demo data loaded") is shown on the catalog page instead of an empty box. (https://github.com/cett/filament-catalog-local/pull/13)
  HU: Egy művelet sikerüzenete (például "Demo adatok betöltve") a katalógus oldalon látszik, nem üres doboz. (https://github.com/cett/filament-catalog-local/pull/13)
- The tutorial page no longer crashes when its saved view and sort preference is a stored `null`. (https://github.com/cett/filament-catalog-local/pull/41)
  HU: A Tuttirial oldal nem omlik össze, ha a mentett nézet- és rendezésbeállítás egy eltárolt `null`. (https://github.com/cett/filament-catalog-local/pull/41)

## [0.2.1] - 2026-12-07

### Fixed

- Importing a JSON export with a purchase that mixes profiles you already have and new ones no longer loses the items and spools of the existing profiles while keeping the full order total. A purchase now goes in whole or not at all, the same purchase is not imported again, and purchases and spools attach to the existing profiles. A spool of an existing profile that belongs to no imported purchase is still not imported.
  HU: Egy JSON export importálásakor a már meglévő és új profilokat vegyesen tartalmazó rendelés már nem veszíti el a meglévő profilok tételeit és tekercseit úgy, hogy a teljes végösszeg bekerül. A rendelés egészben kerül be vagy sehogy, ugyanaz a rendelés nem kerül be újra, a rendelések és a tekercsek pedig a meglévő profilokhoz kötődnek. Egy meglévő profil olyan tekercse, amely nem tartozik behozott rendeléshez, továbbra sem importálódik.

## [0.2.0] - 2026-11-24

### Added

- Windows package: `start.bat` starts the app in the background without a window; when it is already running it only opens the browser.
  HU: Windows-csomag: a `start.bat` ablak nélkül, a háttérben indítja az appot; ha már fut, csak megnyitja a böngészőt.
- A Quit button in the left menu (enabled only in the Windows package) and `stop.bat` to stop the app.
  HU: Kilépés gomb a bal oldali menüben (csak a Windows-csomagban engedélyezett), és `stop.bat` az app leállításához.

### Changed

- Windows package: `indito.bat` and `OLVASSEL.txt` are now `start.bat` and `README.txt` (English file names).
  HU: Windows-csomag: az `indito.bat` és az `OLVASSEL.txt` neve `start.bat` és `README.txt` (angol fájlnevek).
- The author link in the left menu points to the author's new web address.
  HU: A szerzői link a bal oldali menüben a szerző új webcímére mutat.

## [0.1.1] - 2026-11-23

### Changed

- The "Notify me" button of the PRO window opens the external sign-up form. The app itself neither sends nor stores an e-mail address.
  HU: A PRO ablak "Értesítést kérek" gombja a külső feliratkozó űrlapot nyitja. Maga az app nem küld el és nem tárol e-mail címet.

## [0.1.0] - 2026-11-23

First release. JSON export format version 1.

### Added

- A free, local-first filament inventory and knowledge base for 3D printing, in Hungarian and English. It runs on your own computer: no account, no cloud.
  HU: Ingyenes, helyben futó filament-leltár és tudástár 3D-nyomtatáshoz, magyarul és angolul. A saját gépeden fut: nincs fiók, nincs felhő.
- Filament profiles filled in by hand: unknown values stay empty, each value can name its source, estimates are marked with "≈", with own notes, photos and documents (JPEG, PNG, WebP or PDF, up to 10 MB).
  HU: Kézzel kitöltött filament-profilok: az ismeretlen érték üres marad, minden értéknél megadható az eredet, a becslések "≈" jelet kapnak, saját megjegyzésekkel, fotókkal és dokumentumokkal (JPEG, PNG, WebP vagy PDF, legfeljebb 10 MB).
- Purchases with several items; each item creates spools of its own, and a spool can also be added without a purchase.
  HU: Vásárlások több tétellel; minden tételből külön tekercsek jönnek létre, és tekercs vásárlás nélkül is felvehető.
- Stock tracking: "I used it" lowers the remainder of a spool as an estimate, a weighing records the measured remainder, and a change log lists the events (drying, state changes).
  HU: Készletkövetés: a "Használtam" becslésként csökkenti a tekercs maradékát, a mérés a mért maradékot rögzíti, a változásnapló pedig az eseményeket (szárítás, állapotváltás) listázza.
- The Tuttirial, a built-in knowledge base of filament types with search, filters and sorting, and a label per material (ideal, works well, borderline, not printable) computed from the printer and dryer on the Equipment page.
  HU: A Tuttirial, beépített filament-tudástár keresővel, szűrőkkel és rendezéssel, anyagonként egy címkével (ideális, jól megy, határeset, nem nyomtatható), amelyet a Felszerelés oldalon megadott nyomtatóból és szárítóból számol.
- A compare view for up to six materials, and a catalog with card, table and spool views, search and filters, and a dashboard of the stock.
  HU: Összehasonlító nézet legfeljebb hat anyaghoz, katalógus kártya-, táblázat- és tekercsnézettel, kereséssel és szűrőkkel, és egy dashboard a készletről.
- A data page: database backup, export (profiles as CSV, spools as CSV, everything as JSON), import of the JSON and CSV files without doubling identical profiles, and demo data that can be loaded and removed.
  HU: Adatkezelés oldal: adatbázis-mentés, export (profilok CSV-ben, tekercsek CSV-ben, minden JSON-ban), a JSON és CSV fájlok visszaolvasása az azonos profilok duplázása nélkül, és betölthető, majd törölhető demo adatok.
- A Windows 10/11 (64-bit) package as a ZIP: no installer, no Node, no administrator rights; the data lives in `%LOCALAPPDATA%\FilamentCatalog`.
  HU: Windows 10/11 (64 bites) csomag ZIP-ben: nem kell telepítő, Node és rendszergazdai jog; az adatok a `%LOCALAPPDATA%\FilamentCatalog` mappában vannak.
- A PRO window that shows what the planned PRO version will contain.
  HU: PRO ablak, amely megmutatja, mi lesz a tervezett PRO verzióban.
