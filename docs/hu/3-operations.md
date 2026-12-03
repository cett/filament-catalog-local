# Üzemeltetés

## Hová kerülnek az adataid?

A programmappában nincs adat. Az adataid ide kerülnek:

```
%LOCALAPPDATA%\FilamentCatalog
```

Ez általában `C:\Users\<neved>\AppData\Local\FilamentCatalog`. A mappát az app az első indításkor magától létrehozza. Itt van az adatbázis (`filament-catalog.db`) és a feltöltött dokumentumok (`uploads` mappa). A pontos útvonalat az app **Adatkezelés** oldala is mutatja („Itt vannak az adataid”).

## Mentés

- **Gyors mentés:** **Adatkezelés → Biztonsági mentés letöltése**. Ez az adatbázis teljes másolata (filamentek, tekercsek, vásárlások, beállítások), futás közben is biztonságos. A feltöltött dokumentumokat **nem** tartalmazza.
- **Teljes mentés:** lépj ki az appból (Kilépés gomb), majd másold az adatmappát (`%LOCALAPPDATA%\FilamentCatalog`) egy biztonságos helyre, például pendrive-ra.
- **Visszaállítás:** zárd be az appot. Töröld az adatmappából a `filament-catalog.db` kezdetű fájlokat, majd másold oda a mentést `filament-catalog.db` néven. Teljes mentésnél cseréld le a mappa teljes tartalmát.

## Frissítés

1. Töltsd le az új ZIP-et, és csomagold ki egy **új mappába**.
2. Indítsd onnan az `start.bat` fájlt.
3. A régi programmappát törölheted.

Az adataid megmaradnak, mert az adatmappa a programmappán kívül van.

## Eltávolítás

Töröld a programmappát. Ha az adataidat is törölni szeretnéd, töröld a `%LOCALAPPDATA%\FilamentCatalog` mappát is. Az app nem ír a rendszerbe: nincs regisztrációs bejegyzés, szolgáltatás vagy Start menü-ikon.

## Környezeti változók (opcionális)

Az app egyetlen környezeti változó nélkül is elindul: mindegyiknek van működő alapértéke, ezért általában semmit nem kell beállítanod. Csak akkor van rá szükség, ha például az adatbázist vagy a feltöltött dokumentumok mappáját máshová szeretnéd tenni (`DATABASE_URL`, `UPLOAD_DIR`).

Forrásból futtatva másold le a mintafájlt, és a másolatban állítsd be, amit át akarsz írni:

```bash
cp .env.example .env.local
```

Az `.env.local` minden sora ki van kommentezve (alapérték vagy üres érték): a beállítani kívánt sor elejéről töröld a `# ` jelet, és írd át az értéket. A fájlt a Next.js indításkor, a projekt gyökeréből olvassa be (`npm run dev`, `npm run build`, `npm start`), ezért a módosítás az app újraindítása után él. `.env` néven is működik; ha ugyanaz a változó több helyen szerepel, a Next.js sorrendje dönt: a shellben ténylegesen beállított érték, majd `.env.<mód>.local` (`<mód>` fejlesztői módban `development`, egyébként `production`), `.env.local`, `.env.<mód>`, `.env`. Ezek a fájlok a `.gitignore` miatt nem kerülnek a tárolóba, az `.env.example` viszont igen. Az `npm run db:migrate`, `db:seed`, `db:backup` és `db:restore` a projekt gyökerének `.env` fájlját olvassa be (ha van), de nem olvassa az `.env.local`-t és a módfájlokat; a shellben beállított érték itt is elsőbbséget élvez. Ha az `.env.local`-ba írtad a beállítást, ezeknél a parancsoknál add meg a shellben (például bash alatt `DATABASE_URL=file:./data/masik.db npm run db:backup`), vagy tedd az `.env` fájlba.

A változók listájának egyetlen forrása a `src/config/env.ts` (név, alapérték, leírás); az `.env.example` ennek tükre, és a `tests/config-env.test.ts` teszt tartja szinkronban a kettőt (a teszt azt is ellenőrzi, hogy a forráskód nem használ a listán kívüli változót, az indító pedig a listán kívüli `FILAMENT_CATALOG_*` nevet). Új változót mindkét helyen fel kell venni.

A Windows-csomag indítója nem olvas `.env` fájlt, és a csomagba ilyen nem is kerül. A saját változóit maga állítja be (`NODE_ENV`, `HOSTNAME`, `PORT`, `DATABASE_URL`, `UPLOAD_DIR`, `NEXT_TELEMETRY_DISABLED`), ezeket kívülről nem lehet felülírni; háttérben futva a `FILAMENT_CATALOG_ALLOW_QUIT` értékét is beállítja. Az adatmappát a `FILAMENT_CATALOG_DATA_DIR` adja meg. Az app-specifikus változók közül az indító csak hármat olvas a környezetből: `FILAMENT_CATALOG_DATA_DIR` (az adatmappa), `FILAMENT_CATALOG_PORT` (fix port, 1024 és 65535 között) és `FILAMENT_CATALOG_NO_BROWSER` (`1` esetén nem nyit böngészőt). Az operációs rendszer saját változóit (`LOCALAPPDATA`, `SystemRoot`, `ComSpec`) az alapértelmezett adatmappa meghatározásához és a böngésző megnyitásához használja.
