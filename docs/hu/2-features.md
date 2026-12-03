# Használati útmutató

Egy gyors áttekintés a bal oldali menüről: **Dashboard**, **Katalógus**, **Vásárlások**, **Összehasonlítás**, **Tuttirial**, **Felszerelés**, **Adatkezelés**. A jobb felső sarokban van a nyelvváltó és a **PRO** gomb.

## A menü és a billentyűparancsok

### A bal oldali menü

Széles képernyőn a menü balra kerül. Hét eleme van; az alábbi táblázat első oszlopában a felirat pontosan olyan, ahogy az app mutatja.

| Menüpont | Mire való | Hol van leírva |
| --- | --- | --- |
| Dashboard | A készleted pillanatképe | [A Dashboard](#a-dashboard) |
| Katalógus | A filamentjeid, kereséssel, szűrőkkel és három nézettel | [8. A katalógus nézetei és szűrői](#8-a-katalógus-nézetei-és-szűrői) |
| Vásárlások | A rögzített vásárlásaid, és az új vásárlás űrlapja | [3. Új vásárlás hozzáadása](#3-új-vásárlás-hozzáadása) |
| Összehasonlítás | Legfeljebb hat anyag egymás mellett | [7. Összehasonlítás](#7-összehasonlítás) |
| Tuttirial | A beépített filament-tudásbázis | [6. A Tuttirial használata és a keresés](#6-a-tuttirial-használata-és-a-keresés) |
| Felszerelés | A nyomtatód és a szárítód adatai | [2. Állítsd be a felszerelésedet](#2-állítsd-be-a-felszerelésedet) |
| Adatkezelés | Export, import, mentés és a változásnapló | [9. Adatkezelés: export, import, mentés](#9-adatkezelés-export-import-mentés) |

A menü fölött keresőmező van: írj be egy szót, nyomj Entert, és a **Katalógus** megnyílik a találatokkal. A menü alján a **+ Új filament** és a **+ Új vásárlás** gomb új filamentet, illetve új vásárlást indít. Keskeny képernyőn a menü az oldal tetején van, kis gombok soraként.

### Billentyűparancsok

A parancsok fizikai billentyűzethez valók. Kisbetűvel működnek, Ctrl, Alt vagy Meta nélkül, és nem csinálnak semmit, amíg a kurzor beviteli mezőben, szövegmezőben vagy legördülő listában van.

| Billentyűk | Mi történik |
| --- | --- |
| `/` | A kurzor a keresőmezőbe ugrik, és a tartalma ki van jelölve |
| `n` | Megnyílik az új filament űrlap |
| `g`, majd `d` | Megnyílik a Dashboard |
| `g`, majd `k` | Megnyílik a Katalógus |
| `g`, majd `v` | Megnyílik a Vásárlások oldal |
| `g`, majd `o` | Megnyílik az Összehasonlítás oldal |
| `g`, majd `t` | Megnyílik a Tuttirial |
| `g`, majd `e` | Megnyílik a Felszerelés oldal |
| `g`, majd `a` | Megnyílik az Adatkezelés oldal |

A `g` után a második billentyűt akkor olvassa be az app, ha 900 ms-on belül megnyomod. Ha a táblázatban nem szereplő kisbetű jön, a sorozat megszakad és nem történik semmi, tehát a `g`, majd `n` nem nyit új filamentet.

### A Dashboard

A **Dashboard** a kezdőoldal. Felül öt csempe mutatja az **Összes tekercs**, a **Készleten**, a **Bontatlan**, a **Nyitott tekercs** és az **Anyagprofil** adatait; mindegyik csempe a katalógus megfelelő nézetét nyitja meg. Alattuk találod a **Készlet anyagtípusonként** részt (a mért, a becsült és a névleges mennyiség külön jelölve), az **Elfogyóban**, a **Nyitott tekercsek** és a **Legutóbbi beszerzések** listát. A lista **mind →** linkje a teljes listát nyitja meg.

## 1. Első indítás és nyelv

Az első indításkor a „Válassz nyelvet” ablak jelenik meg. Ez lesz az alapértelmezett nyelv minden induláskor. Később a jobb felső sarokban lévő nyelvváltóval bármikor átállíthatod.

## 2. Állítsd be a felszerelésedet

A **Felszerelés** oldalon megadhatod a nyomtatód és a szárítód adatait. Ebből számolja az app a **Tuttirial** címkéit: minden filamenttípusnál látod, mennyire illik a géped hozzá. Minden mező elhagyható. Amit nem tudsz, hagyd üresen, az app nem talál ki értéket. Az adatok csak a gépeden tárolódnak.

**Nyomtató:**

| Mező | Mit írj ide? |
| --- | --- |
| Nyomtató típusa (neve) | A gép típusneve. Csak tájékoztató. |
| Max. fúvóka-hőmérséklet | A fúvóka legmagasabb hőfoka. A gyártó adatlapján „Max. nozzle temperature”; a legtöbb gépnél 260–300 °C. |
| Max. asztalhőmérséklet | A fűtött asztal legmagasabb hőfoka. Gyakori érték: 100–120 °C. |
| Zárt nyomtatótér (ajtó, burkolat) | Van-e ajtó vagy burkolat a nyomtatótér körül. |
| Fűthető kamra | A kamra aktív fűtése. Ha csak az asztal fűti a zárt teret, válaszd: nem. |
| Max. kamrahőmérséklet | Csak fűtött kamránál töltsd ki. Gyakori érték: 45–65 °C. |
| Fűthető fejek száma | Hány fúvóka fűthető egymástól függetlenül. A legtöbb gépnél 1. |
| Edzett (kopásálló) fúvóka | Szén- és üvegszálas anyagokhoz kell. Ha nem tudod, hagyd a „nem tudom” értéken. |
| Tárgytér | A nyomtatható tér mérete. Csak tájékoztató. |

**Szárító:**

| Mező | Mit írj ide? |
| --- | --- |
| Szárító típusa (neve) | A szárító típusneve. Csak tájékoztató. |
| Legkisebb hőfok / Legnagyobb hőfok | A beállítható hőfoktartomány. Ha csak egy hőfokon működik, a kettő megegyezik. |
| Zónák száma | Hány tekercset lehet külön hőfokkal szárítani. Egyszerű szárítónál 1. |
| Kapacitás (tekercs) | Hány tekercs fér be egyszerre. |
| Teljesítmény | Wattban. Csak tájékoztató. |

Az értékeket a gép dobozán, a típustáblán vagy a gyártó adatlapján találod. A **Mentés** gombbal mented el őket. Ha minden mezőt üresen hagysz, a mentés törli az adatokat (az **Adatok törlése** gomb is ezt teszi).

A Tuttirial a beállításod alapján négy címke egyikét adja minden anyagra:

- **Ideális a géphez**: kényelmesen belefér a gép adataiba.
- **Jól megy**: megy, de kisebb kompromisszummal.
- **Határeset**: a gép a határán jár, vagy valamelyik adat hiányzik.
- **Nem nyomtatható**: a gépeddel nem nyomtatható.

A címke mellett a **Miért?** gombbal indoklást is látsz. Ha a szárítód hőfoktartománya nem éri el egy anyag javasolt szárítási hőfokát, azt is jelzi.

## 3. Új vásárlás hozzáadása

A vásárlás két részből áll: előbb kell egy **filament** (anyagprofil), majd erre rögzíted a **vásárlást**.

1. **Filament felvétele:** kattints a **+ Új filament** gombra. Töltsd ki, amit tudsz (gyártó, terméknév, anyagcsalád, szín…), majd **Filament létrehozása**. Ha hasonló filamentet már felvettél, az adatlapján a **Másolás** gomb egy új változatot indít a régi adataiból.
2. **Vásárlás rögzítése:** kattints a **+ Új vásárlás** gombra. Add meg az eladót, a dátumot és a pénznemet. A **+ Tétel** gombbal annyi tételt vehetsz fel, ahány terméket vettél. Minden tételnél válaszd ki a filamentet, a darabszámot és az egységárat.
3. Az ár, a szállítás és a kedvezmény megadása nem kötelező. Ami nem ismert, maradjon üresen.
4. **Vásárlás rögzítése**: minden darabból külön tekercs jön létre „Bontatlan” állapotban, saját azonosítóval.

Ha egy tekercset vásárlás nélkül szeretnél felvenni, a filament adatlapján a **Tekercs felvétele vásárlás nélkül** résznél megteheted.

A **Vásárlások** oldalon visszanézheted az eddigi vásárlásaidat, a **Katalógus** oldalon a filamentjeidet.

## 4. A filament paramétereinek kézi kitöltése

A filament adatlapját a **Szerkesztés** gombbal nyithatod meg. A mezők csoportokban vannak: azonosítás, szín, fizikai adatok, gyártói nyomtatási ajánlás (fúvóka-, asztal-, kamrahőfok, sebesség…), szárítás és tárolás, és így tovább.

- **Ismeretlen érték = hagyd üresen.** Az app nem tölti ki találgatással. Egy üres mezőt később is kitölthetsz.
- Minden mező mellett megadhatod az **adat eredetét**: gyártói adat, bolt, másodlagos webes forrás, saját mérés vagy becslés. Ez segít később eldönteni, mennyire bízhatsz az értékben.
- **„≈ becslés”**: a becsült értékeket az app minden helyen külön jelöli. Például a tekercs maradéka akkor lesz becslés, ha nem lemérted, hanem a használatból számolod.
- Az adatlapon a **Saját megjegyzések és tapasztalatok** részbe leírhatod, mit tapasztaltál (pl. „215 °C-on a legszebb”), a **Fotók és dokumentumok** résznél képet vagy PDF-et tölthetsz fel (JPEG, PNG, WebP vagy PDF, legfeljebb 10 MB).

## 5. A készlet csökkentése használat után („Használtam”)

Amikor nyomtattál, írd be, mennyi filamentet használtál el:

1. Nyomtatás után a szeletelő megmutatja a darab becsült tömegét grammban.
2. Keresd meg a tekercset: a filament adatlapján, vagy a **Katalógus** „Tekercsek” nézetében (a nézetet a Kártyák / Táblázat / **Tekercsek** kapcsolóval váltod).
3. Kattints a tekercs sorában a **Használtam** gombra.
4. A „Mennyit használtál fel?” ablakban írd be a **Felhasznált (g)** mezőbe a szeletelő becslését (pl. 42). A dátumot és egy megjegyzést (pl. „tartókonzol, 3 db”) is megadhatsz, de ez nem kötelező.
5. **Rögzítés**.

A maradék ekkor **becslésként (≈)** csökken. Ha a tekercs bontatlan volt, „Nyitott” állapotra vált.

**Mikor érdemes lemérni a tekercset?** A szeletelő becslése idővel eltérhet a valóságtól (kidobott anyag, sikertelen nyomtatás). Ha a készlet megbízhatóságát fontosnak tartod, időnként mérd le a tekercset konyhai vagy postai mérlegen:

1. Mérd le a tekercset filamenttel együtt.
2. Vond ki belőle az **üres tekercs tömegét**. Ezt a gyártó adatlapján találod, vagy lemérheted egy már elfogyott tekercsen. Ha felvetted, a filament adatlapján az „Üres tekercs tömege” mezőben is megvan.
3. Az eredmény a tekercs **mért maradéka**. Az adatlapon a tekercsnél az **Esemény rögzítése** résznél válaszd a „Mérés” típust, írd be a **Mért maradék (g)** mezőbe, és kattints a **Rögzítés** gombra.

Ettől kezdve a maradék mért értékként szerepel, nem becslésként.

Ugyanitt rögzíthetsz „Szárítás” és „Állapotváltás” eseményeket is, és az adatlap alján a **Változásnapló** mutatja, mi történt a profillal.

## 6. A Tuttirial használata és a keresés

A **Tuttirial** egy beépített filament-tudástár: minden filamenttípusról (PLA, PETG, ABS, nylon, szénszálas anyagok és még sok más) megtudhatod, mire jó, milyen paraméterekkel érdemes nyomtatni és szárítani, és mik a buktatói.

- A tudástár értékei **általános, tipikus kiinduló tartományok**, nem gyártói adatok. Konkrét tekercsnél mindig a gyártó adatlapja az elsődleges.
- A **Gépemre** oszlopban a címkék (Ideális a géphez / Jól megy / Határeset / Nem nyomtatható) a **Felszerelés** oldalon megadott adataidból számolódnak. Ha még nem adtál meg felszerelést, nincs címke, helyette egy felszólítás látszik a beállításra, és a **Szerkesztés** hivatkozás odavisz.
- **Keresés:** a keresőmezőbe névre, rövidítésre, felhasználásra vagy tulajdonságra is kereshetsz (pl. „kültér uv”, „fogaskerék”, „cf”).
- **Szűrők:** a gépre illeszkedés, a fúvóka (sima vagy edzett kell-e), a kamra (kér-e fűtött kamrát), a hőfok szerint, vagy a **csak ami van a saját készletemben** pipával.
- **Rendezés:** például **Gépre illeszkedés**, **Legkönnyebb elöl**, **Legerősebb elöl**.
- A kártyán a **Részletek** gombbal nyitod ki a nyomtatási és szárítási tippeket, a hátrányokat és a paramétereket. Ha van ilyen anyagból készleted, a **Saját … filamentjeim →** hivatkozás a katalógusba visz.

## 7. Összehasonlítás

Az **Összehasonlítás** oldalon legfeljebb hat anyagot (filamentet) hasonlíthatsz össze egymás mellett.

1. Az „Anyagok kiválasztása” listában jelöld be a kívánt anyagokat. A listát a „Szűkítés” mezőben szűkítheted.
2. A táblázatban az eltérő értékek ki vannak emelve, a becslések jelölve vannak.
3. A **csak az eltérők** és az **üres sorok elrejtése** kapcsolóval átláthatóbbá teheted. A táblázat sorai között külön is kereshetsz (pl. „kamra”, „szárítás”).
4. A „Saját készlet” sorban a tekercseid mennyisége is látszik.

## 8. A katalógus nézetei és szűrői

A **Katalógus** három nézetben mutatja a filamentjeidet: **Kártyák**, **Táblázat** és **Tekercsek** (tekercsenként, tényleges árral, töltöttséggel és maradékkal). A nézetet az oldal tetején váltod.

- **Keresés:** gyártóra, névre, SKU-ra, anyagra, színre, leírásra, megjegyzésre. A keresés szótöredékre és ékezet nélkül is működik. A bal oldali menüben is van gyorskereső.
- **Szűrők:** anyag, gyártó, állapot (pl. „Készleten”, „Elfogyóban”, „Van bontatlan (zárt)”), fúvókahőfok, asztalhőfok, szárítás, kamra és más. A **További szűrők** kibontja a többit (szín, átmérő, dátum, eladó, tárhely…). A **Szűrők törlése** gombbal egy kattintással alaphelyzetbe állsz.
- **Rendezés:** például név, készlet, legutóbbi vásárlás szerint.
- Az **Elfogyóban** jelzés azokra a tekercsekre vonatkozik, amelyekből 200 g alatt maradt.

A **Dashboard** a készletedről ad pillanatképet: hány tekercs van, mennyi anyagtípusonként, mi fogy el és mik a legutóbbi beszerzések.

## 9. Adatkezelés: export, import, mentés

Az **Adatkezelés** oldalon:

- **Mentés és visszaállítás:** itt a **Biztonsági mentés letöltése** gomb és a leírás a teljes mentésről és a visszaállításról (lásd a [Mentés](3-operations.md#mentés) részt is).
- **Export:** „Anyagprofilok – CSV”, „Tekercsek / készlet – CSV” és „Teljes export – JSON”. A CSV Excelben közvetlenül megnyitható.
- **Visszaolvasás (JSON / CSV):** a fenti exportokat itt olvashatod vissza a **Fájl importálása** gombbal. A pontosan egyező profilokat nem duplikálja, tehát biztonságosan újra lefuttathatod.
- **Változásnapló:** az utolsó 60 esemény.

## 10. Demo adatok betöltése és törlése

Ha az app még üres, és szeretnéd kipróbálni, kattints a **Demo adatok betöltése** gombra. Kitalált mintatételek jönnek létre, mindegyik **DEMO** jelölést kap. Ha végeztél, az **Adatkezelés** oldalon a **Demo adatok törlése** gombbal egy kattintással eltávolítod őket. A saját adataidhoz ez nem nyúl hozzá.

A katalógus szűrői között a **DEMO rekordok elrejtése** is megtalálható.
