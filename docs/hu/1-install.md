# Telepítés

Rendszerkövetelmény: **Windows 10 vagy 11, 64 bites**. Nem kell telepítő, nem kell Node vagy npm, és rendszergazdai jog sem kell.

1. **Töltsd le** a legfrissebb csomagot a Releases oldalról: `https://github.com/theGoodOldDeveloper/filament-catalog-local/releases/latest`. A fájl neve `FilamentCatalog-<verzió>-win-x64.zip`, kb. 40 MB.
2. **Tiltás feloldása (ajánlott, lásd lent):** jobb gomb a ZIP-en → *Tulajdonságok* → pipa a **Tiltás feloldása** mellett → *OK*.
3. **Kicsomagolás:** jobb gomb a ZIP-en → **Az összes kibontása**. Válassz egy mappát, amit meg is tartasz (pl. `Dokumentumok`). A kicsomagolt mappa kb. 109 MB. A ZIP-en belülről az app nem indítható, az indító ezt ki is írja.
4. **Indítás:** a kicsomagolt mappában kattints duplán a `start.bat` fájlra. Egy rövid ablak megjelenik és bezárul, majd magától megnyílik a böngésző (a cím `http://127.0.0.1:3210`).
5. **Nyelv:** az első indításkor felugró ablakban válaszd ki a nyelvet (magyar vagy angol). Ez lesz az alapértelmezett minden induláskor.

**Kilépés:** kattints az alkalmazás bal oldali menüjének alján a **„Kilépés”** gombra. Az app a háttérben fut, ezért a böngészőlap bezárása nem állítja le; ilyenkor a `start.bat` újra megnyitja, a `stop.bat` pedig leállítja.

Az app alapból csak a saját gépeden figyel (`127.0.0.1`), ezért a tűzfal nem kérdez, és más nem éri el. Ha a 3210-es port foglalt, a következő szabad portot használja; a pontos címet megnyitáskor a böngésző mutatja.

## Helyi hálózati mód (elérés telefonról)

Alapból **ki van kapcsolva**, és csak a gépen, a csomag mappájából kapcsolható be. A felületen nincs kapcsolója. Előtte tölts le egy mentést (**Adatkezelés** oldal → **Biztonsági mentés letöltése**).

**Bekapcsolás:** kattints duplán a `lan-on.bat` fájlra. Az indító kiírja ezt a figyelmeztetést, és csak a beírt `IGEN` vagy `YES` után folytatja:

> Helyi hálózati mód. NINCS jelszó: bárki, aki ugyanazon a hálózaton van (vendég telefonja, okoseszköz is),
> - látja az összes adatodat, a vásárlásokat, árakat és a feltöltött számlákat,
> - letöltheti a teljes mentést,
> - módosíthat és törölhet bármit (visszaállítani csak mentésből lehet),
> - bekapcsolhatja az ügynök-hozzáférést és saját tokent készíthet.
>
> Csak saját, megbízható hálózaton használd, vendég- vagy nyilvános Wi-Fi-n ne. Kikapcsolás: lan-off.bat.
> A "Kilépés" gomb ebben a módban nem látszik; leállítás: stop.bat.

Ezután az indító:

1. rögzíti a portot (a kinyomtatott QR-kódok erre mutatnak, ezért később nem lép a következő portra),
2. felvesz egy Windows tűzfal-szabályt (rendszergazdai engedélyt kér; a szabály csak magánhálózaton és csak a helyi alhálózatról enged be),
3. újraindítja a futó appot, és kiírja a címet, például `http://192.168.1.20:3210`. Ezt nyisd meg a telefonon.

Címkenyomtatás előtt rögzítsd a gép címét a routerben (DHCP-foglalás), különben egy címváltás után a címkék nem nyílnak meg. LAN-módban a `start.bat` ablaka minden indításkor kiírja a címet és a figyelmeztetést, és egy billentyűre zárul; az app tetején egy sáv jelzi a módot.

**Kikapcsolás:** kattints duplán a `lan-off.bat` fájlra. Törli a tűzfal-szabályt, és újraindítja az appot úgy, hogy megint csak a saját gépen figyeljen. Utána a **Beállítások** oldalon vond vissza az ismeretlen tokeneket, kapcsold ki az MCP-t és a REST-et, ha nem te kapcsoltad be, és ellenőrizd a címkék alapcímét és a katalógus címét.

**Eltávolítás előtt** futtasd a `lan-off.bat` fájlt, különben a tűzfal-szabály a gépen marad.

Ha a telefon nem éri el az appot: [Hibaelhárítás](5-troubleshooting.md#gyakori-kérdések).

## Windows-figyelmeztetés (SmartScreen)

A csomag nincs digitálisan aláírva, ezért az első indításkor megjelenhet a „A Windows megvédte a számítógépet” üzenet. Ez nem jelent hibát, a Windows így szól minden ismeretlen, letöltött programra.

- **Megelőzés:** a kicsomagolás előtt oldd fel a tiltást a ZIP-en (2. lépés).
- **Ha mégis megjelenik:** kattints a **További információ** feliratra, majd a **Futtatás mindenképpen** gombra.
- Ha a víruskereső blokkolja a `node.exe` fájlt, az indító egy üzenettel megáll, és nem tűnik el az ablak. A `node.exe` hivatalos, az OpenJS Foundation által aláírt Node.js. Engedélyezd a víruskeresődben, vagy tedd a mappát kivételek közé.
