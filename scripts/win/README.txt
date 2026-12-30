FILAMENT CATALOG {{VERSION}} – Windows (64 bit)
==================================================

MAGYARUL
--------
Indítás
  1. Csomagold ki a teljes ZIP-et egy mappába (jobb gomb > Az összes kibontása).
  2. Kattints duplán a start.bat fájlra.
  3. Egy rövid ablak megjelenik, majd bezárul, és megnyílik a böngésző. Az
     alkalmazás a háttérben fut, csak a saját gépeden (127.0.0.1), telepítés
     nélkül, és internet nélkül is működik. Egyetlen kivétel az opcionális
     „Kitöltés katalógusból” keresés: ez a SpoolmanDB nyilvános listáját
     olvassa az internetről (a keresett szöveg a gépen marad).
  4. KILÉPÉS: kattints az alkalmazás bal oldali menüjének alján a „Kilépés”
     gombra. (Ha a böngészőt csak bezárod, az alkalmazás a háttérben tovább
     fut; ilyenkor a start.bat újra megnyitja, a stop.bat leállítja.)

Elérés telefonról (helyi hálózati mód, alapból KI)
  Előtte tölts le egy mentést (Adatkezelés oldal). Bekapcsolás: lan-on.bat.
  Az indító ezt kiírja, és csak a beírt IGEN vagy YES után folytatja:

    Helyi hálózati mód. NINCS jelszó: bárki, aki ugyanazon a hálózaton van
    (vendég telefonja, okoseszköz is),
    - látja az összes adatodat, a vásárlásokat, árakat és a feltöltött
      számlákat,
    - letöltheti a teljes mentést,
    - módosíthat és törölhet bármit (visszaállítani csak mentésből lehet),
    - bekapcsolhatja az ügynök-hozzáférést és saját tokent készíthet.
    Csak saját, megbízható hálózaton használd, vendég- vagy nyilvános Wi-Fi-n
    ne. Kikapcsolás: lan-off.bat.
    A "Kilépés" gomb ebben a módban nem látszik; leállítás: stop.bat.

  A Windows rendszergazdai engedélyt kér a tűzfal-szabályhoz. Az indító kiírja a
  címet, ezt nyisd meg a telefonon. Kikapcsolás: lan-off.bat (a szabályt is
  törli). Utána a Beállítások oldalon vond vissza az ismeretlen tokeneket, és
  kapcsold ki az MCP-t / REST-et, ha nem te kapcsoltad be.

A Windows figyelmeztet?
  Az első indításkor megjelenhet „A Windows megvédte a számítógépet”
  (SmartScreen), mert a csomag nincs digitálisan aláírva.
  Kattints: További információ > Futtatás mindenképpen.
  Megelőzés: a kicsomagolás ELŐTT jobb gomb a ZIP-en > Tulajdonságok >
  Tiltás feloldása > OK.

Hol vannak az adataim?
  %LOCALAPPDATA%\FilamentCatalog
  (írd be ezt az Intéző címsorába; a pontos útvonalat az alkalmazás
  Adatkezelés oldala is mutatja). A programmappában nincs adat.

Mentés
  Az Adatkezelés oldalon: „Biztonsági mentés letöltése”. Teljes mentéshez
  (a feltöltött dokumentumokkal) zárd be az alkalmazást, és másold le a
  fenti mappát.

Frissítés
  Előbb lépj ki a régi alkalmazásból (vagy futtasd a stop.bat-ot), különben a
  start.bat a még futó régit nyitja meg. Töltsd le az új ZIP-et, csomagold ki, és
  indítsd onnan. A régi programmappa törölhető; az adataid megmaradnak.

Eltávolítás
  Előbb lépj ki az alkalmazásból (vagy futtasd a stop.bat-ot), majd töröld a programmappát. Ha az adataidra sincs szükség, töröld a
  %LOCALAPPDATA%\FilamentCatalog mappát is. Más nyomot nem hagy a gépen.
  Ha bekapcsoltad a helyi hálózati módot, előbb futtasd a lan-off.bat fájlt,
  különben a tűzfal-szabály a gépen marad.

Ha nem indul
  Az indító ablak kiírja az okot (a napló: %LOCALAPPDATA%\FilamentCatalog\launcher.log). A port foglaltsága nem gond: az alkalmazás
  magától a következő szabad portot választja ({{PORT}}-től felfelé).


ENGLISH
-------
Starting
  1. Extract the whole ZIP into a folder (right-click > Extract All).
  2. Double-click start.bat.
  3. A short window appears and closes by itself, and your browser opens. The
     app runs in the background, only on your own computer (127.0.0.1), with
     no installation, and it works without an internet connection. The one
     exception is the optional "Fill from the catalogue" search: it reads the
     public SpoolmanDB list from the internet (the text you search for stays
     on your computer).
  4. TO QUIT: click the "Quit" button at the bottom of the app's left menu.
     (If you only close the browser, the app keeps running in the background;
     start.bat then just reopens it, and stop.bat stops it.)

Reaching it from a phone (local network mode, OFF by default)
  Download a backup first (Data page). To switch it on: lan-on.bat.
  The launcher prints this and goes on only after you type IGEN or YES:

    Local network mode. There is NO password: anyone on the same network (a
    guest's phone or a smart device too)
    - sees all your data, the purchases, the prices and the uploaded invoices,
    - can download the full backup,
    - can change and delete anything (only a backup brings it back),
    - can switch on the agent access and make a token of their own.
    Use it only on your own, trusted network, never on a guest or public Wi-Fi.
    To switch it off: lan-off.bat.
    The "Quit" button is not shown in this mode; stop the app with stop.bat.

  Windows asks for administrator permission for the firewall rule. The launcher
  prints the address; open it on the phone. To switch it off: lan-off.bat (it
  removes the rule too). Then, on the Settings page, revoke the tokens you do not
  know, and switch off MCP / REST unless you turned them on.

Windows shows a warning?
  On first start you may see "Windows protected your PC" (SmartScreen),
  because the package is not digitally signed.
  Click: More info > Run anyway.
  To avoid it: BEFORE extracting, right-click the ZIP > Properties >
  Unblock > OK.

Where is my data?
  %LOCALAPPDATA%\FilamentCatalog
  (paste this into the File Explorer address bar; the exact path is also
  shown on the app's Data page). The program folder holds no data.

Backup
  On the Data page: "Download backup". For a full backup (including uploaded
  documents) close the app and copy the folder above.

Updating
  First quit the old app (or run stop.bat), otherwise start.bat opens the old
  one that is still running. Download the new ZIP, extract it and start it from
  there. The old program folder can be deleted; your data stays.

Uninstalling
  First quit the app (or run stop.bat), then delete the program folder. If you do not need your data either, also delete
  %LOCALAPPDATA%\FilamentCatalog. Nothing else is left on the computer.
  If you switched on local network mode, run lan-off.bat first, or the firewall
  rule stays on the computer.

If it does not start
  The launcher window tells you why (log: %LOCALAPPDATA%\FilamentCatalog\launcher.log). A busy port is not a problem: the app
  picks the next free port by itself (from {{PORT}} upwards).


Technikai / Technical
  Licenc / licence: MIT (LICENSE.txt). A beépített összetevők licencei /
  licences of bundled components: LICENSES-third-party.txt. A katalógus-keresés
  SpoolmanDB listájának licence / licence of the SpoolmanDB list behind the
  catalogue search: THIRD_PARTY_NOTICES.txt.
  Beépített futtató / bundled runtime: Node.js {{NODE}} (runtime\node.exe,
  licenc / license: runtime\LICENSE-node.txt).
  Haladó / advanced: FILAMENT_CATALOG_DATA_DIR, FILAMENT_CATALOG_PORT,
  FILAMENT_CATALOG_LAN_IP környezeti változók / environment variables.
