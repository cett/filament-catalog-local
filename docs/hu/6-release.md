# Kiadási jegyzet – sablon

Kiadás készítése:

1. `package.json` → `version` (pl. `0.2.0`), commit, címke: `v0.2.0`.
2. `npm ci --ignore-scripts && npm run package:win` (Windows x64 gépen).
3. A GitHub Release-hez csatolandó fájlok:
   - `dist/FilamentCatalog-<verzió>-win-x64.zip`
   - `dist/FilamentCatalog-<verzió>-win-x64.zip.sha256`
4. Az alábbi szöveget másold a Release leírásába, a `<…>` helyeket töltsd ki.

---

## Filament Catalog v<verzió>

### 🇭🇺 Magyarul

**Letöltés:** `FilamentCatalog-<verzió>-win-x64.zip` (kb. 40 MB) – Windows 10/11, 64 bit.
Nem kell telepíteni semmit: csomagold ki, és kattints duplán az `start.bat` fájlra.

**Újdonságok**
- <…>

**Javítások**
- <…>

**Frissítés korábbi verzióról:** csomagold ki az új ZIP-et egy új mappába, és indítsd onnan.
Az adataid (`%LOCALAPPDATA%\FilamentCatalog`) megmaradnak; a régi programmappa törölhető.
Frissítés előtt érdemes az Adatkezelés oldalon biztonsági mentést letölteni.

**Windows-figyelmeztetés:** a csomag nincs digitálisan aláírva, ezért az első indításkor
megjelenhet „A Windows megvédte a számítógépet”. Kattints: *További információ → Futtatás mindenképpen*.

**Ellenőrző összeg (SHA256):** `<a .sha256 fájl tartalma>`

macOS / Linux: nincs kész csomag, forrásból futtatható (lásd [README, fejlesztői rész](4-development.md)).
