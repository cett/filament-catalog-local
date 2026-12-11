# Third-party notices / Harmadik féltől származó anyagok

The licences of the npm packages that the app ships with are listed in the Windows package in `LICENSES-third-party.txt`
(written when the package is built). This file names the data that is not a code package.

HU: A csomagolt npm-függőségek licencei a Windows-csomagban a `LICENSES-third-party.txt` fájlban vannak (a csomag építésekor
készül). Ez a fájl azt az adatot nevezi meg, amely nem kódcsomag.

## SpoolmanDB

- Project: SpoolmanDB, <https://github.com/Donkie/SpoolmanDB>
- Licence: MIT
- Copyright (c) 2024 Donkie

What we use and how:

- The app does not contain the catalogue. When someone uses the "Fill from the catalogue" search, the app downloads the public
  SpoolmanDB filament list (`filaments.json`) at run time, from the address in the setting `FILAMENT_CATALOG_SPOOLMANDB_URL`,
  and keeps a copy in a cache folder next to its database file (see `docs/en/3-operations.md`). A profile that is started from
  a catalogue entry carries a source row that names SpoolmanDB.
- The automated tests contain a small sample of the list (`tests/fixtures/spoolmandb-filaments.sample.json`), so that the tests
  never need the internet. The sample is part of this repository, not of the Windows package.

HU: Az app nem tartalmazza a katalógust. A "Kitöltés katalógusból" keresésnél a SpoolmanDB nyilvános filamentlistáját
(`filaments.json`) futásidőben tölti le a `FILAMENT_CATALOG_SPOOLMANDB_URL` beállítás címéről, és másolatot tart az
adatbázisfájl melletti gyorsítótár-mappában (lásd `docs/hu/3-operations.md`). A katalógus-bejegyzésből indított profil forrás-sora
a SpoolmanDB-t nevezi meg. Az automata tesztek a lista egy kis mintáját tartalmazzák (`tests/fixtures/spoolmandb-filaments.sample.json`),
hogy a tesztekhez ne kelljen internet; a minta a repository része, a Windows-csomagé nem.

### MIT licence

```
MIT License

Copyright (c) 2024 Donkie

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
