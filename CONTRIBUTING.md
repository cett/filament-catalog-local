# Contributing / Közreműködés

Short rules for changes and releases. How to set up the project and run the tests: [docs/en/4-development.md](docs/en/4-development.md).

HU: Rövid szabályok a változtatásokhoz és a kiadásokhoz. A projekt felállítása és a tesztek futtatása: [docs/hu/4-development.md](docs/hu/4-development.md).

## The changelog line / A changelog-sor

- The author of a pull request adds the line, in the same pull request, under `[Unreleased]` in [CHANGELOG.md](CHANGELOG.md). One bullet per change the user can see, in English, ending with the number of an issue or pull request of this repository, for example (#42), and on the next line its Hungarian twin that starts with `HU:`. A line taken over from another repository, a fork for example, ends with the full URL of its issue or pull request instead: a bare number would mean a different one here.
  HU: A sort a pull request szerzője adja hozzá, ugyanabban a pull requestben, a [CHANGELOG.md](CHANGELOG.md) `[Unreleased]` része alá. Egy felhasználó számára látható változás egy felsorolásjel, angolul, ennek a repónak egy issue-jának vagy pull requestjének a számával a végén, például (#42), a következő sorban a magyar párja `HU:` kezdettel. A másik repóból, például egy forkból átvett sor a végén az issue vagy a pull request teljes URL-jét viseli: egy csupasz szám itt másik issue-t vagy pull requestet jelentene.
- A pull request that changes a file under `src/`, `drizzle/` or `scripts/win/` must change `CHANGELOG.md`, or the pull request text has a line that starts with `Changelog: none` and gives the reason on the same line, for example `Changelog: none - refactor only`. A pure refactor or test change carries that line. The check `Changelog` runs on every pull request and fails otherwise.
  HU: Az a pull request, amely a `src/`, `drizzle/` vagy `scripts/win/` alatt módosít fájlt, módosítsa a `CHANGELOG.md`-t, vagy a szövegében legyen egy `Changelog: none` kezdetű sor az indoklással ugyanabban a sorban, például `Changelog: none - refactor only`. Ezt a sort viseli a tiszta refaktor és a tesztváltozás. A `Changelog` ellenőrzés minden pull requesten lefut, és ennek hiányában elbukik.

## Versions / Verziók

- Semantic Versioning in the 0.x form: a new feature, or any change the user sees in their own data, raises the minor number (0.2.0 to 0.3.0); a fix raises the patch number (0.2.0 to 0.2.1).
  HU: Semantic Versioning a 0.x alakban: új funkció, vagy bármi, ami a felhasználó saját adataiban látszik, a középső számot emeli (0.2.0 helyett 0.3.0); a javítás az utolsót (0.2.0 helyett 0.2.1).
- A change of the database export format (`EXPORT_VERSION` in `src/server/export/json-export.ts`) or a new migration under `drizzle/` is named in its changelog entry.
  HU: Az adatbázis-export formátumának változása (`EXPORT_VERSION` a `src/server/export/json-export.ts` fájlban) vagy egy új migráció a `drizzle/` alatt szerepeljen a changelog-bejegyzésében.
- The version number is set in `package.json` only, with `npm version <x.y.z> --no-git-tag-version` (npm keeps `package-lock.json` in step). No other file holds it.
  HU: A verziószámot csak a `package.json` tartalmazza, az `npm version <x.y.z> --no-git-tag-version` állítja (a `package-lock.json`-t az npm vezeti át). Más fájl nem tárolja.

## Making a release / Kiadás készítése

1. Rename `[Unreleased]` in `CHANGELOG.md` to the new version and its date (`## [0.3.0] - 2026-12-31`), and open a new, empty `[Unreleased]` above it.
2. Set the version in `package.json`, commit, tag `v<version>`.
3. Build the package (`npm ci --ignore-scripts && npm run package:win` on a Windows x64 machine), attach the ZIP and its `.sha256` file to the GitHub Release.
4. Use the new version section of `CHANGELOG.md`, with the English bullets and their `HU:` twins, as the bilingual text of the GitHub Release.

HU: 1. Nevezd át a `CHANGELOG.md` `[Unreleased]` részét az új verzióra és a dátumra, és nyiss fölé egy új, üres `[Unreleased]`-et. 2. Állítsd be a verziót a `package.json`-ban, commit, címke `v<verzió>`. 3. Készítsd el a csomagot (`npm ci --ignore-scripts && npm run package:win` Windows x64 gépen), és csatold a ZIP-et és a `.sha256` fájlt a GitHub Release-hez. 4. A `CHANGELOG.md` új verzió-szakaszát, az angol pontokkal és a `HU:` párjaikkal, használd a GitHub Release kétnyelvű szövegének.
