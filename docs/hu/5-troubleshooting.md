# Hibaelhárítás és gyakori kérdések

## Ha az app nem indul

### Mit mutat az indító ablak

Az indító ablak minden üzenetet magyarul és angolul is kiír. Ha az indítás sikerült, ezt látod: `Fut: http://127.0.0.1:3210` (a portszám eltérhet, lásd [Foglalt port](#foglalt-port)), és az ablak pár másodperc múlva bezárul. Ha nem sikerült, a `HIBA / ERROR` felirat után az ok áll, majd egy `Napló / log:` sor a `launcher.log` útvonalával, a `start.bat` pedig megáll (`pause`), így az ablak nyitva marad, és ezt írja: `Az alkalmazás nem indult el. A fenti üzenet segít; részletek: README.txt`. Ha az app 90 másodpercig sem válaszol, ez az üzenet jelenik meg: `Az alkalmazás nem indult el időben. Zárd be ezt az ablakot, és próbáld újra.` Ha hiba után azonnal újra próbálkozol, lásd [Kétszeri indítás](#kétszeri-indítás).

### A launcher.log

Az indító az appot a háttérben indítja, és annak kimenetét a `launcher.log` fájlba írja az adatmappában (alapesetben `%LOCALAPPDATA%\FilamentCatalog`, lásd [Hová kerülnek az adataid?](3-operations.md#hová-kerülnek-az-adataid)). A fájl csak az utolsó indítás naplóját tartalmazza, mert minden háttérben történő indítás felülírja. Nem készül, ha az indító csak egy már futó példányt talál, és akkor sem, ha az adatmappa nem hozható létre. Sikeres indításnál rövid, néhány soros, hiba esetén az indító az utolsó 12 sorát ki is írja az ablakba. Hiba után a napló tartalmazhatja az adatmappa útvonalát, ami alapesetben a Windows-fiókod nevét is tartalmazza (`C:\Users\<neved>\AppData\Local\FilamentCatalog`), ezért töröld ki belőle, mielőtt a naplót bárhová elküldöd.

### Foglalt port

Ha a 3210-es port foglalt, az app nem áll meg: a következő szabad portot használja (3211, 3212, ... 3259-ig), és az ablak a tényleges címet írja ki. Ha mind az 50 port foglalt, ezt látod: `Nincs szabad port 3210 és 3259 között. Zárj be néhány programot, vagy indítsd újra a gépet.` Ha a `FILAMENT_CATALOG_PORT` változóval fix portot kértél, a foglalt port hiba: `A kért <port>-es port foglalt. Adj meg másikat, vagy töröld a FILAMENT_CATALOG_PORT változót.` Hiba az érvénytelen érték is (nem egész szám, 1024 alatti vagy 65535 feletti): `A FILAMENT_CATALOG_PORT értéke érvénytelen: "<érték>" (1024 és 65535 közötti szám kell).` A változó beállításáról a [Környezeti változók](3-operations.md#környezeti-változók-opcionális) rész szól.

### Az adatmappa vagy az adatbázis

Ha az adatmappa nem hozható létre vagy nem írható, ezt látod: `Az adatmappa nem hozható létre vagy nem írható: <útvonal> (<hibakód>)`. Válassz másik mappát a `FILAMENT_CATALOG_DATA_DIR` változóval (lásd [Környezeti változók](3-operations.md#környezeti-változók-opcionális)), vagy javítsd a mappa jogosultságát. Ha az adatbázis nem nyitható meg, az ablak körülbelül másfél percig áll az `Indítás…` sornál, majd ezt írja: `Az adatbázis nem nyitható meg itt: <útvonal>. Lehet, hogy a víruskereső blokkolja, vagy a fájl sérült.` Az üzenet fölött az app naplósorai is megjelenhetnek, a lényeg az utolsó három sor. Engedélyezd az adatmappát a víruskeresődben; ha a fájl sérült, a [Mentés](3-operations.md#mentés) rész Visszaállítás pontja szerint töltsd vissza a mentésedet.

### A csomag fájljai nem találhatók

Ha a `start.bat` ezt írja: `HIBA: a csomag fájljai nem találhatók az indító mellett.`, a `runtime\node.exe` vagy az `app\server.js` hiányzik a `start.bat` mellől. Az üzenet szerint előbb csomagold ki a teljes ZIP-et egy mappába (jobb gomb, Az összes kibontása), és a kicsomagolt mappából indítsd a `start.bat` fájlt. A `stop.bat` ugyanígy jelzi, ha a csomag fájljai hiányoznak mellőle.

### A Windows vagy a víruskereső blokkol

Ha a `start.bat` ezt írja: `HIBA: a mellékelt futtató (runtime\node.exe) nem indítható el.`, a Windows vagy a víruskereső valószínűleg blokkolja a futtatót. A teendőket (a ZIP tiltásának feloldása, a víruskereső kivételei) és a SmartScreen figyelmeztetés leírását a [Windows-figyelmeztetés (SmartScreen)](1-install.md#windows-figyelmeztetés-smartscreen) rész tartalmazza. Ha az indítás a futtató után az adatbázisnál akad el, lásd [Az adatmappa vagy az adatbázis](#az-adatmappa-vagy-az-adatbázis).

## Ha az app fut, de nem találod

### Elvesztetted a címet

Futtasd újra a `start.bat` fájlt. Ha az app már fut, az indító nem indít újat, hanem kiírja a címet (`Az alkalmazás már fut: <cím>`), és megnyitja a böngészőt. A cím eltérhet a `http://127.0.0.1:3210` címtől, ha a 3210-es port foglalt volt. A futó példány címe az adatmappa `server.json` fájljában is megvan (`url` mező).

### Frissítés után a régi verzió nyílik meg

Ha új ZIP-ből indítod a `start.bat` fájlt, de a régi verzió még fut a háttérben, az indító nem indít újat: kiírja, hogy `Az alkalmazás már fut: <cím>`, és a régi példányt nyitja meg. Az ablak tetején ilyenkor is az új verzió száma áll. Előbb lépj ki a régi appból (**Kilépés** gomb), vagy futtasd a `stop.bat` fájlt (az új mappáé is jó: a leállítás az adatmappa alapján találja meg a futó példányt), majd indítsd el a `start.bat` fájlt az új mappából.

### Kétszeri indítás

Ha a `start.bat` fájlra kétszer kattintasz, a második ablak nem indít újat. Ha az első még indul, a második kiírja, hogy `Az alkalmazás már indul…`, megvárja az elsőt, megnyitja ugyanazt az appot, és bezárul; ha az első már fut, a második kiírja, hogy `Az alkalmazás már fut: <cím>`, és a futó appot nyitja meg. Egy sikertelen indítás viszont egy `starting.lock` fájlt hagy az adatmappában, és az indító két percig azt hiszi, hogy még folyik egy indítás. Ha ezalatt újra próbálkozol, az `Az alkalmazás már indul…` után másfél percig vár, majd ezt írja: `Az indítás nem sikerült. Próbáld újra.` Várj két percet a sikertelen indítás után. Ha nem akarsz várni, és az előző indítás hibaüzenettel ért véget (az ablak megállt), futtasd a `stop.bat` fájlt: ha ezt írja, `Az alkalmazás nem fut.`, a `starting.lock` fájlt törölheted az adatmappából, a következő indítás azonnal lefut. Ne töröld, amíg egy indítás még folyik (az ablak az `Indítás…` sornál áll, legfeljebb másfél percig).

## Gyakori kérdések

**A címke QR-kódja nem nyílik meg a telefonomon.**
A telefonnak a kódban lévő címen kell elérnie az appot (a címkeoldalon látod). A `localhost` és a `127.0.0.1` magát a telefont jelenti, a `403` azt, hogy a gépnév nincs a `FILAMENT_CATALOG_ALLOWED_HOSTS` változóban, a Windows-csomag pedig alapból csak a saját gépen figyel: telefonról csak [helyi hálózati módban](1-install.md#helyi-hálózati-mód-elérés-telefonról) érhető el. Lásd: [Címkék beolvasása telefonnal](3-operations.md#címkék-beolvasása-telefonnal). A régi címmel nyomtatott címkét újra kell nyomtatni.

**Bekapcsoltam a helyi hálózati módot, de a telefon nem éri el az appot.**
Nézd meg sorban:

- **Azonos hálózat.** A telefon ugyanazon a Wi-Fi-n legyen, mobilnet és VPN nélkül. A vendég-Wi-Fi és néhány router „kliensizolációja” nem engedi, hogy az eszközök lássák egymást.
- **Nyilvános hálózati profil.** A tűzfal-szabály csak magánhálózaton hat; a `start.bat` ilyenkor kiírja. Ha a saját, megbízható hálózatodról van szó: Gépház → Hálózat és internet → a kapcsolat tulajdonságai → **Magánhálózat**.
- **Hiányzó szabály.** Ha a rendszergazdai kérdést elutasítottad, vagy a frissítés új mappába került, futtasd újra a `lan-on.bat` fájlt.
- **Tiltó szabály.** Ha a Windows egyszer magától kérdezett, és a „Mégse” gombra kattintottál, tiltó szabály jött létre, amely erősebb az engedélyezőnél. Windows Defender tűzfal → Speciális beállítások → Bejövő szabályok: töröld a csomag `runtime\node.exe` fájljára vonatkozó tiltó sorokat.
- **Megváltozott cím.** A router új címet adhatott a gépnek. A `start.bat` kiírja a mostanit; foglald le a routerben (DHCP-foglalás), és nyomtasd újra a címkéket. Ha rossz címet ír ki (több hálózati kártya, VPN), add meg a helyeset a `FILAMENT_CATALOG_LAN_IP` környezeti változóban.

**A nyomtatott címke elcsúszik, levágódik vagy két oldalra kerül.**
A nyomtatási ablakban a méretarány legyen 100%, margó nélkül, fejléc és lábléc nélkül. A címkeoldalon választott papírméretet (ívnél: A4) a nyomtató meghajtójában is állítsd be. A 18.2 előtti Safari nem veszi át a papírméretet az oldalról: válaszd ki a nyomtatási ablakban. A címkeoldal **Teszt-lap** gombja megmutatja az elcsúszást, mielőtt matricát fogyasztasz.

**Miért nem látok címkét (Ideális a géphez, Határeset…) a Tuttirialban?**
Mert még nem adtad meg a felszerelésed. Nyisd meg a **Felszerelés** oldalt, add meg legalább a nyomtatód max. fúvóka- és asztalhőmérsékletét, és mentsd el. A címkék ezután megjelennek.

**Elfogyott a tekercs. Mit csináljak?**
Nyisd meg a filament adatlapját, és az **Esemény rögzítése** résznél válaszd az „Állapotváltás” típust, majd az új állapot legyen „Kiürült” (vagy „Selejtezett”). A tekercs nem számít bele az aktív készletbe, de a története megmarad.

**Hova lettek az adataim?**
Az adatmappában vannak: `%LOCALAPPDATA%\FilamentCatalog`. Ha új ZIP-ből indítottad az appot, az adatok akkor is megvannak, mert az adatmappa a programmappán kívül van. A pontos útvonalat az **Adatkezelés** oldalon látod.

**A „Használtam” gombot nem találom.**
Az adatlapon a tekercseknél és a katalógus „Tekercsek” nézetében van. A Kártyák és a Táblázat nézetben nincs, mert ott egy filamenthez több tekercs is tartozhat.

**Egy tekercs helye „nincs a fában” jelölést kapott. Mi a teendő?**
A helye olyan szöveg, amely nem nevez meg tárolóhelyet. Úgy marad, amíg meg nem változtatod. Ha sok ilyet akarsz egyszerre a fába tenni, nyisd meg a Helyek oldalt, és kattints a **Helyek átvétele** linkre (lásd [Tárolóhelyek](2-features.md#a-szöveges-helyek-átvétele)).

**Bezártam a böngészőt, de az app fut még?**
Igen. Az app a „Kilépés” gombig (vagy a `stop.bat` futtatásáig) a háttérben fut. A böngészőt újra megnyithatod a `start.bat` fájllal, vagy a címen (alapesetben `http://127.0.0.1:3210`).

**Szükség van internetre?**
Nem. Az app magától semmit nem küld el. Egyetlen kivétel: ha a „Kitöltés katalógusból” keresést használod, az app a SpoolmanDB nyilvános katalógusát olvassa az internetről (a keresett szöveg a gépen marad). Ezt a Beállítások oldalon a **Katalógus keresése** kikapcsolásával teheted meg (lásd [A katalógus-keresés és az internet](3-operations.md#a-katalógus-keresés-és-az-internet)). Internet nélkül minden más működik.
