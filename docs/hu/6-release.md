# Kiadás

## Verziózás

A szabályok a [CONTRIBUTING.md](../../CONTRIBUTING.md) fájlban vannak; röviden:

- Semantic Versioning a 0.x alakban: új funkció, vagy bármi, ami a felhasználó saját adataiban látszik, a középső számot emeli (0.2.0 helyett 0.3.0); a javítás az utolsót (0.2.0 helyett 0.2.1).
- Az adatbázis-export formátumának változása (`EXPORT_VERSION` a `src/server/export/json-export.ts` fájlban) vagy egy új migráció a `drizzle/` alatt szerepeljen a changelog-bejegyzésében.
- A verziószámot csak a `package.json` tartalmazza, az `npm version <x.y.z> --no-git-tag-version` állítja (a `package-lock.json`-t az npm vezeti át). Más fájl nem tárolja.

## A kiadás lépései

1. Nevezd át a `CHANGELOG.md` `[Unreleased]` részét az új verzióra és a dátumra (`## [0.3.0] - 2026-12-31`), és nyiss fölé egy új, üres `[Unreleased]`-et.
2. Állítsd be a verziót a `package.json`-ban (például `npm version 0.3.0 --no-git-tag-version`), commit, címke: `v0.3.0`.
3. Készítsd el a csomagot: `npm ci --ignore-scripts && npm run package:win` (Windows x64 gépen; a lépések a [Windows-csomag építése](4-development.md#windows-csomag-építése) szakaszban vannak). A GitHub Release-hez csatolandó fájlok:
   - `dist/FilamentCatalog-<verzió>-win-x64.zip`
   - `dist/FilamentCatalog-<verzió>-win-x64.zip.sha256`
4. A `CHANGELOG.md` új verzió-szakaszát, az angol pontokkal és a `HU:` párjaikkal, használd a GitHub Release kétnyelvű szövegének, az alábbi sablonban.

## A kiadási szöveg sablonja

Az alábbi szöveget másold a Release leírásába, a `<…>` helyeket töltsd ki. Az Újdonságok és a Javítások listát nem kézzel írod: a `CHANGELOG.md` új verzió-szakaszából jönnek (a Fixed és a Security alatti pontok a Javítások alá, az Added, a Changed és a Removed alatti pontok az Újdonságok alá). A Release szövege mindkét nyelvet tartalmazza: ez a magyar blokk, az angol blokk az [angol fejezetben](../en/6-release.md) van.

macOS és Linux alá nincs kész csomag: forrásból futtathatók, lásd [4-development.md](4-development.md).

```markdown
## Filament Catalog v<verzió>

### 🇭🇺 Magyarul

**Letöltés:** `FilamentCatalog-<verzió>-win-x64.zip` (kb. 40 MB) - Windows 10/11, 64 bit.
Nem kell telepíteni semmit: csomagold ki, és kattints duplán a `start.bat` fájlra.

**Újdonságok**
- <…>

**Javítások**
- <…>

**Frissítés korábbi verzióról:** előbb lépj ki a régi alkalmazásból (vagy futtasd a `stop.bat`-ot), különben a `start.bat` a még futó régit nyitja meg. Utána csomagold ki az új ZIP-et egy új mappába, és indítsd onnan.
Az adataid (`%LOCALAPPDATA%\FilamentCatalog`) megmaradnak; a régi programmappa törölhető.
Frissítés előtt érdemes az Adatkezelés oldalon biztonsági mentést letölteni.

**Windows-figyelmeztetés:** a csomag nincs digitálisan aláírva, ezért az első indításkor
megjelenhet „A Windows megvédte a számítógépet”. Kattints: *További információ → Futtatás mindenképpen*.

**Ellenőrző összeg (SHA256):** `<a .sha256 fájl tartalma>`
```
