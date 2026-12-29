# Használati útmutató

Egy gyors áttekintés a bal oldali menüről: **Dashboard**, **Katalógus**, **Nyomtatások**, **Vásárlások**, **Költségek**, **Összehasonlítás**, **Tuttirial**, **Felszerelés**, **Adatkezelés**. A jobb felső sarokban van a nyelvváltó és a **PRO** gomb.

## A menü és a billentyűparancsok

### A bal oldali menü

Széles képernyőn a menü balra kerül. Tizenegy eleme van; az alábbi táblázat első oszlopában a felirat pontosan olyan, ahogy az app mutatja.

| Menüpont | Mire való | Hol van leírva |
| --- | --- | --- |
| Dashboard | A készleted pillanatképe | [A Dashboard](#a-dashboard) |
| Katalógus | A filamentjeid, kereséssel, szűrőkkel és három nézettel | [8. A katalógus nézetei és szűrői](#8-a-katalógus-nézetei-és-szűrői) |
| Helyek | A tárolóhelyek fája, és hogy melyik tekercs hol van | [15. Tárolóhelyek](#15-tárolóhelyek) |
| Nyomtatások | Minden nyomtatás a naplózott filamenttel, kereséssel, sikertelen-szűrővel és rendezéssel | [A nyomtatási lista](#a-nyomtatási-lista) |
| Vásárlások | A rögzített vásárlásaid, és az új vásárlás űrlapja | [3. Új vásárlás hozzáadása](#3-új-vásárlás-hozzáadása) |
| Költségek | A nyomtatásaid anyagköltsége havi, anyag, filament és nyomtatás szerint | [A költségek oldala](#a-költségek-oldala) |
| Összehasonlítás | Legfeljebb hat anyag egymás mellett | [7. Összehasonlítás](#7-összehasonlítás) |
| Tuttirial | A beépített filament-tudásbázis | [6. A Tuttirial használata és a keresés](#6-a-tuttirial-használata-és-a-keresés) |
| Felszerelés | A nyomtatód és a szárítód adatai | [2. Állítsd be a felszerelésedet](#2-állítsd-be-a-felszerelésedet) |
| Adatkezelés | Export, import, mentés és a változásnapló | [9. Adatkezelés: export, import, mentés](#9-adatkezelés-export-import-mentés) |
| Beállítások | A felület nyelve, a rendszer-pénznem, az alacsony készlet küszöb, a katalógus-keresés és az AI-ügynökök hozzáférése | [1. Első indítás és nyelv](#1-első-indítás-és-nyelv) |

A menü fölött keresőmező van: írj be egy szót, nyomj Entert, és a **Katalógus** megnyílik a találatokkal. A menü alján a **+ Új filament** és a **+ Új vásárlás** gomb új filamentet, illetve új vásárlást indít. Keskeny képernyőn a menü az oldal tetején van, kis gombok soraként.

### Billentyűparancsok

A parancsok fizikai billentyűzethez valók. Kisbetűvel működnek, Ctrl, Alt vagy Meta nélkül, és nem csinálnak semmit, amíg a kurzor beviteli mezőben, szövegmezőben vagy legördülő listában van.

| Billentyűk | Mi történik |
| --- | --- |
| `/` | A kurzor a keresőmezőbe ugrik, és a tartalma ki van jelölve |
| `n` | Megnyílik az új filament űrlap |
| `g`, majd `d` | Megnyílik a Dashboard |
| `g`, majd `k` | Megnyílik a Katalógus |
| `g`, majd `h` | Megnyílik a Helyek oldal |
| `g`, majd `n` | Megnyílik a Nyomtatások oldal |
| `g`, majd `v` | Megnyílik a Vásárlások oldal |
| `g`, majd `o` | Megnyílik az Összehasonlítás oldal |
| `g`, majd `t` | Megnyílik a Tuttirial |
| `g`, majd `e` | Megnyílik a Felszerelés oldal |
| `g`, majd `a` | Megnyílik az Adatkezelés oldal |
| `g`, majd `s` | Megnyílik a Beállítások oldal |

A `g` után a második billentyűt akkor olvassa be az app, ha 900 ms-on belül megnyomod. Ha a táblázatban nem szereplő kisbetű jön, a sorozat megszakad és nem történik semmi. Az `n` önmagában továbbra is új filament űrlapot nyit; csak `g` után nyitja a Nyomtatások oldalt.

### A nyomtatási lista

A **Nyomtatások** azokat a nyomtatásokat sorolja fel, amelyeket filament-fogyásként rögzítettél egy tekercsen. Egy sor egy nyomtatás: a dátuma, a neve, a filament fogyása (a naplózott gramm, a mértékegységgel), a tekercsek kódjai (mindegyik a tekercsére visz a filament Készlet szakaszában; három látszik, a többi „+N”, ami a nyomtatás oldalára visz), és a megjegyzése. A név nélküli nyomtatás a *Névtelen nyomtatás* néven látszik; a neve azért üres, mert a fogyást névvel nem rögzítettük.

A keresőmező a nyomtatás nevének egy részére keres, kis- és nagybetű, valamint ékezetek nélkül. A **Nyomtatások** szűrő az összes, csak a sikeres vagy csak a sikertelen nyomtatásokat mutatja. A **Projekt**, a **Nyomtató**, a **Filament** és a **Szín** a megadott projekt, nyomtató, filament vagy szín nyomtatásait tartja meg. A többi szűrő tovább szűkíti a listát: a **Nyomtatva ettől** és a **Nyomtatva eddig** dátumtartományt ad (mindkét végpont benne van, a nyomtatás legutolsó dátumára), az **Anyag**, a **Gyártó** és a **Tekercs** pedig azokat a nyomtatásokat tartja meg, amelyekhez a megadott anyagú, gyártójú vagy tekercsen naplózott felhasználás tartozik. A **Szűrők törlése** mindet eltünteti. A rendezés alapból a legutóbbi elöl, de lehet név szerint vagy a legtöbb naplózott gramm szerint is. Az összesítő sor a látott lista nyomtatásainak, grammjainak és sikertelen darabszámát mutatja, egy oldalon 50 nyomtatás van.

Összevonni nyomtatásokat úgy lehet, hogy bejelölöd azokat, amelyeket összevonsz, és a rádiógombbal kiválasztod, melyiket tartod meg, majd a **A kijelölt nyomtatások összevonása** gombot nyomod. A bejelölt nyomtatások eseményei a megtartott nyomtatásba kerülnek, a többi eltűnik a listából, az összesítés nem változik. A megtartott nyomtatás megtartja a sikertelen-jelzését. Hulladék nem vész el: a sikeres megtartott nyomtatás az összes nyomtatás hulladékának összegét kapja, a sikertelenek teljes grammjával; a sikertelen megtartott nyomtatás teljes egészében hulladék, a beleolvasztott sikeres is, a hibaoka pedig a sajátja, vagy ha nincs, az első bejelölt nyomtatásé. Ha nincs neve, átveszi az első bejelölt nevét, a bejelölt nyomtatások megjegyzései pedig a megtartott megjegyzése alá kerülnek. Ha az összefűzött megjegyzés 2000 karakternél hosszabb lenne, az összevonás nem történik meg, és semmi nem változik; előbb rövidítsd meg valamelyik megjegyzést.

A nyomtatási lista oldalanként 25 nyomtatást mutat; az oldalméret a linkben van (10, 25 vagy 50), a lapozás a **Előző** és a **Következő** gombokkal megy. Az összevonás az oldalon bejelölt nyomtatásokra vonatkozik, a fejléc jelölője az oldal összes nyomtatását kijelöli, ezért több egyszerre összevonásához válaszd az 50-es méretet.

Egy nyomtatás nevét, megjegyzését, sikertelen-jelölését, hulladékát vagy hibaokát a listában a nevére kattintva szerkesztheted. A nyomtatás oldalán vannak ezek a mezők és a **Mentés** gomb. A grammokat és a tekercseket itt nem lehet szerkeszteni, azok a naplózott eseményekből jönnek.

**Hulladék és hibaok.** Egy nyomtatáshoz rögzíthető, mi ment kárba. Sikeres nyomtatásnál az **Ebből hulladék (g)** a felhasznált gramm része (tisztítótorony, tisztítás, támasz, egy elrontott darab a tálcáról), nem azon felüli mennyiség; 0 és a nyomtatás grammja között lehet, az üres mező pedig azt jelenti, hogy nincs rögzített hulladék. A sikertelen nyomtatás teljes egészében hulladék, ezért számot nem kér, helyette **Hibaok** adható meg (nem kötelező, egy, az elsődleges): tapadás, spagetti, rétegcsúszás, dugulás vagy alulextrudálás, a filament elakadt, elszakadt vagy kifogyott, minőségi hiba, modell vagy szeletelési hiba, kézzel leállítva (csak ha más ok nincs), nyomtatóhiba vagy áramszünet, egyéb. A lista az okot a sikertelen jelzés mellett mutatja. A **Sikertelen nyomtatás** be- vagy kikapcsolása törli azt a mezőt, amelyik már nem érvényes. Felhasznált grammnak a ténylegesen elfogyott mennyiséget írd be, ne a szeletelő tervezett értékét: a félbeszakadt nyomtatás kevesebbet fogyasztott. A hulladék nem változtat a készleten, a készletértéken, az előrejelzésen és a nyomtatás tárolt költségén, mert a gramm már le van vonva és be van árazva. A korábban rögzített sikertelen nyomtatások teljes egészükben hulladéknak számítanak, ok nélkül. Ha egy nyomtatás grammja később csökken (egy eseményt javítasz vagy törölsz), a beírt hulladék változatlan marad.

**Projekt.** Egy nyomtatás tartozhat egy projekthez: ez rövid, legfeljebb 200 karakteres szabad szöveg, például amit építesz. A mező ott van az **Új nyomtatás** űrlapon, a „Használtam” űrlapon és a nyomtatás oldalán; a már használt projekteket gépelés közben felajánlja, a lista pedig a név alatt mutatja a projektet. A kis- és nagybetű, az ékezet és a két végén lévő szóköz nem csinál két projektet, és a legújabb nyomtatás írásmódja látszik. Több nyomtatásnak egyszerre úgy adhatsz projektet, hogy a listán bejelölöd őket (egy is elég), beírod **A kijelölt nyomtatások projektje** mezőbe, és megnyomod a **Projekt beállítása** gombot; a **Projekt törlése** leveszi a bejelöltekről. Összevonásnál a megtartott nyomtatás projektje marad; ha nincs neki, átveszi az elsőt, amelyik egy beolvasztott nyomtatásnak van, a beolvasztott nyomtatás eltérő projektje pedig elvész. A JSON export a projektet is viszi.

Egy nyomtatást, amelyhez több tekercset használtál, az **Új nyomtatás** gombbal vihetsz fel. Add meg a tárgyat, a dátumot és a megjegyzést, majd tekercsenként egy sort a felhasznált grammmal; a **+ sor** új sort ad. Az űrlap sikeres nyomtatásnál a hulladékot kéri (az összes sorra együtt), a **Sikertelen nyomtatás** bejelölésekor pedig a hibaokot. Minden sor együtt mentődik: ha a rendszer elutasít egy sort, például mert a dátuma korábbi, mint a tekercs egy későbbi eseménye, semmi nem mentődik.

A grammok a naplózott (beírt) mennyiségek. A **Tekercs** szűrő beállításakor a grammoszlop is a nyomtatás teljes mennyiségét mutatja, az összes tekercsét, nem csak a szűrtét. Egy nyomtatást nem korlátoz, mennyi van még a tekercsen: a tekercs maradéka nem megy nulla alá, a nyomtatás viszont a beírt grammot tartja.

Egy nyomtatáshoz meg lehet adni, melyik nyomtatón készült. A lista **Nyomtató** oszlopa mutatja. Ha a Felszerelésben egy nyomtató van, a nyomtatót az app magától beállítja; kettő vagy több esetén az **Új nyomtatás** űrlap és a nyomtatás oldala választót kínál. A korábban rögzített nyomtatások akkor kapják meg a nyomtatót, ha pontosan egy nyomtató van; nulla vagy több esetén üresek maradnak. Összevonásnál az üres cél megkapja az első összevont nyomtatás nyomtatóját. Az export a nyomtatót névvel adja meg, nem azonosítóval: importnál a nyomtatás megtartja a nyomtatóját, ha ebben az adatbázisban van ilyen nevű nyomtató (két azonos nevűnél az első), egyébként nyomtató nélkül jön vissza. A nyomtatók maguk a fájlban lévő nyomtatókkal jönnek vissza.

A nyomtatás anyagköltsége a nyomtatás rögzítésekor számolódik ki, és eltárolódik. Minden tekercs, amelyről fogyott, a felhasznált grammjait a tekercs kezdősúlyához méri, és a tekercs darabárával számol (az egységár, a szállítás és a kedvezmény a vásárláson belül arányosan, ahogy a Vásárlások oldalon), a rögzítés napján érvényes áron. A vásárlás vagy a tekercs későbbi szerkesztése nem módosítja a már rögzített nyomtatás költségét. Ha a nyomtatás rögzítésekor a tekercsnek még nem volt ára vagy kezdősúlya, a költség ismeretlen, és amint a tekercs árat vagy kezdősúlyt kap, a költség kitöltődik. A nyomtatás grammjainak utólagos átírása arányosan módosítja az eltárolt költséget, a rögzítéskor érvényes Ft/g-vel. Ha a nyomtatás költségét a mai árakkal kell kiszámolni (például elírt vételár javítása után), a nyomtatás oldalán az „Újraszámolás a mai árakból” gomb ad áttekintést: a régi és az új költséget soronként mutatja, és csak a jóváhagyás után írja felül a tárolt értéket, egy naplósorral. Ismeretlenné nem teheti a költséget: ha a tekercsek pénzneme eltér, a művelet nem engedélyezett. Akkor látszik a költség, ha minden rész ismert: minden tekercs vásárlásból származik, van kezdősúlya és egységára, és a tekercsek pénzneme egyezik. Egyébként a lista és a nyomtatás oldala ismeretlennek mutatja; részösszeg nincs.

### A költségek oldala

A **Költségek** oldal azt mutatja, mibe került a nyomtatásaid anyaga. Alapból az utolsó tizenkét hónapot mutatja; az **Időszak** szűrő három vagy hat hónapra, összes időre vagy két dátumra állítja. Az **Anyag**, **Gyártó**, **Filament**, **Szín**, **Nyomtató** és **Nyomtatások** (minden, csak a sikeres, csak a sikertelen) szűrő egyszerre szűkíti az összes szakaszt, és az oldal címe tárolja őket, így a szűrt nézet könyvjelzőzhető.

A tetején az összegzés az anyagköltséget, a felhasznált grammokat, a grammonkénti költséget, a nyomtatások számát, egy nyomtatás átlagos és mediánköltségét, és azt mutatja, hány nyomtatásnak nincs tárolt költsége. Alatta megjegyzés áll arról, hogy a grammok mekkora része költségű. A költség nélküli nyomtatás nincs a költségösszegekben, de a grammjai benne vannak a grammösszegekben, és a megjegyzés megszámolja őket. A költség a rögzítéskor eltárolt összeg: a vásárlás későbbi módosítása nem változtatja meg. Ha egy nyomtatás költségét szándékosan frissíteni akarod, a nyomtatás oldalán használd az **Újraszámolás a mai árakból** gombot.

A **Havi bontás** oszlopdiagramja hónaponként mutatja a költséget anyagcsaládonként bontva; a **Gramm** kapcsolóval a grammok látszanak. A diagram alatti táblázat ugyanazokat a számokat adja. A hónap nevére kattintva az a hónap nyomtatásai látszanak. Az **Anyag szerint** és a **Szín és filament szerint** szakasz az anyagcsaládokat és a tíz legnagyobb költségű filamentet listázza; az anyagra kattintva a nyomtatási lista nyílik ugyanarra az időszakra, a filamentre kattintva a filament oldala. A **Nyomtatás szerint** szakasz az átlagot, a mediánt és a sikertelen nyomtatásokat mutatja, és a tíz legdrágább nyomtatást.

A **Havi bontás** és a **Kiadás** szakaszon látható **Havi** / **Éves** kapcsoló mindkettőt évekre váltja: évenként egy oszlop és egy sor, a **Havi bontás** helyén **Éves bontás**. Az egy választás mindkét szakaszt vezérli, és az oldal címében megmarad. Egy évben csak az van benne, amit a szűrők mutatnak, ezért az időszak vagy a dátumok által elvágott év, és a még le nem telt év **töredék** jelölést kap. A nyomtatások évente számítanak: a két hónapban is fogyasztó nyomtatás az évében egyszer szerepel, ezért a hónapok nyomtatásszáma nem adja ki az évét, a gramm, a költség és a hulladék viszont igen. Az évre kattintva az az év hónapokra bontva nyílik meg, a dátumai a **Tól** és az **Ig** mezőben. A többi szakasz nem vált.

A **Gyártó szerint** szakasz, az anyag és a szín szerinti között, minden gyártót felsorol a grammjával, a költségével, a grammonkénti költségével, a nyomtatásaival, az ismeretlen költségű nyomtatások számával és az összköltségből való arányával, a legnagyobb költségűvel kezdve. A két gyártó tekercséből készült nyomtatás mindkettőnél számít, ezért a nyomtatások száma együtt több lehet az összesnél, a gramm és a költség viszont kiadja az összeget. Az ismert költség nélküli gyártónál gondolatjel áll, nem nulla. A gyártóra kattintva ez az oldal arra a gyártóra szűrve nyílik meg, a többi szűrő megtartásával.

A **Projektek és modellek** szakasz egy projekt nyomtatásait összesíti; a projekt nélküli nyomtatás a neve alatt számít, és a sor melletti jelölés mutatja, hogy a kettő közül melyikről van szó. Minden sor a nyomtatásokat, a grammot, a költséget, az ismeretlen költségű és a sikertelen nyomtatások számát, valamint az első és az utolsó dátumot adja; a húsz legnagyobb látszik, a többi egy sorban. A sorra kattintva a nyomtatási lista pontosan ezekkel a nyomtatásokkal nyílik meg, ugyanazokkal a szűrőkkel. Ott a szűrők a rögzített felhasználásokra hatnak, mint ezen az oldalon, a sorok grammja, költsége és dátuma viszont a teljes nyomtatásé, ezért eltérhet; a **Minden nyomtatás mutatása** kilép ebből a nézetből.

A **Hulladék** szakasz, a nyomtatási szakaszok végén, azt mutatja, mennyi grammból nem lett kész darab, és mennyibe került: a sikertelen nyomtatás egésze, a sikeresnél pedig a hulladékként megadott gramm. A hulladék költsége a nyomtatás tárolt költségének ugyanekkora része, ezért sosem kisebb a sikertelen nyomtatások költségénél. Az alatta lévő táblázat a sikertelen nyomtatásokat hibaok szerint listázza (az ok nélküliek a végén), alatta egy sor adja a sikeres nyomtatások hulladékát, amelynek nincs hibaoka: a kettő kiadja a csempék értékét. A havi táblázatban **Ebből hulladék** oszlop van. Az ismeretlen költségű nyomtatás a grammokban számít, a számuk a költség mellett látszik. Az időszak és a szűrők ugyanúgy hatnak, mint az oldal többi részén.

A **Készlet és ellátottság** szakasz azt mutatja, mennyit érnek a polcon lévő tekercsek, és a mostani ütemmel meddig elég a készlet. Nem függ az időszaktól: a szűrők közül csak az **Anyag** hat rá. Az egyetlen kivétel a lent leírt **Az érték alakulása**, amely az időszak hónapjait mutatja. A csempék a készlet értékét, az aktív tekercseket (és hogy hánynak ismert az értéke) és a polcon lévő grammokat adják; az érték becsült maradékra épülő részét külön jelöli. A táblázat anyagonként listázza a tekercseket, a grammot, az értéket és az ellátottság hónapjait, az utolsó sora az összes aktív tekercs. A gondolatjel az ismeretlent jelenti, nem a nullát: az ár nélküli vagy ismeretlen maradékú tekercset megjegyzés számolja meg külön, és nincs az értékben. A másik pénznemben vett tekercs nincs átváltva és nincs az értékben, a selejtezett tekercs maradék értéke pedig veszteség, külön sorban, nem a készletértékben. A **Selejtezett tekercsek havonta** ezt a veszteséget a selejtezésre állítás hónapja szerint bontja, minden időre; az a tekercs, amely állapotesemény nélkül lett selejtezett (szerkesztéssel vagy importtal), a *nincs dátum* sorban van. A szerkesztés nem hagy eseményt, ezért az a tekercs, amelyet egy státuszesemény selejtezett, majd szerkesztéssel nyitottak vissza és selejteztek újra, annak az eseménynek a hónapjában marad. A veszteség a mai beszerzési árral számol, ezért egy vásárlás módosítása a korábbi hónapokat is megváltoztatja. Nem adódik hozzá a nyomtatások hulladékához: a hulladék az, amit a nyomtatások elhasználtak, a veszteség az, ami a kidobott tekercsen maradt. A **Nem nyomtatáshoz rendelt fogyás** azt a grammot listázza, amely a tekercsből fogyott, de nyomtatáshoz nem kötött (a kezdő tömeg, levonva a nyomtatásokat és a lemért maradékot): tisztítás, szárítási veszteség, mérési hiba vagy elveszett anyag. Csak a lemért maradékú tekercs számolható, és a nulla alatti eredmény azt jelenti, hogy az adatok nem jönnek ki: figyelmeztetéssel szerepel. Az ártáblázat minden filament legkisebb, legutóbbi és súlyozott átlagos grammonkénti árát adja, és azt, hogy a tekercsei közül hánynak van ára; a kattintás a filamentet nyitja. **Az érték alakulása** azt mutatja, mennyit ért a polc és hány gramm volt rajta az oldal időszakának egyes hónapjai végén; **Éves** kapcsolóval egy év az év végi, illetve az időszak utolsó hónapjának értékét és grammját adja, és kiírja, melyik hónapé (mindkettő állapot, ezért a hónapok nem adódnak össze). A diagram az értéket mutatja, a táblázatban mindkettő szerepel. Az alkalmazás nem tárol múltbeli értékeket: a tekercsek eseményeiből számolja vissza őket. Egy tekercs a vásárlás hónapjától van a polcon (vásárlási dátum nélkül az átvétel hónapjától), illetve az első eseményétől, ha az korábbi, és a mai beszerzési árán számít. Ezért a múlt is változhat: egy módosított vásárlás, egy szerkesztett vagy törölt esemény és egy törölt tekercs a korábbi hónapokat is megváltoztatja. Az a tekercs, amelyből már fogyott, mielőtt ide rögzítetted, a korai hónapokban teljes tömeggel szerepel. A teljes történetből kimarad, és a táblázat alatt külön meg van számolva: az a tekercs, amelynek sem vásárlási, sem átvételi dátuma nincs, és az, amelynek az eseményei nem adják ki a róla tárolt állapotot (például a kézzel felvett vagy módosított tekercs). Az ár vagy tömeg nélküli és a más pénznemben vett tekercs csak az értékből marad ki: a grammja, ahol ismert, beleszámít, és a táblázat alatt ez is meg van számolva. Az ilyen tekercs bevonásához rögzítsd rajta, ami az eseményeiből hiányzik: a grammot méréssel (az állapotváltozás nem rögzít grammot), a kézzel átírt állapotot, például az üreset vagy a selejtezettet, állapotváltozással.

Az **Előrejelzés** a következő három hónapot becsüli a mostani ütemből: az utolsó három teljes hónap átlagából, a sáv másik vége az utolsó hat hónap átlaga. Három forgatókönyvet mutat (alsó, várható, óvatos) grammban és a fogyás pótlásának költségében, kerekítve, mellette a feltevésekkel. Három teljes hónapnyi fogyás kell hozzá; addig ezt írja ki, és számot nem mutat. A futó hónap külön soron látszik, és egyik átlagban sincs benne. Annak az anyagnak, amelyet még nem vettél, nincs pótlási ára, ezért a költsége gondolatjel, az összes költség pedig ismeretlen; a táblázat alatti sor ilyenkor megadja az ismert árú anyagok költségét önmagában, alsó határként. Becslés a mostani ütemből, nem vásárlási tanács.

Az oldal csak olvas. A tárolt költség nélküli nyomtatásokat a nyomtatási listán a **Csak az ismeretlen költség** szűrővel találod meg.

### Kiadás

A **Kiadás** azt mutatja, mibe kerültek a rendelések a vásárlás hónapja szerint. Külön szakasz és külön szín: nem keveredik a fogyasztás költségével. A diagram és a táblázat ugyanazokat a hónapokat mutatja, mint a **Havi bontás**; a rendelés nélküli hónap ismert nulla. A dátum nélküli rendelések külön sorban állnak, a hónapok és ez a sor együtt adja az összest. **Éves** állásban a sorok évek, mindegyik az ablakba eső hónapjainak összege; a kiadás egész hónapokra vágódik, ezért itt az az év **töredék**, amelyiknek kimarad egy hónapja, vagy még nem telt le.

A rendelés, amelynek nincs beírt végösszege, a tételei szerint számolódik. Ha az értéke ismeretlen (van ár nélküli tétel és nincs végösszeg), a táblázat alatt megnevezzük, és kimarad a kiadásból, a Vásárlások oldalra mutató linkkel. A szállítás és a kedvezmény a kiadás mellett látszik, nem számolódik bele a fogyasztás költségébe.

A **Beszerzési ár kilogrammonként** anyagonként, hónaponként mutatja az árat, a mögötte álló tételek számával. Az árakat csak egy anyagon belül hasonlítsd össze. A **Beszerzési vs használati ár** azt veti össze, mibe került az anyag a megadott időszakban és mibe került a felhasznált gramm; az eltérést árváltozás is okozhatja, és az is, ha más termékeket vettél, mint amiket elhasználtál.

A kezdőlapon a **Kiadás** kártya a mostani hónap eddigi összegét mutatja. A változás az egész előző hónaphoz képest értendő, és a címke ezt kimondja; százalék csak akkor jelenik meg, ha mindkét hónap teljes.

### Beszállítók

A **Beszállítók** szakasz megmutatja, honnan vásároltál, egymás mellett, a lap szűrőinek megfelelő időszakra. Nincs összesített pontszám: a számok egymás mellett állnak, a döntés a tiéd. Az eladók táblázata a rangsorolt eladókat (akiknek elég rendelésük van) listázza kiadás szerint, alattuk egy "Kevés rendelés" csoportban a többiek, és külön, soha nem rangsorolt sorban az eladó nélküli rendelések. Minden sorban szerepel a rendelésszám, a kiadás (ha valamelyik rendelés értéke ismeretlen, "legalább" jelzéssel), az ismert kiadásból ráeső arány (ismeretlen kiadásnál gondolatjel), az ár kilogrammonként minden anyagon át (tájékoztató jellegű: attól függ, mit vásároltál), a szállítási és kedvezmény-arány, a kedvezményes rendelések aránya, és az átlagos szállítási idő, mindegyik a mögötte álló lefedettséggel. A más pénznemben lévő, a demó és az időszakon kívüli (dátum nélküli) rendelés kimarad, és egy jegyzetben szerepel a száma.

Az **Ár kilogrammonként, anyagonként** tábla csak ott hasonlítja össze az árat, ahol két vagy több nevesített eladó szállított azonos anyagcsaládot; a legolcsóbb rangsorolt cellát maga a szó jelöli, soha nem csak a szín, egy nem rangsorolt eladó cellája pedig jelölve van és soha nem legolcsóbb. Az egyetlen eladós anyag nem jelenik meg: az nem összehasonlítás.

### A Dashboard

A **Dashboard** a kezdőoldal. Felül öt csempe mutatja az **Összes tekercs**, a **Készleten**, a **Bontatlan**, a **Nyitott tekercs** és az **Anyagprofil** adatait; mindegyik csempe a katalógus megfelelő nézetét nyitja meg. Alattuk találod a **Készlet anyagtípusonként** részt (a mért, a becsült és a névleges mennyiség külön jelölve), az **Elfogyóban**, a **Nyitott tekercsek** és a **Legutóbbi beszerzések** listát. A lista **mind →** linkje a teljes listát nyitja meg.

A **Nyitott tekercsek** csempéin a tekercs anyaga és készlete mellett a helye is látszik, egy sorban: a legbelső szint mindig teljes, a szülők rövidülnek. A helyre kattintva a tárolóhely oldala nyílik meg, a csempe többi része a tekercs oldalára visz. A **slot** és a **zsák** címke a hely típusát mutatja. A **nincs a fában** azt jelzi, hogy a hely csak szöveg, és nem kapcsolódik a helyek fájához; a **nincs megadva** azt, hogy a tekercsnek nincs helye.

A csempék alatt az **Anyagköltségek** részen három kártya látszik, mindegyik a [költségek oldalára](#a-költségek-oldala) visz. Az **Anyagköltség, _hónap_** kártya (a folyó hónap neve a címében) a hónap eddigi költségét mutatja, összehasonlításul az előző teljes hónappal. Az **Átlagos ár grammonként** az utolsó tizenkét hónap használati átlaga, a legkisebb és a legnagyobb anyaggal. Az **Átlag nyomtatásonként** a nyomtatás átlagos és mediános költsége, a sikertelen nyomtatások arányával. A gondolatjel az ismeretlent jelenti, nem a nullát: a tárolt költség nélküli nyomtatás kimarad az összegekből. Amíg nincs tárolt költségű nyomtatás, a kártyák helyén egy rövid útmutató áll a vásárlásokra és a nyomtatásokra. Amíg van aktív tekercs, két további kártya követi, mindkettő a költségek oldalának készlet-szakaszaira visz: a **Készlet értéke** (az aktív tekercsek számával és a becsült résszel) és az **Ellátottság** (hány hónapig elég a készlet a mostani ütemmel, a legrövidebb anyag, és a fogyóban lévő nyitott tekercsek). Ismeretlen ütemnél az ellátottság gondolatjel és az ok, soha nem szám.

A böngészőfül az app ikonját mutatja: a színes gyűrűt a ponttal, ugyanazt, mint a menü tetején a logó. Ugyanez a kép az ikon, ha az oldalt a telefon vagy a tablet kezdőképernyőjére teszed.

## 1. Első indítás és nyelv

Az első indításkor a „Válassz nyelvet” ablak jelenik meg. Ez lesz az alapértelmezett nyelv minden induláskor. Később a **Beállítások** oldalon bármikor átállíthatod (a bal oldali menüben, vagy `g`, majd `s`).

A **Beállítások** oldalon öt dolog van, és a lista alján egy összecsukott **Haladó beállítások** rész:

- **Nyelv**: a felület nyelve. A mentés után az oldal újratöltődik.
- **Rendszer-pénznem**: egy pénznem van az egész adatbázisban (HUF, USD vagy EUR). Az árak átváltás nélkül ebben a pénznemben tárolódnak. A pénznem addig állítható, amíg nincs vásárlás; ha már van vásárlás, a mező zárva van. Ha valamelyik vásárlás más pénznemben van, mint a rendszer-pénznem, a Beállítások oldal megmondja, hány ilyen van, és az ilyen vásárlások a saját pénznemükben látszanak. Az összes vásárlás egy pénznemben van, ha mindegyik a rendszer-pénznemben van.
- **Alacsony készlet küszöb**: grammban. Az a nyitott tekercs, amelyben ennyi vagy ennél kevesebb filament van, elfogyóban lévőnek számít a Dashboardon és a katalógus szűrőjében (alapértelmezés: 200 g).
- **Katalógus-keresés**: a nyilvános SpoolmanDB filamentlista címe és be/ki kapcsolója. Kikapcsolva a „Kitöltés katalógusból” szakasz nem jelenik meg, és semmi nem töltődik le. Részletek: [A katalógus-keresés és az internet](3-operations.md#a-katalógus-keresés-és-az-internet).
- **AI-ügynök hozzáférés (MCP)**: az MCP végpont kapcsolója (alapból ki van kapcsolva) és a hozzáférési tokenek. A **Token létrehozása** nevet kér (1 és 64 karakter között, még nem használt, a visszavont token neve sem), és az új tokent **egyszer** mutatja, **Másolás** gombbal; később nem kérdezhető le, ezért ha elveszik, vond vissza és hozz létre újat. A lista megmutatja minden token nevét, az első karaktereit, mikor készült és mikor használták utoljára, és hogy él-e; a **Visszavonás** (megerősítés után) azonnal leállítja az azt használó ügynököt. Tokent kikapcsolt kapcsolónál is lehet létrehozni és visszavonni. Az ügynök olvas és ír (nyomtatásokat, tekercsek eseményeit és mezőit, több tekercsre egyszerre egy szárítást is, anyagprofilokat jegyzeteikkel, forrásaikkal és nyomtatási profiljaikkal, beszerzéseket, a felszerelést, az alacsony készlet, a pénznem és a haladó beállításokat, dokumentumokat, a demó adatot, és kérésre egy másolatot az adatbázisról). Törölni is tud: tekercset, beszerzést, profilt vagy annak jegyzetét, forrását, nyomtatási profilját vagy dokumentumát, a nyomtató- vagy a szárítóprofilt, a szárítási küszöböket és a demó adatot, nyomtatásokat tud összevonni és fájlt importálni; ezekhez az ügynöknek `confirm: true`-t kell küldenie, nélküle csak azt a leírást kapja, mi törlődne, és semmi nem változik. Egy tekercs egy eseményének javítása vagy törlése, és egy beszerzés olyan módosítása, amely tekercseket töröl (ehhez `confirm_removal: true` is kell), csak az adott változtatás előnézete után hajtódik végre, az előnézet ujjlenyomatával. A katalógus címét, a két kapcsolót, a tokeneket és a nyelvet nem módosíthatja, és az alkalmazást sem tudja leállítani. **Minden token írhat és törölhet**, csak olvasó token nincs, ezért a kiszivárgott token írási és törlési jog a készletedhez: a kártya ezt a **Token létrehozása** mellett kimondja, a gyanús tokent pedig azonnal vissza kell vonni. Egy olvasás nem ír a változásnaplóba; az ügynök minden MCP-n végzett írása ott van a változásnaplóban (az **Adatok** oldalon) a token nevével, a fenti lista pedig megmutatja, mikor használták utoljára az egyes tokeneket. Lásd [Az MCP végpont és az AI-ügynökök](3-operations.md#az-mcp-végpont-és-az-ai-ügynökök).
- **Haladó beállítások** (alapból összecsukva): négy szám, mindegyiknél **Alapérték** gomb, amely visszateszi az alapértéket a mezőbe. A **Mentés** mind a négyet egyszerre menti: ha valamelyik kívül esik a határon, semmi nem mentődik, és a hibaüzenet a rossz mezőhöz tartozik.
  - **Gyorsítótár-élettartam**: egész óra, 1 és 168 között, alapérték 24. Ennyi ideig marad érvényes a letöltött katalógus, utána a következő keresésnél újra letöltődik.
  - **Illeszkedési tartalék**: egész fok, 0 és 50 között, alapérték 10. Ennyi tartalék kell a gép legnagyobb hőfoka és a javasolt tartomány teteje között az „Ideális a géphez” címkéhez.
  - **Nehézségi küszöb**: egész szám, 0 és 5 között, alapérték 2. Az ennyi vagy ennél kisebb nyomtathatóságú (1–5) anyag legfeljebb „Jól megy” címkét kap; a 0 kikapcsolja a korlátot.
  - **Feltöltés-méretkorlát**: egész megabájt, 1 és 11 között, alapérték 10. A fájlfeltöltésnél ennél nagyobb fájlt az app nem fogad el. A szerver felső határa 12 MB, ennél nagyobbat nem lehet megadni.
  A Tuttirial címkéi a következő megnyitásnál, a feltöltés és a katalógus a következő művelettől már az új értéket használja. A dokumentáció példái az alapértékekre vonatkoznak.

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

**Szárítási küszöbök:**

**Több szárító.** Több szárítót is felvehetsz. Az alapértelmezett szárító kártyája a fenti marad; a többi külön kártyát kap, amelyen menthetsz, a **Legyen alapértelmezett** gombbal alapértelmezetté teheted, vagy a **Törlés** gombbal törölheted. Az **Új szárító** alatt adhatsz hozzá újat: a neve kötelező, és két szárítónak nem lehet ugyanaz a neve (a kis- és nagybetű és a szóközök nem számítanak). Ha az alapértelmezettet törlöd vagy kiüríted, a legkisebb sorszámú másik szárító lesz az alapértelmezett. A mentett szárító **Törlés** és **Adatok törlése** gombja a kártyán még egyszer rákérdez; a kérdés megnevezi a helyeket, amelyek kötése megszűnik. A helyek és a tekercseik megmaradnak.

**A szárító és a helyei.** A szárító tárolóhelyekhez köthető (15. fejezet), például egy szárazdobozhoz vagy egy AMS-hez; a kötést az **Új hely** és az **Átnevezés** ablakban lehet kiválasztani, és egy szárító több helyhez is tartozhat. A saját szárító nélküli hely a felette lévő legközelebbi helyét használja, így egy kötött AMS slotjai az AMS szárítóját. Minden szárító kártyája felsorolja a helyeit, a **Szárítás innen** gombbal.

**Szárítás egy helyről.** Amíg legalább egy hely szárítóhoz van kötve, a **Felszerelés** oldalon ott a **Szárítás indítása egy helyről** szakasz. Válaszd ki a helyet; a benne és alatta lévő bontatlan és nyitott tekercsek ki vannak jelölve, a keresővel másokat is hozzáadhatsz (egy szárításban legfeljebb 50). Az ajánlott hőfok a kijelölt profilok szárítási hőfokai közül a legalacsonyabb, de a szárító maximumánál nem magasabb; az ajánlott idő a leghosszabb. A **Vissza az ajánlottra** eldobja, amit beírtál. Figyelmeztetést kapsz eltérő hőfokú anyagokra, a szárító maximumára vágott ajánlásra, szárítási hőfok nélküli tekercsekre, a férőhelynél több tekercsre és múltbeli napra. A szárító maximuma feletti hőfok és a jövőbeli nap nem menthető. Egy mentés minden kijelölt tekercsre szárítási eseményt rögzít, mindre vagy egyre sem; ha egy tekercsnek későbbi eseménye van, semmi nem íródik, és az üzenet megnevezi. A tekercsek a helyükön maradnak.

A nyomtató és a szárító kártyája mellett van a **Szárítási küszöbök** kártya. Négy mezője van, egy-egy nedvességérzékenységi szinthez (alacsony, közepes, magas, nagyon magas), napokban megadva: ennyi nap után javasolja az app a szárítást egy nyitott tekercsnél. Az alapértékek: 30, 7, 3 és 3 nap. Az üres mező az alapértéket jelenti; a mezőben lévő szám csak akkor érvényes, ha egész szám 1 és 365 között. Hibás érték esetén a mentés nem ír semmit, a hibaüzenet pedig megmondja, melyik szint mezője hibás. Az **Alapértékek visszaállítása** gomb mind a négy mezőt törli. A napokat naptári napokban számoljuk: az utolsó szárítástól, vagy ha a tekercset még sosem szárították, a megnyitás napjától.

A Tuttirial a beállításod alapján négy címke egyikét adja minden anyagra:

- **Ideális a géphez**: kényelmesen belefér a gép adataiba.
- **Jól megy**: megy, de kisebb kompromisszummal.
- **Határeset**: a gép a határán jár, vagy valamelyik adat hiányzik.
- **Nem nyomtatható**: a gépeddel nem nyomtatható.

A címke mellett a **Miért?** gombbal indoklást is látsz. Ha a szárítód hőfoktartománya nem éri el egy anyag javasolt szárítási hőfokát, azt is jelzi.

## 3. Új vásárlás hozzáadása

A vásárlás két részből áll: előbb kell egy **filament** (anyagprofil), majd erre rögzíted a **vásárlást**.

1. **Filament felvétele:** kattints a **+ Új filament** gombra. Töltsd ki, amit tudsz (gyártó, terméknév, anyagcsalád, szín…), majd **Filament létrehozása**. Ha hasonló filamentet már felvettél, az adatlapján a **Másolás** gomb egy új változatot indít a régi adataiból. A rövid szöveges mezők az űrlapon (gyártó, márka, termékfajta, anyagnév, színnév, felület és a többi) legördülő listában kínálják a saját filamentjeid már meglévő értékeit; bármilyen más értéket is beírhatsz.
2. **Vásárlás rögzítése:** kattints a **+ Új vásárlás** gombra. Add meg az eladót és a dátumot. A pénznem a rendszer-pénznem, ezt az űrlap csak mutatja. A **+ Tétel** gombbal annyi tételt vehetsz fel, ahány terméket vettél. Minden tételnél válaszd ki a filamentet, a darabszámot és az egységárat.
2. **Vásárlás rögzítése:** kattints a **+ Új vásárlás** gombra. Add meg az eladót és a dátumot. Az eladó mező legördülő listában kínálja a korábbi vásárlásaidban használt értékeket; új érték beírása továbbra is lehetséges. A tárhely mező, amíg nincs tárolóhelyed, ugyanígy egy szövegmező a korábbi értékekkel; ha van, a helyválasztó jelenik meg (lásd [15. Tárolóhelyek](#15-tárolóhelyek)). Az opcionális **Bolt webcíme** mezőbe a bolt webcímét írhatod (csak http vagy https link fogadható el). Ha az eladónak van korábbi, webcímes vásárlása, a mező a legutóbbival indul; ezt átírhatod. A pénznem a rendszer-pénznem, ezt az űrlap csak mutatja. A **+ Tétel** gombbal annyi tételt vehetsz fel, ahány terméket vettél. Minden tételnél válaszd ki a filamentet, a darabszámot és az egységárat.
3. Az ár, a szállítás és a kedvezmény megadása nem kötelező. Ami nem ismert, maradjon üresen.
4. **Vásárlás rögzítése**: minden darabból külön tekercs jön létre „Bontatlan” állapotban, saját azonosítóval.

Ha egy tekercset vásárlás nélkül szeretnél felvenni, a filament adatlapján a **Tekercs felvétele vásárlás nélkül** résznél megteheted.

A **Vásárlások** oldalon visszanézheted az eddigi vásárlásaidat, a **Katalógus** oldalon a filamentjeidet. A vásárlások oldalanként 25-öt mutatnak, a legújabb elöl; az oldalméret a linkben van (10, 25 vagy 50).

### Vásárlás utólagos módosítása

A **Vásárlások** oldalon minden vásárlásnál van **Szerkesztés** gomb. Az űrlap a mentett adatokkal töltve nyílik meg, és minden javítható: a dátum, az eladó, a bolt webcíme, a rendelésazonosító, a szállítás, a kedvezmény, a végösszeg, a megjegyzés, tételenként pedig a filament, a változat, a darabszám és az árak. Új tételt is felvehetsz. Ha a vásárlás más pénznemben van, mint a rendszer-pénznem, a mentés előtt meg kell erősíteni, hogy ellenőrizted az összegeket: a mentés a rendszer-pénznemre állítja a vásárlást, az összegek nincsenek átváltva.

A vásárlás tekercsei csak addig változnak, amíg ez nem veszélyezteti a készlet előzményeit. Egy tekercs **érintetlen**, amíg bontatlan, nincs maradék-súlya, soha nem bontottad meg és nem mérted, nincs eseménye, és nincs saját megjegyzése, tárolási módja vagy nedvesség-állapota. Minden más tekercs **használatban van, vagy saját adatod van rajta**, ezt a szerkesztés soha nem törli és nem viszi át másik termékhez.

| Mit módosítasz | Mikor szabad | Mi történik a tekercsekkel |
|---|---|---|
| Dátum, eladó, bolt webcíme, rendelésazonosító, szállítás, kedvezmény, végösszeg, megjegyzés, árak, változat | Mindig | Semmi. A költségek azonnal újraszámolódnak. |
| Darabszám növelése, vagy új tétel | Mindig | Új, bontatlan tekercsek jönnek létre új azonosítóval. Az űrlap beérkezési dátuma és helye csak rájuk vonatkozik. |
| Darabszám csökkentése | Amíg marad elég érintetlen tekercs | A legutóbb létrehozott érintetlen tekercsek törlődnek. Az azonosítóik az összegzőn látszanak. |
| Másik filament egy tételhez | Csak ha a tétel minden tekercse érintetlen | A tekercsek átkerülnek az új filamenthez. Ha a kezdősúly a régi filament nettó súlya volt, az új filament nettó súlya lesz. |
| Tétel törlése | Csak ha a tétel minden tekercse érintetlen, és marad legalább egy tétel | A tétel tekercsei törlődnek. |

A zárt változtatás az űrlapon zárt, és megmondja, miért, például: *A termék nem cserélhető: 2 tekercs már használatban van vagy saját adat van rajta (FC-0012, FC-0013)*; a darabszám mezőnél pedig látszik a legkisebb lehetséges darabszám.

A mentés két lépés. A **Tovább az összegzéshez** gomb nem ment semmit: megmutatja, mit fogsz módosítani: a megváltozott mezőket régi és új értékkel, a módosított, hozzáadott és törölt tételeket, hány tekercs jön létre, mely azonosítók törlődnek és melyek kerülnek másik filamenthez, a tényleges tekercsenkénti árat előtte és utána a vásárlás összegével, valamint a figyelmeztetéseket (például hogy a pénznem változik és az összegek nincsenek átváltva, vagy hogy a megadott végösszeg eltér a tételekből számítottól). Innen **Jóváhagyom és mentem**, **Vissza a szerkesztéshez** (a beírt adatok megmaradnak) vagy **Mégse**. Ha közben valami megváltozott, például egy másik lapon megnyitottak egy tekercset, a mentés nem fut le: az oldal jelzi, és az aktuális adatokból újra felépíti az összegzést. A mentett módosítás egy összegző sorral megjelenik az **Adatok** oldal **Változásnaplójában**.

## 4. A filament paramétereinek kézi kitöltése

A filament adatlapját a **Szerkesztés** gombbal nyithatod meg. A mezők csoportokban vannak: azonosítás, szín, fizikai adatok, gyártói nyomtatási ajánlás (fúvóka-, asztal-, kamrahőfok, sebesség…), szárítás és tárolás, és így tovább.

- **Ismeretlen érték = hagyd üresen.** Az app nem tölti ki találgatással. Egy üres mezőt később is kitölthetsz.
- Minden mező mellett megadhatod az **adat eredetét**: gyártói adat, bolt, másodlagos webes forrás, saját mérés vagy becslés. Ez segít később eldönteni, mennyire bízhatsz az értékben.
- **„≈ becslés”**: a becsült értékeket az app minden helyen külön jelöli. Például a tekercs maradéka akkor lesz becslés, ha nem lemérted, hanem a használatból számolod.
- **Megjelenés, kódok és címkék.** A szabad szöveges mezők mellett az adatlapon strukturált mezők is vannak, amelyekre a katalógus szűrni tud: **Színminták (hex lista)** (2-8 szín `#RRGGBB` alakban; az űrlap gépelés közben a színek előnézeti sorát mutatja), **Többszínű irány** (koaxiális vagy hosszanti), **Felület (jelölés)** (matt vagy fényes), **Mintázat (jelölés)** (márvány vagy csillogó), **Áttetsző (jelölés)** és **Sötétben világít (jelölés)** (igen, nem vagy ismeretlen), **Áteresztési távolság (TD)** (a HueForge-érték mm-ben, nagyobb 0-nál és legfeljebb 100), **Származási ország** (a kétbetűs ISO 3166-1 kódok listájából választod, országnévként jelenik meg), **EAN kódok** és **EAN kódok (utántöltő)** (8, 12, 13 vagy 14 számjegy, vesszővel vagy szóközzel elválasztva), **Utántöltő (tekercs nélkül)** és **Címkék** (szabad címkék, vesszővel elválasztva, kisbetűsen és rendezve mentődnek, legfeljebb 20 címke, egyenként legfeljebb 40 karakter). A rossz EAN-ellenőrzőszám csak figyelmeztetést ad az űrlapon (és jelölést a filament-oldalon): menteni így is lehet. Minden más, a szabályokon kívül eső értéket mentéskor üzenettel visszautasít az app. Mindegyik mező elhagyható, és a szabad szöveges felület-, átlátszóság- és effektmezők megmaradnak a leírásra.
- Az adatlapon a **Saját megjegyzések és tapasztalatok** részbe leírhatod, mit tapasztaltál (pl. „215 °C-on a legszebb”), a **Fotók és dokumentumok** résznél képet vagy PDF-et tölthetsz fel (JPEG, PNG, WebP vagy PDF, legfeljebb 10 MB, ezt a limitet a Haladó beállítások módosíthatják).

### Kitöltés katalógusból

Az **Új filament** oldal tetején a **Kitöltés katalógusból** szakasz a [SpoolmanDB](https://github.com/Donkie/SpoolmanDB) nyilvános filamentlistájából (MIT licenc) indít profilt, így nem kell begépelned, amit a lista már tud. Az oldal egyébként ugyanúgy működik: a szakaszt figyelmen kívül hagyhatod, és kézzel töltheted ki az űrlapot.

- **Keresés.** Írj be legalább 3 karaktert (gyártót, terméket, anyagot vagy színt; minden beírt szónak egyeznie kell), és nyomd meg a **Keresés** gombot. Szűkítheted gyártóra és anyagcsaládra. A találatok 20-asával jönnek, színnel, gyártóval, termékkel, anyaggal, átmérővel és tömeggel. Az oldal megnyitása nem megy az internetre; az első keresés igen (lásd [A katalógus-keresés és az internet](3-operations.md#a-katalógus-keresés-és-az-internet)). A gyártólista az első keresés után jelenik meg.
- **Választás.** A találat melletti **Kitöltés** gomb kitölti az alatta lévő űrlapot. Semmi nem mentődik, amíg a **Filament létrehozása** gombot meg nem nyomod, ezért nézd át az értékeket, és javítsd, ami nem stimmel. Az űrlap fölötti sor felsorolja, mi nem töltődött ki; a **Vissza a találatokhoz** visszavisz a kereséshez, és választhatsz másik találatot: az űrlap ekkor újra, abból töltődik ki.
- **Mi töltődik ki.** A gyártó, a terméknév, az anyagcsalád és az anyag a katalógus szerinti névvel, az átmérő, a nettó tömeg, az üres tekercs tömege, a szín (és a többszínű termék színlistája az irányával), a felület- és mintázatjelölés, az áteresztési távolság, a származási ország és a tekercs anyaga (műanyag vagy karton, magyarul írva, mint a demóadatokban). A sűrűség a műszaki adatok közé kerül.
- **Mi nem.**
  - A **fúvóka- és az asztalhőmérséklet** csak minimumot és maximumot tartalmazó tartományból töltődik. A katalógus egyetlen hőmérsékletét nem vesszük át, mert az nem mondja meg a tartományt.
  - A **színnév** üres marad: a szín a termék nevében van (például „Budget Dark Green”), és megbízhatóan nem vágható ki. Ha kell, írd be.
  - Az **áttetsző** és a **sötétben világít** csak „igen” értékkel töltődik. A katalógus nem állít „nem”-et (mindenhol „nem” szerepel, amit nem közöl), ezért az üres mező azt jelenti: nem ismert.
  - A mező határain kívüli érték, vagy a nyolc számjegyű színkód (nem egyértelmű, melyik vége hordozza az átlátszóságot) kimarad, és a „Nem töltődött ki” sorban látszik.
- **Eredet.** Minden kitöltött érték **másodlagos webes forrás** jelölést kap. Ha javítasz egy értéket, az eredet-választót te állítsd át (például saját mérésre); az app nem teszi meg helyetted. Mentéskor a profil egy **forrást** is kap („SpoolmanDB: gyártó, termék”, a lista dátumával és a mezőkkel, amelyek mögött áll) az adatlap Források szakaszában.
- **Már megvan.** Az a találat, amely egy meglévő profilnak megfelel, **Már megvan** jelölést kap a profilra mutató hivatkozással, és nem választható. Az, amelyik csak hasonlít egyre, „Hasonló profil van” szöveget mutat a hivatkozással, és választható marad. Az ellenőrzés mentéskor újra lefut, így az időközben (például másik lapon) felvett termék nem kerül kétszer mentésre; az üzenet megnevezi a meglévő profilt. A kézzel begépelt profilt ez a szabály nem tiltja.
- **Internet nélkül.** Ha a lista nem tölthető le, a szakasz kiírja, hogy a katalógus most nem érhető el, az alatta lévő űrlap pedig a szokásos módon működik. Ha van régebbi másolat, a keresés azt használja, és kiírja a dátumát. A **Frissítés most** azonnal újra próbálja a letöltést.
- **Kikapcsolás.** Ha a Beállítások oldalon a **Katalógus keresése** ki van kapcsolva, a szakasz nem jelenik meg (lásd [A katalógus-keresés és az internet](3-operations.md#a-katalógus-keresés-és-az-internet)).
- **Forrás és licenc.** A szakasz hivatkozással megnevezi a forrását (SpoolmanDB, MIT licenc). A licencszöveg a `THIRD_PARTY_NOTICES.md` fájlban van.

## 5. A készlet csökkentése használat után („Használtam”)

Amikor nyomtattál, írd be, mennyi filamentet használtál el:

1. Nyomtatás után nézd meg, hány gramm fogyott el ténylegesen. Befejezett nyomtatásnál a szeletelő tömegértéke közel van ehhez; a félbeszakadtnál a fogyás kisebb a tervezettnél.
2. Keresd meg a tekercset: a filament adatlapján, vagy a **Katalógus** „Tekercsek” nézetében (a nézetet a Kártyák / Táblázat / **Tekercsek** kapcsolóval váltod).
3. Kattints a tekercs sorában a **Használtam** gombra.
4. A „Mennyit használtál fel?” ablakban írd be a **Felhasznált (g)** mezőbe a ténylegesen elfogyott grammot (pl. 42) és a tárgy nevét. A dátumot átírhatod, megjegyzést adhatsz (pl. „tartókonzol, 3 db”), megadhatod a **Projekt** nevét, bejelölheted a **Sikertelen nyomtatás** jelölőt, és rögzítheted a sikeres nyomtatás hulladékát vagy a sikertelen hibaokát (lásd [A nyomtatási lista](#a-nyomtatási-lista)); ezek nem kötelezők.
5. **Rögzítés**.

A maradék ekkor **becslésként (≈)** csökken. Ha a tekercs bontatlan volt, „Nyitott” állapotra vált.

**Mikor érdemes lemérni a tekercset?** A szeletelő becslése idővel eltérhet a valóságtól (kidobott anyag, sikertelen nyomtatás). Ha a készlet megbízhatóságát fontosnak tartod, időnként mérd le a tekercset konyhai vagy postai mérlegen:

1. Mérd le a tekercset filamenttel együtt.
2. Vond ki belőle az **üres tekercs tömegét**. Ezt a gyártó adatlapján találod, vagy lemérheted egy már elfogyott tekercsen. Ha felvetted, a filament adatlapján az „Üres tekercs tömege” mezőben is megvan.
3. Az eredmény a tekercs **mért maradéka**. Az adatlapon a tekercsnél az **Esemény rögzítése** résznél válaszd a „Mérés” típust, írd be a **Mért maradék (g)** mezőbe, és kattints a **Rögzítés** gombra.

Ettől kezdve a maradék mért értékként szerepel, nem becslésként.

**Utolsó szárítás.** A tekercs adatai között az **Utolsó szárítás** sor mutatja a legutóbbi szárítás dátumát, hőfokát és idejét: a filament-oldal tekercs-listájában, és a katalógus tekercs-táblázatában a státusz alatt. Csak az látszik, ami rögzítve van: ha nincs megadva a hőfok vagy az idő, a sor csak a dátumot mutatja. Ha a tekercsnek nincs rögzített szárítása, a sor nem jelenik meg. Az app mindig a dátum szerint legutolsó szárítás-eseményből számolja: ha egy régebbi szárítást utólag javítasz vagy törölsz, a sor követi.

**Szárítás javasolt.** Ha egy nyitott tekercs régóta áll, a filament-oldal tekercs-listájában a státusz mellett és a katalógus tekercs-táblázatában a státusz alatt megjelenik a „Szárítás javasolt (N nap)” jelvény. Az N naptári napokat jelent: a legutóbbi szárítás óta, vagy ha a tekercset még sosem szárították, a bontás óta. A jelvény tooltipje megmondja az anyag nedvességérzékenységi szintjét, a határ napjait és azt a dátumot, ahonnan számoltunk. A határ az anyag szintjétől függ: alacsony szintnél 30 nap, közepesnél 7 nap, magasnál és nagyon magasnál 3 nap. Ezeket az értékeket a Felszerelés oldalon, a **Szárítási küszöbök** kártyán átállíthatod (lásd a 2. szakaszt). A zárt, az üres és a selejtezett tekercsnél soha nincs jelvény, és ahol az anyag szintjét nem ismerjük (például a PP-nél), ott sincs. A „Használtam” űrlapon halk megjegyzés jelzi, ha szárítást javasol az app; a rögzítést ez nem akadályozza, az űrlap a szokásos módon mentődik.

A **Szárítás °C / óra** mezői a profilban megadott szárítási hőfokkal és idővel indulnak, ha a profilban van ilyen adat. Rögzítés előtt bármikor átírhatod vagy törölheted őket. Csak szárítás-eseménynél tárolódnak: más típusú eseménynél (mérés, nyomtatás, állapot, megjegyzés) mentéskor üresek maradnak.

Ugyanitt rögzíthetsz „Szárítás” és „Állapotváltás” eseményeket is, és egy eseményt utólag javíthatsz vagy törölhetsz (lásd [Egy esemény utólagos javítása vagy törlése](#egy-esemény-utólagos-javítása-vagy-törlése)). A filament-oldalon a **Változásnapló** külön szakasz: azt mutatja, mi történt magával a profillal, a tekercsek eseményeit nem (lásd [14. A változásnapló és a filament törlése](#14-a-változásnapló-és-a-filament-törlése)).

### Egy esemény utólagos javítása vagy törlése

A tekercs alatti naplóban (az **Esemény rögzítése** résznél, legújabb esemény elöl) minden sornak van **Szerkesztés** és **Törlés** gombja. Nyomtatáskor nem jelennek meg.

**Az eseménylista az igazság.** A program a tekercs állapotát az eseményeiből számolja ki: az **alapállapotból** indul (bontatlan, nincs mérve, nincs megnyitva, nincs szárítva, a maradék ismeretlen), és sorban alkalmazza az eseményeket. Az eseményeket a **dátumuk** rendezi, az azonos napiakat a rögzítésük sorrendje. Az események a tekercs hat adatát kezelik: az állapotát, a maradékát (és hogy az mért vagy becsült), az utolsó mérés dátumát, a megnyitás dátumát és a nedvesség-állapotát. A tekercs többi adatát (hely, tárolási mód, súly, ár, megjegyzés) egy eseménymódosítás soha nem érinti. Ha törlöd egy tekercs utolsó eseményét, a tekercs oda tér vissza, amit a megmaradt események adnak, és az alapállapotba, ha nem marad egy sem.

A **Szerkesztés** az **Esemény rögzítése** űrlap mezőit nyitja meg, a mentett eseménnyel kitöltve. Minden módosítható, a típus is. A **Tovább az összegzéshez** nem ment semmit. A **Törlés** közvetlenül az összegzőre visz.

Az összegző, még semmi mentése nélkül, megmutatja:

- mi változik az eseményben, a régi és az új értékkel;
- a tekercset előtte és utána, mezőnként;
- a **későbbi eseményeket**, amelyek értéke elmozdul, a régi és az új értékkel: egy korábbra vett vagy a napló közepén módosított esemény megváltoztatja az utána következők becslését;
- a figyelmeztetéseket és azt, miért nem menthető egy változtatás (lásd lent).

Csak a **Jóváhagyom és mentem** (vagy **Jóváhagyom és törlöm**) gomb ment. A **Vissza a szerkesztéshez** (szerkesztésnél) és a **Mégse** nem ment semmit. Ha közben változott valami, például ugyanezt a filamentet egy másik lapon is megnyitottad, és ott rögzítettél egy eseményt, nem mentünk semmit: a *Az adatok időközben változtak, nézd át újra az összegzést* üzenetet és friss összegzőt kapsz.

**A tekercs kézi módosítása felülíródik.** Ha a tekercs adatait kézzel is átírtad (**Tekercs adatainak szerkesztése**) úgy, hogy az eltér attól, amit az eseményei adnak, az összegző figyelmeztet: *A tekercs adatait kézzel is módosították. A mentés ezeket felülírja azzal, amit az eseménylista ad*, minden ilyen mező régi és új értékével. Ha jóváhagyod, a tekercs az eseményeit követi.

**A kivétel: a kézzel megadott állapot és nyitási dátum megmarad.** A kézzel beállított, a *Bontatlantól* különböző állapot (például *Selejtezett*, vagy *Nyitott* úgy, hogy mögötte nincs nyomtatás) megmarad; a kézzel *Bontatlanra* állított tekercs nem. A kézzel megadott nyitási dátum is megmarad. Mindkettő megmarad, ha a változtatás az események szerint nem érinti őket: a csere előtti és utáni visszajátszás ugyanazt az állapotot és dátumot adja, ezért az összegző nem mutat rájuk változást. A tekercs többi adata (a maradék mennyiség, a forrása, az utolsó mérés és a nedvességi megjegyzés) a régi módon, az eseményekből számolódik újra.

**Egy tárolt eseménynél korábbi dátumú esemény.** Ha új eseményt rögzítesz (a **Rögzítés** gombbal vagy a **Használtam** gombbal), és a dátuma egy már a naplóban lévő esemény előtti, nem kerül be azonnal, mert az utána következő eseményeket megváltoztatja. Ugyanilyen összegzőre kerülsz, és a **Jóváhagyom és rögzítem** menti. Az utolsó eseménynél későbbi dátumú esemény azonnal bekerül, pontosan úgy, mint eddig, és a kézzel átírt értékeket megtartja.

**Egy régi, nem olvasható állapotváltás.** Az állapotváltás az új állapotát csak az esemény jegyzetének elején tárolja, az akkori nyelven. A program minden ismert nyelven beolvassa. Ha egy jegyzetet úgy átírtak, hogy már nem állapotnévvel kezdődik, a program nem tudja, milyen állapotot állított be az az esemény, és soha nem találgat. Ilyenkor a tekercs *többi* eseményének minden módosítása elutasított, és az összegző mindkét eseményt megnevezi: azt, amelyiket módosítani akartál, és azt, amelyik nem olvasható. Maga a nem olvasható esemény szerkeszthető és törölhető: az űrlapja állapot nélkül nyílik meg, és megmondja, miért. Válassz állapotot a megtartásához, vagy töröld. Ha egy tekercsen két ilyen esemény van, egyik sem módosítható: ez ismert korlát. Hagyd őket, ahogy vannak; a tekercs többi adata a **Tekercs adatainak szerkesztése** résznél továbbra is javítható.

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

A táblázatban a strukturált megjelenés-, kód- és címkemezőknek (4. szakasz) is van sora; a színminták itt a hex értékek listájaként jelennek meg.

## 8. A katalógus nézetei és szűrői

A **Katalógus** három nézetben mutatja a filamentjeidet: **Kártyák**, **Táblázat** és **Tekercsek** (tekercsenként, tényleges árral, töltöttséggel és maradékkal). A nézetet az oldal tetején váltod. A Kártyák, a Táblázat és a Tekercsek nézet alapból oldalanként 25 sort mutat; az oldalméret a linkben van (10, 25 vagy 50), és a nézetváltás megtartja.

- **Keresés:** gyártóra, névre, SKU-ra, anyagra, színre, leírásra, megjegyzésre. A keresés szótöredékre és ékezet nélkül is működik. A bal oldali menüben is van gyorskereső.
- **Szűrők:** anyag, gyártó, állapot (pl. „Készleten (bontatlan + nyitott)”, „Elfogyóban”, „Van bontatlan (zárt)”), fúvókahőfok, asztalhőfok, szárítás, kamra és más. A **További szűrők** kibontja a többit (szín, átmérő, dátum, eladó, tárhely…). A **Szűrők törlése** gombbal egy kattintással alaphelyzetbe állsz.
- **Jelölőszűrők** (a **További szűrők** alatt): **Felület (jelölés)**, **Mintázat (jelölés)**, **Áttetsző (jelölés)**, **Sötétben világít (jelölés)** és **Címke**. A felület-, mintázat- és címkelista csak azokat az értékeket kínálja, amelyekkel legalább egy filamented rendelkezik. Az **Áttetsző** és a **Sötétben világít** szűrő a megadott igenre vagy nemre szűr: az a filament, amelynek az értéke nem ismert, egyikre sem illeszkedik. A címke egész címkeként illeszkedik („silk” nem találja a „silky”-t); a címsorban több címkét is megadhatsz vesszővel elválasztva (`tags=silk,fast`), és a filamentnek mindegyikkel rendelkeznie kell.
- A keresés megtalálja a **címkéket**, az **EAN kódokat**, a **színminták** hex értékét (pl. `FF0000`) és a kétbetűs **országkódot** (pl. `HU`); az országnévre nem keres.
- **Rendezés:** például név, készlet, legutóbbi vásárlás szerint.
- Az **Elfogyóban** jelzés azokra a nyitott tekercsekre vonatkozik, amelyekből 200 g vagy kevesebb maradt.

A **Dashboard** a készletedről ad pillanatképet: hány tekercs van, mennyi anyagtípusonként, mi fogy el és mik a legutóbbi beszerzések.

## 9. Adatkezelés: export, import, mentés

Az **Adatkezelés** oldalon:

- **Mentés és visszaállítás:** itt a **Biztonsági mentés letöltése** gomb és a leírás a teljes mentésről és a visszaállításról (lásd a [Mentés](3-operations.md#mentés) részt is).
- **Tárolóhelyek a JSON-ban:** a fájl viszi a helyeket (`locations`), minden tekercs helyét (`location_ref`) és annak előzményét, hogy hol volt (`moves`). A kulcsok csak akkor íródnak ki, ha van bennük valami, és a fájlformátum verziója nem változik. A tekercs `location` mezője marad a szöveg, ezért a régebbi verzió, amely az új kulcsokat eldobja, ezt megtartja. Importkor egy hely a kódja, majd a szülője és a neve alapján egyezik meg egy tárolttal, a tárolt helyet az import nem módosítja. Amit nem lehet beolvasni (például hibás név vagy hiányzó szülő), az kimarad és az eredménysor megnevezi, a tekercsei pedig szövegként tartják meg a helyüket.
- **Szárítók a JSON-ban:** ha van szárító, a fájl viszi őket (`dryers`). Importkor a helyek előtt jönnek be, és név alapján egyeznek (a kis- és nagybetű és a szélső szóközök nem számítanak); tárolt szárítót az import nem módosít, és az alapértelmezett csak akkor változik, ha nem volt tárolt szárító. Névtelen szárító csak akkor jön be, ha nincs tárolt szárító, és a hozzá kötött hely kötése exporton át nem marad meg, mert a hely névvel hivatkozik a szárítóra. A szabályt sértő szárító-sor kimarad, és az eredménysor megnevezi.
- **Export:** „Anyagprofilok – CSV”, „Tekercsek / készlet – CSV” és „Teljes export – JSON”. A CSV Excelben közvetlenül megnyitható. A JSON export minden nyomtatás tárolt anyagköltségét tartalmazza: a `print_use` eseményeken egy opcionális `cost_amount` és `cost_currency` pár (ismeretlen költségnél mindkettő null). Az ezt a kulcsot még nem tartalmazó régi fájl is beolvasható; ilyenkor a nyomtatás költsége az importált vásárlás árából töltődik. Egy régebbi programverzió az ismeretlen kulcsokat figyelmen kívül hagyja, ott a tárolt költség elvész. A fájlban egy nyomtatás (`prints`) a `waste_g` és a `fail_reason` kulcsot is viszi, ha ki vannak töltve; a fájlformátum verziója nem változik. Importnál az app által nem ismert ok, vagy a sikertelen-jelöléshez nem illő érték üresen jön be. Egy régebbi verziójú app a két kulcsot eldobja.
- **Visszaolvasás (JSON / CSV):** a fenti exportokat itt olvashatod vissza a **Fájl importálása** gombbal. A pontosan egyező profilokat nem duplikálja, tehát biztonságosan újra lefuttathatod. Azt a profilt, amelyről nem eldönthető, hogy azonos-e egy tárolttal, szintén kihagyja; az eredménysor ezeket külön számolja, és megnevezi az első hármat. A rendelés egészben kerül be, vagy sehogy: ha valamelyik tétele kihagyott profilhoz tartozik, a teljes rendelés a tekercseivel együtt kimarad, és az eredménysor jelzi. A bolt webcíme opcionális: a régebbi formátumú export webcím nélkül is visszaolvasható, a nem http vagy https értéket a rendszer webcím nélkül írja be. A webcím nem része a rendelés azonosításának, ezért ugyanaz a rendelés más webcímmel újra behozva kimarad, és a tárolt webcím megmarad. Ugyanaz a rendelés (azonos eladó, rendelésszám, dátum, pénznem, végösszeg és azonos tételek) nem kerül be újra. Pénznem miatt egy vásárlás sem marad ki, és átváltás nincs: ha az adatbázisban még nincs vásárlás és nincs választott rendszer-pénznem, egy egyetlen felkínált pénznemű mentés (például EUR) a rendszer-pénznemet arra állítja; a többi eltérő pénznemű vásárlás változatlanul kerül be, az eredménysor megszámolja, a Beállítások oldal pedig jelzi; két különböző rendelés, amely csak a fejlécen egyezik, két rendelés marad. A rendelések és a tekercsek a már meglévő profilokhoz kötődnek, de egy meglévő profil olyan tekercse, amely nem tartozik behozott rendeléshez, nem importálódik. Ha a fájlban két profil azonos SKU-val, de eltérő tulajdonsággal szerepel, és egyiket sem tárolja még az adatbázis, üres adatbázisba visszaállítva mindkettő külön profilként jön létre; ha a jelöltek között már tárolt profil is van, a sor kimarad, és az eredménysor megnevezi a kihagyott rendelés tekercseinek számát. A fájlban lévő olyan bolt webcíme, amely nem legfeljebb 2048 karakteres http vagy https link, nem marad meg: a vásárlás a cím nélkül kerül be, és az eredménysor megnevezi a vásárlást. Az eredménysor csak akkor piros, ha egyáltalán semmi nem került be, és van hiba; ha valami bekerült, a hibák semleges sorban jelennek meg.
- **A strukturált mezők a fájlokban:** a 4. szakasz tizenkét mezője mindkét exportban benne van: a CSV-ben a `color_hexes`, `multi_color_direction`, `finish_kind`, `pattern`, `translucent`, `glow`, `transmission_distance_mm`, `country_of_origin`, `eans`, `eans_refill`, `is_refill` és `tags` oszlopként (az `sds_url` oszlop után), a JSON-ban ugyanezen a néven minden profilnál. A fájlformátum verziója nem változott: a régebbi verzióval készült export, amelyben ezek egyike sincs, hibátlanul beolvasható, és a mezők üresek maradnak, a verzió által nem ismert kulcsot pedig kihagyja. Az az érték, amely megsérti a mező szabályait (például ismeretlen országkód), nem kerül be: az a profil vagy sor az eredmény egy sora lesz, a többi profil viszont beolvasódik. A pontatlanul beírt értékeket az import rendbe teszi (a hex és az ország nagybetűs, a címkék kisbetűsek és rendezettek).
- **Változásnapló:** minden esemény, a legújabb elöl, lapozva; az oldalméret a linkben van (10, 25 vagy 50, alapból 25). A **Forrás** oszlop megmondja, honnan jött az esemény: Felület (a weboldalak), MCP vagy REST (egy ügynök). A táblázat feletti szűrő a listát és az oldalszámot egy forrásra szűkíti. Az ügynök tokenjének neve az MCP vagy REST jelvény fölé víve látszik; a Felület eseményének nincs ilyen neve, mert a weboldalaknak nincs bejelentkezésük.

## 10. Demo adatok betöltése és törlése

Ha az app még üres, és szeretnéd kipróbálni, kattints a **Demo adatok betöltése** gombra. Kitalált mintatételek jönnek létre, mindegyik **DEMO** jelölést kap. Ha végeztél, az **Adatkezelés** oldalon a **Demo adatok törlése** gombbal egy kattintással eltávolítod őket. A saját adataidhoz ez nem nyúl hozzá.

A katalógus szűrői között a **DEMO rekordok elrejtése** is megtalálható.

## 11. A filament-oldal

A filament-oldal akkor nyílik meg, ha a **Katalógus** oldalon rákattintasz egy filamentre. Széles képernyőn két oszlopa van; keskeny képernyőn a szakaszok egymás alatt jönnek.

Az oldal tetején négy gomb van. A **Tuttirial: …** gomb megnyitja a **Tuttirial** oldalt a filament anyagára keresve. Az **Összehasonlítás** gomb megnyitja az **Összehasonlítás** oldalt, csak ezzel a filamenttel kiválasztva. A **Másolás** új filamentet indít ennek az adataiból, a **Szerkesztés** pedig megnyitja a szerkesztőt (lásd a 3. és a 4. szakaszt). Alattuk csempék mutatják a **Fúvóka**, az **Asztal**, a **Kamra**, a **Szárítás**, a **Hűtés** és a **Max. térfogatáram** értékét.

Az oldal szakaszai sorrendben:

| Szakasz | Mire való |
| --- | --- |
| Készlet | A filament tekercsei, a **Használtam** gomb és az **Esemény rögzítése** rész az eseménynaplóval és annak **Szerkesztés** és **Törlés** gombjaival (3. és 5. szakasz). Az eseménynapló helyett egy közös lista van: a tekercs helyváltozásai (honnan → hová, az ok és a forrás) és az események együtt, legújabb nap elöl, egy napon belül előbb a mozgatások. A **Mutat** sorban a **Mind**, a **Mozgatás** vagy az **Esemény** gombbal választhatod ki, melyik sorokat látod. A mozgatási sor csak olvasható; a helyet a tekercs szerkesztésénél változtatod |
| Teljes adatlap | A filament összes mezője, minden érték eredetével; a **szerkesztés →** link megnyitja a szerkesztőt (4. szakasz) |
| Műszaki adatok | A mért vagy közölt tulajdonságok táblázata: **Tulajdonság**, **Érték**, **Vizsgálati módszer** és **Eredet**; adat nélkül a szakasz ezt jelzi, és a szerkesztőre mutat |
| Nyomtatási profilok | A filamenthez mentett szeletelő-beállításaid (12. szakasz) |
| Vásárlási események | A filamentet tartalmazó vásárlások: **Rendelés**, **Eladó**, **Db**, **Egységár** és **Forrás**; az **új vásárlás →** link megnyitja az új vásárlás űrlapját |
| Saját megjegyzések és tapasztalatok | A dátummal ellátott megjegyzéseid (13. szakasz) |
| Fotók és dokumentumok | Feltöltött képek és PDF-ek, valamint a termékoldal, a TDS és az SDS linkje (13. szakasz) |
| Források | Honnan származnak a filament adatai (13. szakasz) |
| Változásnapló | A profil története (14. szakasz) |
| Veszélyzóna | A filament törlése (14. szakasz) |

Az első öt szakasz a bal oldali oszlopban van, a többi öt a jobb oldaliban.

A **Teljes adatlapon** a strukturált mezők (4. szakasz) olvasható alakban látszanak: a színminták színes négyzetek soraként, a származási ország neve és kódja az app nyelvén (például „Magyarország (HU)”), a felület-, mintázat- és irányjelölések pedig a lefordított címkéjükkel.

**Nedvességérzékenység.** A fejlécben, az anyagnév mellett egy sor mutatja az anyag nedvességérzékenységi szintjét és azt, hány nap után javasol szárítást az app, például: „Nedvességérzékenység: Közepes (szárítás javasolt 7 nap után)”. Ugyanez a sor a katalógus kártyáján is látszik. A napok a Felszerelés oldalon beállított küszöböket mutatják. Ha az anyagnak nincs szintje (például a PP és a PPS), nincs ilyen sor.

Az anyagok szintjét az app saját tudástárából, a Tuttirial nedvességi besorolásából számoljuk: 2 alacsony, 3 közepes, 4 magas, 5 nagyon magas. Kivételek: a PET közepes szintű, bár a Tuttirial egyetlen PET-bejegyzése kompozit; a PA/Nylon nagyon magas szintű (a PA6 szerint); a PP és a PPS nem kap szintet. Kompozit anyagnál (szénszálas, üvegszálas és hasonló) a nyers név mátrixa dönt: a „PA CF” nagyon magas, a „PLA Wood” alacsony szintű.

## 12. Nyomtatási profilok

A **Nyomtatási profilok** szakaszban elmentheted a szeletelő azon beállításait, amelyek ehhez a filamenthez beváltak. Minden mentett profil egy kártya: a neve, alatta egy sorban a szeletelő, a nyomtató, a fúvóka és a profil verziója, a beállítások eredete, maguk a beállítások kulcs és érték párokként, és a megjegyzés.

Újat az **Új nyomtatási profil** gombbal veszel fel; amíg a filamenthez nincs nyomtatási profil, az űrlap eleve nyitva van. Töltsd ki, amit tudsz:

- **Profil neve** (kötelező), például „0,20 mm minőségi”.
- **Szeletelő** (az „Orca Slicer” szöveggel indul), **Nyomtató**, **Fúvóka Ø (mm)** (0,4-gyel indul), **Fúvóka anyaga** és **Profil verziója**.
- **Eredet**: úgy működik, ahogy a 4. szakasz leírja.
- **Értékek**: soronként egy beállítás, „kulcs: érték” alakban. Az űrlap hat kitöltendő névvel indul: `nozzle_temp_c`, `bed_temp_c`, `chamber_temp_c`, `fan_pct`, `flow_ratio` és `pressure_advance`. Megváltoztathatod őket, és felvehetsz saját sorokat.
- **Megjegyzés**.

Kattints a **Profil mentése** gombra. Mentett profilt a kártyáján a **Szerkesztés** gombbal módosíthatsz: ugyanez az űrlap nyílik meg a mentett értékekkel. Benne a **Törlés** gomb azonnal, megerősítő kérdés nélkül törli a nyomtatási profilt.

## 13. Jegyzetek, dokumentumok és források

**Saját megjegyzések és tapasztalatok**. Írd be a szöveget, nézd meg a dátumot (alapból a mai), és kattints a **Hozzáadás** gombra. A legújabb megjegyzés van legfelül. A megjegyzés melletti **✕** törli.

**Fotók és dokumentumok**. Válassz egy fájlt, válaszd ki a típusát (**Fotó**, **TDS**, **SDS** vagy **Egyéb**), és kattints a **Feltöltés** gombra. A fájl JPEG, PNG, WebP vagy PDF lehet, legfeljebb 10 MB (a limit a Haladó beállításokban változtatható), és az app a fájl tartalma alapján ellenőrzi a típust. A képek kis képként jelennek meg, a PDF-ek „PDF” csempeként; a kattintás új lapon nyitja meg a fájlt, a rajta lévő **✕** pedig törli. A fájlok alatt a **Termékoldal**, a **TDS** és az **SDS** sor mutatja a filament linkjeit, ha megadtad őket az adatlapján.

**Források**. A szakasz felsorolja, honnan származnak a filament adatai: a címet, a linket, a típust, a lekérés dátumát, a rövid idézetet és az érintett mezőket. Újat a **Forrás hozzáadása** gombbal veszel fel. A cím kötelező. A többi mező: az URL, a típus (**Gyártó**, **Bolt**, **Másodlagos** vagy **Saját**), a lekérés dátuma (alapból a mai), az érintett mezők vesszővel elválasztva, és legfeljebb 600 karakteres rövid kivonat. Kattints a **Mentés** gombra. A forráson lévő **✕** törli.

## 14. A változásnapló és a filament törlése

A **Változásnapló** a jobb oldali oszlopban van, a **Források** után. Megmutatja, mikor jött létre és mikor módosult utoljára a profil, és a profil utolsó 30 eseményét, például amikor a profil létrejött vagy módosult, egy nyomtatási profilt elmentettek, egy jegyzetet vagy forrást hozzáadtak vagy töröltek, vagy egy dokumentumot feltöltöttek vagy töröltek. Az ügynök által MCP-n vagy REST-en végzett változást figyelmeztető jelvény jelöli. A tekercsek és a vásárlások eseményei nincsenek benne. Az **Adatkezelés** oldalon is van **Változásnapló** (9. szakasz).

A jobb oldali oszlop alján a **Veszélyzóna** az **Anyagprofil törlése** gombot tartalmazza. A profil csak akkor törölhető, ha nem tartozik hozzá tekercs vagy vásárlási tétel. Ellenkező esetben hibaüzenet jelenik meg, és a profil megmarad. A gomb nem kér megerősítést.

## 15. Tárolóhelyek

A **Helyek** oldal a tárolóhelyek fája: szoba, zóna, állvány, polc, doboz, szárazdoboz, vákuumzsák, szárító, nyomtató, AMS, slot vagy egyéb. A típus csak leíró; egyedül a slotnak van szabálya: abba másik hely nem tehető. Tekercs a fa bármelyik szintjén állhat.

A fában minden hely mellett a tekercsek száma áll: ha a helyen közvetlenül ugyanannyi van, mint a teljes részfában, egy szám; ha nem, akkor `közvetlen · összes`; üres ágnál „üres”. Az elfogyott és a kidobott tekercs is számít.

A kijelölt helynél látszik az útvonala, a hely-kódja (ezt az export használja, átnevezéskor nem változik), az alhelyei, és a teljes részfa tekercsei tízes lapokban, a maradékkal és azzal, hogy a helyen belül hol vannak.

- **Új gyökérhely** vagy **Új hely ide**: név (1-60 karakter, `/` nélkül) és típus. Egy szinten két azonos nevű hely nem lehet, a teljes útvonal legfeljebb 200 karakter.
- **Átnevezés**: a név és a típus is módosítható; a részfa tekercseinek helyszövege követi.
- **Áthelyezés**: az egész ág költözik; a nem választható célok szürkék, az okkal együtt. A tekercsek előzménysort kapnak.
- **Húzással áthelyezés** (csak egér vagy érintőpad): egy helyet egy másik fölé húzhatsz, vagy a húzás közben megjelenő **Legfelső szint** sávra. Az ejtés megnyitja az Áthelyezés ablakot a céllal előre kiválasztva; a mozgatás csak ott, a jóváhagyás után történik meg. A szürke célra nem lehet ejteni, és az ok látszik. Érintőképernyőn az **Áthelyezés** gomb ugyanezt adja.
- **Törlés**: csak olyan hely törölhető, amelyben nincs se alhely, se tekercs.

Ha már van szárító (2. fejezet), az **Új hely** és az **Átnevezés** ablakban megjelenik a **Szárító** mező. Az a hely, amelynek van szárítója (saját vagy felülről örökölt), mutatja a szárító nevét és egy **Szárítás** linket a **Felszerelés** oldal szárítási szakaszára; a **Slotok** fülön az ilyen egység fejlécén ugyanez látszik.

### Helyválasztó a tekercs és a vásárlás űrlapján

Amint van legalább egy hely, a tekercs és a vásárlás űrlapján a tárhely mező helyválasztóvá válik (hely nélkül marad a szövegmező).

- A lista minden helyet a teljes útvonalával mutat, a helyen közvetlenül lévő tekercsek számával; üres ágnál „üres”.
- A kereső az útvonalban keres, ékezet és kis-nagybetű nélkül is (a „zsak” megtalálja a „Zsák”-ot). Billentyűzettel: a lefelé nyíl nyitja, a nyilak lépnek, az Enter választ, az Esc bezár.
- **Nincs hely**: a tekercs egyik helyen sincs.
- **+ Új hely…**: név, típus és szülő megadásával helyben létrehoz egy helyet, és ki is választja. Az űrlapot nem küldi el, a beírt adatok megmaradnak.
- Ha egy tekercs helyszövege egyetlen helyet sem nevez meg, a szöveg „nincs a fában” jelöléssel látszik, és mentéskor megmarad, amíg mást nem választasz.
- A foglalt slot nem választható: a lista a benne lévő tekercs kódját mutatja („foglalt: FC-0031”). A tekercs saját slotja választható marad.
- Új vásárlásnál a mező az utoljára használt hellyel indul (slot nem lehet alapérték). Vásárlás módosításakor a hely csak az újonnan keletkező tekercsekre vonatkozik, és üresen indul.

Az űrlapokon kívül (ügynök, import) a tekercs akkor kapcsolódik egy helyhez, ha a helyszöveg a hely teljes útvonala vagy egyedi neve.

### Slotok fül

A Helyek oldal második füle (**Slotok**) azt mutatja, mi van most betöltve. Egy slotban (AMS slot, külső tartó) egyszerre egy bontatlan vagy nyitott tekercs lehet. A slotok egységenként (pl. AMS) és nyomtatónként („Külső tartók”) csoportosítva látszanak; a **+ Külső tartó** kártya sorszámozott slotot vesz fel közvetlenül a nyomtató alá. Más slotot a Fa fülön vehetsz fel.

Egy betöltött slot kártyáján látszik a tekercs, a maradék (20% alatt figyelmeztető színnel), az utolsó szárítás és az, hogy kivételkor hova kerül vissza.

- **Betöltés**: kereshető lista a slotban nem lévő bontatlan és nyitott tekercsekkel, a nyitottak elöl. Bontatlannál a „Megbontva ma” alapból be van jelölve. Ha a tekercsnek nincs helye, és olyan korábbi helye sem, ahova visszakerülhetne, megkérdezi, hova kerüljön vissza.
- **Csere** és **Kivesz**: a „Vissza ide” alapból az a hely, ahonnan a tekercs a slotba került; „Nincs hely megadva” is választható. A lemért maradék nem kötelező; ha megadod, mérésként rögzül.
- **Elfogyott**: egy kattintás. A tekercs a slotban marad, a slot újra tölthető, a következő betöltés kiveszi.
- **Visszavonás**: a legutóbbi művelet vonható vissza, amíg az oldalon vagy, és közben sem a tekercs, sem a slot nem változott. A rögzített esemény törlődik, a tekercs visszakerül; a mozgatási előzményben mindkét irány megmarad, és a visszavonás sorainak oka **visszavonás**.

Ha egy visszavont „üres” jelölés miatt két tekercs van egy slotban, a kártya jelzi, és mindkettő kivehető.

### A szöveges helyek átvétele

A fa előtt beírt helyek szövegek maradnak, amíg át nem veszed őket. Amíg van ilyen tekercs, a Fa fülön egy sáv írja ki a számukat; a **Helyek átvétele** link mellette mindig elérhető. Magától semmi nem történik:

1. **Szöveges helyek.** Minden különböző szöveg egy sor (a csak kis- és nagybetűben vagy szóközben eltérő írásmód egy sor), a tekercsek számával. Soronként választhatsz: **Új gyökérhely** (a teljes szöveg a név; `/` jelet tartalmazó szövegnél nem választható), **Útvonal bontása „/” mentén** (a hiányzó szintek létrejönnek, az új első szint szoba, a mélyebbek „egyéb”; a típus később átírható), **Meglévő hely** (például a Fa fülön felvett slotok egyike) vagy **Marad szöveg**. Az oldal javaslatot is ad. Az azonos nevű meglévő helyet használja, nem készít róla másolatot.
2. **Tárolási módból zsák** (nem kötelező). A kijelölt tárolási módú, bontatlan és nyitott tekercsek mindegyike saját vákuumzsákot kap („Zsák 0001” és tovább) a mostani helye alatt. Nem kap zsákot, ami már zsákban vagy slotban van, vagy aminek a helye szöveg marad; az előnézet kiírja az okát. A tárolási mód szövege megmarad. A slotba kerülő bontatlan tekercs bontatlan marad, mert az átvétel csak azt rögzíti, hol van már; az előnézet egy sorban megnevezi ezeket a tekercseket.
3. **Előnézet készítése**, majd **Alkalmazás egy lépésben**. Az előnézet mutatja az új helyeket, a hozzárendeléseket, a zsákokat és azt, ami marad; nélküle semmi nem íródik. Ha hiba van (két tekercs egy slotba, 60 karakternél hosszabb név, 200-nál hosszabb útvonal), az egész nem fut le. Vagy minden beíródik, vagy semmi, tekercsenként egy előzménysorral, és bármikor újra futtatható.

A demo tekercsek kimaradnak.

### Zsákok és tömeges mozgatás

A vákuumzsák a fában egy tárolóhely, típusa „zsák”. Egy zsákba bontatlan vagy nyitott tekercs kerülhet; a zsák a saját helyén áll, a tekercsei a zsákban. Üres vagy elfogyott tekercs nem kerül zsákba.

A tekercslistákon (a Katalógusban, a filament oldal tekercseinél és a Helyek oldalon) minden sor elé jelölőnégyzet kerül. Egyesével vagy az oldal összes sorát egyszerre lehet jelölni; a jelölt darabszám a kijelölő sávban látszik, és a sáv indítja a műveleteket:

- **Áthelyezés**: a jelölt tekercsek egy megadott helyre kerülnek. Slotba így nem kerül tekercs: a slotot a Slotok fülön töltöd.
- **Zsákba**: a jelölt tekercsek egy új zsákba vagy egy meglévő zsákba kerülnek. Új zsáknál a név alapból a helyhez tartozó alapnév (pl. „Zsák 0002”), ezt átírhatod; üresen hagyva a következő szabad nevet kapja. Ha nem választasz helyet, a zsák oda kerül, ahol a tekercs van; ha a tekercs már zsákban van, a zsák szülőhelyére.
- **Zsák felbontása**: a jelölt zsákok törlődnek, a címke-kódjuk megszűnik, a tekercseik a zsák helyére kerülnek. A jelöletlen tekercsek is oda kerülnek.

A tekercs kártyáján látszik, melyik zsákban van és mióta, a zsáktársainak kódjai, és van **Kivétel a zsákból** művelet.

A Slotok fülön a „Zsákba teszem” jelölő három választót ad: **ugyanabba a zsákba**, ahonnan a tekercs a slotba került (ez alapból be van jelölve, ha a tekercs zsákból jött; ilyenkor a „Vissza ide” a zsák szülőhelye, és zárolt, mert a hely a zsáké); **üres zsákba**, ha a fában van üres zsák; vagy **új zsákba** a megadott helyen, alapnévvel. Zsákból nem jött tekercs kivételekor a jelölő alapból ki van kapcsolva. Zsákba csak üres zsák kerülhet: ha benne már tekercs vagy hely van, a zsák nem választható. Zsák nem kerülhet zsákba.

### Címkék

A helynek és a tekercsnek is van QR-kódos címkéje. A **Címke** gomb a Helyek oldal kijelölt helyénél, a filament oldalán a tekercsnél, és a címkéről megnyíló két oldalon van. Ha egy helyben további helyek vannak, ott a **Címkék az alhelyekkel is** gomb is látszik: ez mindet egy oldalon nyitja meg. Ha a katalógus tekercs-táblájában vagy egy hely tekercs-listájában tekercseket jelölsz ki, a kijelölősáv **Címkék** gombja a kijelölt tekercsek címkéit nyitja meg.

- **Mi van rajta.** Mindig a QR-kód és egy nagy sor: helynél a név, tekercsnél a kód (`FC-0001`). A kis sorok a **Mezők** alatt egyenként kikapcsolhatók. Helynél: a fölötte lévő helyek (a hosszú útvonal az elejéből vágódik), a típus és a hely-kód. Vákuumzsáknál csak a hely-kód, mert a tartalma és a helye változik. Tekercsnél: a gyártó, az anyag és a szín, az átmérő és a nettó súly; a fúvóka, az asztal és a szárítás hőfoka akkor kerül rá, ha bejelölöd. A ki nem férő szöveg levágódik.
- **A címkeoldal** úgy mutatja a címkéket, ahogy nyomtatódnak, a QR-kódban lévő címet és a **Nyomtatás** gombot, amelyen látszik, hány címke megy a nyomtatóra. A helyek, a tekercsek és a zsákok külön fülön vannak, és egy nyomtatás a nyitott fület viszi: zsák csak a **Zsákok** fülről nyomtatódik. Minden címke 1-9 példányban kérhető. Egyszerre legfeljebb 200 hely és tekercs jelölhető ki.
- **Mód és méret.** A **Tekercses** mód oldalanként egy címkét nyomtat 62 × 29, 50 × 30 vagy 40 × 30 mm-es lapra. Az **A4-es ív** 21 (63,5 × 38,1 mm), 14 (99,1 × 38,1 mm) vagy 65 (38,1 × 21,2 mm) címkés ívet tölt ki; az előnézeten egy helyre kattintva onnan kezdődik, így a félig használt ív is befejezhető. Az **Egyedi** saját méretet fogad: tekercsen oldalanként 20-150 mm; íven oszlop (1-20), sor (1-40), legalább 10 mm-es címke, margók (üresen a rács középre kerül) és hézagok (legfeljebb 50 mm). A módot, a méretet és a mezőket ez a böngésző megjegyzi.
- **Kis címkék.** 40 mm-nél keskenyebb vagy 22 mm-nél alacsonyabb címkére csak a QR-kód és a kód kerül. Figyelmeztetést látsz, ha a QR-kód olyan kicsi, hogy a telefon nehezen olvassa.
- **Nyomtatás.** A méretarány legyen 100%, és a nyomtató meghajtójában is ugyanez a papírméret; csak a címkék nyomtatódnak. A **Teszt-lap** a címkék körvonalát és egy ismert hosszúságú vonalat nyomtat (50 mm, 54 mm-nél keskenyebb címkén rövidebb): illeszd a matricára vagy az ívre, és mérd meg a vonalat, mielőtt matricát fogyasztasz.
- **A cím.** A QR-kód a `<alapcím>/l/<hely-kód>` vagy a `<alapcím>/s/<tekercs-kód>` oldalt nyitja meg. Az alapcímet a címkeoldalon, **A QR-ba kerülő alapcím** mezőben, vagy a Beállítások oldal **Címkék alapcíme** kártyáján add meg; mindkettő ugyanazt a beállítást menti (`http` vagy `https`, gépnév és port, útvonal nélkül). Amíg üres, a címkére az a cím kerül, amin az oldalt nézed. Figyelmeztetést látsz, ha a telefon nem tudná használni a címet. Ugyanez a cím NFC tagre is írható.
- **Mit nyit meg a beolvasás.** Helynél a benne lévő helyeket és minden tekercset benne vagy alatta. Tekercsnél a maradékot, a helyét, az utolsó szárítást, a **Szárítás rögzítése** gombot, és a tekercskártya mozgatásait: a **Zsákba teszem** gombot (ha bontatlan vagy nyitott, és még nincs zsákban), a **Visszarakom ide** gombot (a hely, ahonnan került, ha máshol van) és az **Áthelyezés máshová** gombot.

Hogy a telefonod elérje ezeket az oldalakat, lásd: [Címkék beolvasása telefonnal](3-operations.md#címkék-beolvasása-telefonnal).
