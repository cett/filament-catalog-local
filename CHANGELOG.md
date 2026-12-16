# Changelog

<!--
How to add a line (the full rules are in CONTRIBUTING.md):
- One bullet per change the user can see, in English, under [Unreleased], in the right heading (Added, Changed, Fixed,
  Removed, Security). End it with the number of an issue or pull request of this repository, for example (#42). A line taken
  over from another repository, a fork for example, ends with the full URL instead, because a bare number would mean a
  different issue or pull request here.
- On the next line, indented by two spaces, the Hungarian twin that starts with `HU:`.
- A pure refactor or test change gets no line: write `Changelog: none - <reason>` in the pull request text instead.
-->

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions: [Semantic Versioning](https://semver.org/) in the 0.x form.
HU: Formátum: Keep a Changelog. Verziózás: Semantic Versioning, a 0.x alakban.

## [Unreleased]

### Added

- The long lists are paged: the catalog (cards, table and spools views), the purchases list and the change log show 10, 25 or 50 rows per page, 25 by default, with the range shown and Previous and Next links. The page size is in the link and stays when you filter or switch the view. The purchases list no longer stops at the newest 300 purchases and the change log no longer at the newest 60 events: every row can be reached. The catalog sorts have a total order now (ties fall back to the profile id), so a row never lands on two pages. (#35)
  HU: A hosszú listák lapozhatók: a katalógus (kártya-, táblázat- és tekercsnézet), a vásárlások listája és a változásnapló oldalanként 10, 25 vagy 50 sort mutat, alapból 25-öt, a mutatott tartománnyal és Előző és Következő linkekkel. Az oldalméret a linkben van, és szűréskor vagy nézetváltáskor megmarad. A vásárlások listája nem áll meg a legújabb 300 vásárlásnál, a változásnapló pedig a legújabb 60 eseménynél: minden sor elérhető. A katalógus rendezései teljes sorrendet adnak (az egyenlőket a profil azonosítója dönti el), így egy sor nem kerül két oldalra.

### Changed

- The print list shows 25 prints per page instead of 50. The page size can be set to 10, 25 or 50 in the link, like on the other lists. (#35)
  HU: A nyomtatási lista oldalanként 25 nyomtatást mutat 50 helyett. Az oldalméret a linkben állítható 10, 25 vagy 50-re, mint a többi listán.

## [0.5.0] - 2026-12-16

### Added

- The Costs page has a Spend section (what the orders cost by the month of purchase, with shipping and discount beside it, the orders without a date on their own row, the orders of unknown value named and kept out of the total, the purchase price per kg by material, and the purchase against the usage price per material), and the start page has a Spend card: this month so far against the whole previous month, with the percentage only when both months are complete. (#30)
  HU: A Költségek oldalon új a Kiadás szakasz (a rendelések pénze a vásárlás hónapja szerint, a szállítás és a kedvezmény a kiadás mellett, a dátum nélküli rendelések külön sorban, az ismeretlen értékű rendelések megnevezve és kiesve az összegből, anyagonként a beszerzési ár kilogrammonként, és a beszerzési vs használati ár), a kezdőlapon pedig új a Kiadás kártya: a hónap eddigi összege az egész előző hónaphoz képest, a százalék csak ha mindkét hónap teljes.
- The Costs page has a Suppliers section: where you bought from, compared side by side, for the page's period. A sellers table (ranked by spend, a "Few orders" group below the threshold, the unknown-seller row separate), each with its spend, share, price per kg, shipping and discount ratios, discounted share and delivery time, each figure with its coverage; and a price-per-kg grid by material, where the cheapest ranked seller is marked by text, never by colour alone. There is no combined score. (#31)
  HU: A Költségek oldalon új a Beszállítók szakasz: honnan vásároltál, egymás mellett, a lap időszakára. Egy eladói táblázat (kiadás szerint rangsorolva, a küszöb alatt egy "Kevés rendelés" csoporttal, az eladó nélküli sorral külön), mindegyikhez a kiadás, részesedés, ár kilogrammonként, szállítási és kedvezmény-arány, kedvezményes részesedés és szállítási idő, mindegyik a lefedettségével; és egy ár-rács anyagonként, ahol a legolcsóbb rangsorolt eladót szöveg jelöli, soha nem csak szín. Nincs összesített pontszám.
- The Costs page has a Stock and supply section (the value of the spools on the shelf, the months they last at the present pace, the use not tied to a print, and the purchase price per gram of each filament) and a Forecast section (an estimate of the next three months in grams and replacement cost), and the dashboard has a Stock value and a Supply card. They do not depend on the period. An unknown value is a dash, never a zero. (#29)
  HU: A Költségek oldalon új a Készlet és ellátottság szakasz (a polcon lévő tekercsek értéke, hány hónapig elég a mostani ütemmel, a nyomtatáshoz nem rendelt fogyás és a filamentek beszerzési ára grammonként) és az Előrejelzés szakasz (a következő három hónap becslése grammban és pótlási költségben), a kezdőlapon pedig egy Készlet értéke és egy Ellátottság kártya. Nem függnek az időszaktól. Az ismeretlen érték gondolatjel, soha nem nulla.
- The dashboard shows three material cost cards (monthly material cost, average price per gram, average per print), each one a link into the Costs page; until a print has a stored cost, a short guide takes their place; the start page no longer scrolls sideways on narrow screens. (#28)
  HU: A kezdőlapon három anyagköltség-kártya látszik (havi anyagköltség, átlagos ár grammonként, átlag nyomtatásonként), mindegyik a Költségek oldalra visz; amíg nincs tárolt költségű nyomtatás, útmutató áll a helyükön; a kezdőlap keskeny képernyőn nem görgethető vízszintesen.
- A Costs page shows the material cost of your prints by month, material, colour and filament, and print, with filters for the period, material, maker, filament, colour, printer and outcome. A print with no stored cost is counted apart, and the print list has an Unknown cost only filter. (#26)
  HU: A Költségek oldal a nyomtatásaid anyagköltségét mutatja havi, anyag, szín és filament, illetve nyomtatás szerint, szűrőkkel az időszakra, anyagra, gyártóra, filamentre, színre, nyomtatóra és eredményre. A tárolt költség nélküli nyomtatás külön számolódik, a nyomtatási lista pedig a Csak az ismeretlen költség szűrőt kapta.
- A print's stored cost can be recalculated at today's prices. The print page has a Recalculate from today's prices button, which opens a review of each print_use line with its cost before and after. Nothing changes until the review is approved, and a recalculation that would turn a known cost into an unknown one is refused. (#22)
  HU: A nyomtatás tárolt költsége újraszámolható a mai árakból. A nyomtatás oldalán az Újraszámolás a mai árakból gomb áttekintést nyit minden print_use sorról, a költség korábbi és mostani értékével. Az áttekintés jóváhagyásáig semmi nem változik, és az olyan újraszámolás, amely egy ismert költséget ismeretlenné tenne, nem engedélyezett.
- The JSON export carries the stored cost of each print. Each print_use event has two optional keys, cost_amount and cost_currency, both present or both absent. The format version stays at 1: files without the keys still import, and a restore keeps the cost that the file holds. (#22)
  HU: A JSON export tartalmazza minden nyomtatás tárolt költségét. Minden print_use eseményen két opcionális kulcs van, a cost_amount és a cost_currency, vagy mindkettő, vagy egyik sem. Az exportformátum verziója 1 marad: a kulcsok nélküli fájl is beolvasható, a visszaállítás pedig megtartja a fájlban lévő költséget.

### Changed

- A print's material cost is stored when the print is recorded, at the purchase price in force then. Before, it was calculated from the current prices, so a later purchase edit changed the cost of earlier prints. The update adds two columns to the spool events (migration 0007) and fills in the cost of the prints recorded before, once, at the prices in force at the update. A print with a spool that has no purchase, no price or no initial weight stays unknown. (#22)
  HU: A nyomtatás anyagköltsége a rögzítéskor, az akkor érvényes vételáron tárolódik. Eddig a mindenkori árakból számolódott, így egy vásárlás későbbi szerkesztése a korábbi nyomtatások költségét is megváltoztatta. A frissítés két oszlopot ad a tekercs-eseményekhez (0007 migráció), és a korábban rögzített nyomtatásoknak egyszer, a frissítéskor érvényes árakból tölti ki a költségét. Ha egy tekercshez nincs vásárlás, ár vagy kezdősúly, a költség ismeretlen marad. Készíts biztonsági mentést a frissítés előtt.

## [0.4.1] - 2026-12-16

### Fixed

- Restoring a backup into an empty database no longer drops a purchase and its spools when the file holds two different profiles that share an SKU. Both profiles are created. If a stored profile is among the candidates, the row is still skipped, and the result line names the number of spools that were not restored. (#21)
  HU: Biztonsági mentés visszaállítása üres adatbázisba nem veszíti el a vásárlást és a tekercseit, ha a fájl két, azonos SKU-jú, de eltérő profilt tartalmaz. Mindkét profil létrejön. Ha a jelöltek között tárolt profil is van, a sor továbbra is kimarad, és az eredménysor megnevezi a vissza nem állított tekercsek számát. (#21)

## [0.4.0] - 2026-12-14

### Added

- The Settings page has a collapsed Advanced settings section with four whole numbers, each with a Default button: the lifetime of the catalogue cache (hours, 1 to 168, default 24), the headroom of the printer fit (degrees, 0 to 50, default 10), the difficulty threshold of the fit (0 to 5, default 2; 0 turns the cap off) and the upload size limit (MB, 1 to 11, default 10). Saving checks all four and stores none of them if one is out of range. The defaults are the values the app had before. (#20)
  HU: A Beállítások oldalon összecsukott Haladó beállítások rész van négy számmal, mindegyikhez Alapérték gombbal: a katalógus gyorsítótárának élettartama (óra, 1 és 168 között, alapérték 24), az illeszkedési tartalék (fok, 0 és 50 között, alapérték 10), a nehézségi küszöb (0 és 5 között, alapérték 2; a 0 kikapcsolja a korlátot) és a feltöltés-méretkorlát (MB, 1 és 11 között, alapérték 10). A mentés mind a négyet ellenőrzi, és ha egy érték kívül esik a határon, egyik sem mentődik. Az alapértékek a korábbi viselkedést adják.
- The Settings page (menu item Settings) holds the interface language, the system currency and the low-stock threshold. The system currency (HUF, USD or EUR) is stored without conversion and can be changed while there are no purchases. The low-stock threshold is a whole number of grams, from 1 to 100000, and defaults to 200 g. (#20)
  HU: A Beállítások oldal (menüpont) tartalmazza a felület nyelvét, a rendszer-pénznemet és az alacsony készlet küszöbét. A rendszer-pénznem (HUF, USD vagy EUR) átváltás nélkül tárolódik, és amíg nincs vásárlás, módosítható. Az alacsony készlet küszöbe egész gramm, 1 és 100000 között, alapértéke 200 g.

- The Prints page (menu item Prints, shortcut `g` then `n`) lists every logged print with its spools and grams. It can be filtered and sorted, one print can be merged into another or edited (name, note and failed flag), and one print can be logged on several spools at once, all or nothing. The update migrates the database (migrations 0005 and 0006: a new prints table and a printer column): make a backup first. (#20)
  HU: A Nyomtatások oldal (menüpont: Nyomtatások, gyorsbillentyű: g, majd n) listázza a rögzített nyomtatásokat a tekercseikkel és grammjaikkal. Szűrhető és rendezhető, egy nyomtatás összevonható egy másikkal vagy szerkeszthető (név, megjegyzés, sikertelen-jelző), és egy nyomtatás több tekercsről is felvihető egyszerre, mind-vagy-semmi. A frissítés migrálja az adatbázist (0005 és 0006 migráció: új nyomtatás-tábla és nyomtató-oszlop): előbb készíts biztonsági mentést. (#20)
- A print can name the printer it was made on: the list has a Printer column, and the new-print and print pages offer a choice when there are two or more printers. (#20)
  HU: Egy nyomtatáshoz meg lehet adni, melyik nyomtatón készült: a listának Nyomtató oszlopa van, és két vagy több nyomtató esetén az új nyomtatás és a nyomtatás oldala választót kínál.
- A print shows its material cost on the Prints list and on its page: the grams it used, at what its spools cost. It is calculated, never stored, and it is unknown (with no partial sum) when any part of it is unknown: a spool not bought in the system, no initial weight, no unit price, or spools in different currencies. (#20)
  HU: A nyomtatás anyagköltsége megjelenik a Nyomtatások listán és a nyomtatás oldalán: a felhasznált grammok a tekercsek árából. Számított, nem tárolt; ha valamelyik rész ismeretlen (nincs vásárlás, ár vagy kezdősúly, vagy eltérő pénznem), ismeretlenként látszik, részösszeg nélkül. (#20)

### Changed

- A purchase is recorded in the system currency only. Creating a purchase in another currency is refused, and editing a purchase in another currency asks for a confirmation before saving, which sets the system currency without converting the amounts. The demo purchases follow the system currency. The JSON import, which is also the restore of a backup, never drops a purchase for its currency and converts nothing: into a database with no purchases and no chosen system currency, a backup whose purchases are all in one offered currency sets the system currency to it; any other purchase in another currency is written as it is, and the status line counts it. (#20)
  HU: A vásárlás csak a rendszer-pénznemben rögzíthető. Más pénznemű vásárlás létrehozása nem engedélyezett; más pénznemű vásárlás szerkesztése megerősítést kér mentés előtt, a mentés a rendszer-pénznemre állítja, az összegek átváltása nélkül. A demo vásárlások a rendszer-pénznemet követik. A JSON-import, amely egyben a mentés visszaállítása is, pénznem miatt soha nem hagy ki vásárlást, és nem vált át semmit: vásárlás és választott rendszer-pénznem nélküli adatbázisba egy olyan mentés, amelynek minden vásárlása egy felkínált pénznemben van, a rendszer-pénznemet arra állítja; minden más, eltérő pénznemű vásárlás változatlanul kerül be, és az eredménysor megszámolja.
- The language switcher moved from the top bar to the Settings page. (#20)
  HU: A nyelvváltó a felső sávból a Beállítások oldalra került.
- Amounts show in the system currency when every purchase is in it, and in the currency of their own purchase otherwise. Nothing is converted. (#20)
  HU: Az összegek a rendszer-pénznemben látszanak, ha minden vásárlás abban van; egyébként a saját vásárlásuk pénznemében. Semmi nincs átváltva.
- The catalogue search has its address and its on/off switch on the Settings page, instead of the environment variable `FILAMENT_CATALOG_SPOOLMANDB_URL`. The address is checked when it is saved (https, or http on this computer only, no user name or password), and it is kept when the search is switched off. (#20)
  HU: A katalógus-keresés címe és be/ki kapcsolója a Beállítások oldalon van a korábbi `FILAMENT_CATALOG_SPOOLMANDB_URL` környezeti változó helyett. A cím mentéskor ellenőrzött (https, vagy http csak ezen a gépen; felhasználónév és jelszó nélkül), kikapcsolásnál megmarad.

- The print list reads clearly: the Merge and Keep controls have their own column headers, and the grams column is headed Filament used, with the unit after the number. (#20)
  HU: A nyomtatási lista érthetőbb: az összevonás és a megtartás vezérlőinek külön fejléce van, a grammoszlop fejléce Filament fogyás, a szám után a mértékegységgel.
- The print list's spools column shows the codes of the spools, each one linked to its spool in the stock section of its filament. (#20)
  HU: A nyomtatási lista tekercs-oszlopa a tekercsek kódjait mutatja, mindegyik a tekercsére visz a filament Készlet szakaszában.
- The confirmation after a save reads the same on every form: "Saved." in English and "Mentve." in Hungarian. Before, the equipment, print and profile forms each had their own wording. (#20)
  HU: A mentés utáni visszajelzés minden űrlapon ugyanaz: angolul „Saved.”, magyarul „Mentve.”. Korábban a felszerelés, a nyomtatás és a profil űrlapnak saját szövege volt. (#20)
- The print list and the print page show a cost in the system currency when every purchase is in it, as the purchase list does. Nothing is converted. An empty print list has one New print button, in the header, as the other lists do. (#20)
  HU: A nyomtatási lista és a nyomtatás oldala a költséget a rendszer-pénznemben mutatja, ha minden vásárlás abban van, ahogy a vásárlási lista is. Semmi nincs átváltva. Üres nyomtatási listán egy Új nyomtatás gomb van, a fejlécben, ahogy a többi listán is. (#20)
- A print shows a tick when it was successful and a cross when it failed, next to its name in the list and in the page title, so the result does not depend on colour. (#20)
  HU: A nyomtatás sikeres állapotát pipa, a sikertelenségét kereszt jelzi a nevénél a listában és az oldal címében, így az eredmény nem a színen múlik. (#20)
- The print list merges from one column of ticks: a header tick selects every print on the page, and Merge opens a dialog where one of the ticked prints is kept and the others are merged into it. The dialog shows the total grams, the spools, the cost and the printer before the merge. The ticks cover the current page only. (#20)
  HU: A nyomtatási lista egy jelölőoszlopból vonja össze a nyomtatásokat: a fejlécbeli jelölő az oldal összes nyomtatását kijelöli, az Összevonás párbeszédablakot nyit, ahol a kijelölt nyomtatások közül egyet megtartasz, a többi ebbe olvad. A párbeszédablak az összes grammot, a tekercseket, a költséget és a nyomtatót mutatja az összevonás előtt. A kijelölés csak az aktuális oldalra szól. (#20)

### Removed

- The environment variable `FILAMENT_CATALOG_SPOOLMANDB_URL` is retired: the Settings page holds the catalogue address and switch. An update keeps what the variable said until the catalogue card is first saved on the Settings page: an address stays in use (a mirror is kept), and `off`, an empty value or an address the check refuses keeps the search switched off. After that save the variable is ignored, and the log names it once (never its value); you can then remove it. (#20)
  HU: A `FILAMENT_CATALOG_SPOOLMANDB_URL` környezeti változó kivezetve: a katalógus címe és kapcsolója a Beállítások oldalon van. Frissítéskor a változó értéke érvényben marad, amíg a Beállítások oldalon először el nem mented a katalógus-kártyát: a megadott cím (tükör) megmarad, az `off`, az üres érték vagy az ellenőrzésen fennakadó cím pedig kikapcsolva tartja a keresést. A mentés után a változót az app figyelmen kívül hagyja, a napló egyszer megnevezi (az értékét soha); ekkor törölheted. (#20)

### Fixed

- A merge of prints no longer reports success when one of the ticked prints was removed in the meantime. Nothing is merged, and the list shows the prints as they are now. (#20)
  HU: Nyomtatások összevonása nem jelent sikert, ha a kijelölt nyomtatások egyike közben eltűnt. Semmi nem vonódik össze, a lista a jelenlegi nyomtatásokat mutatja. (#20)
- "Today" is the server's local calendar day everywhere: the used form's default date, the event and note forms, the server fallbacks and the export file name. Before, the used form used the local day and the others the UTC day, so between midnight and 01:00 in Central Europe an event could be dated a day before the event stored just before it, and was sent to the approval page. Set `TZ` where the app runs. (#20)
  HU: A „ma” mindenhol a szerver helyi naptári napja: a használat űrlapjának alapértelmezett dátuma, az esemény- és jegyzetűrlapok, a szerveroldali alapértékek és az export fájlnevének dátuma. Korábban a használat-űrlap a helyi, a többi az UTC napot használta, így közép-európai éjfél és 01:00 között egy esemény a közvetlenül előző eseménynél egy nappal korábbi dátumot kaphatott, és a jóváhagyó oldalra került. A `TZ`-t állítsd be ott, ahol az app fut. (#20)
- An upload at the top of the upload limit (11 MB) is accepted. The request body limit of the proxy was 10 MB, so a larger upload was cut off and answered with a server error; the proxy limit is now 12 MB, like the server actions. (#20)
  HU: A feltöltés-méretkorlát felső értékénél (11 MB) a feltöltés sikerül. A proxy kérés-törzs korlátja 10 MB volt, így a nagyobb feltöltést megvágta, és szerverhibát adott; a proxy korlátja most 12 MB, mint a szerver-akcióké. (#20)

### Security

- Known limit: the app has no sign-in, so anyone who can reach the Settings page can change the catalogue address. Run the app behind a network boundary you trust. The address must be https, or plain http only on this computer (the check refuses the metadata and link-local addresses in their IPv4 and IPv6 spellings; a name that resolves to such an address is not checked). (#20)
  HU: Ismert korlát: az app nem hitelesít, ezért bárki, aki eléri a Beállítások oldalt, átállíthatja a katalógus címét. Hálózati határ mögött futtasd, amelyben megbízol. A cím https, vagy sima http csak ezen a gépen (a metaadat- és link-local címeket az ellenőrzés IPv4 és IPv6 alakban is elutasítja; a nevet, amely ilyen címre oldódik fel, nem nézi).
## [0.3.0] - 2026-12-11

### Added

- A stored purchase can be edited: an Edit button on the Purchases page opens the form filled in, and the date, seller, order ID, currency, shipping, discount, total, note and every item (filament, variant, quantity, prices) can be corrected. Saving goes through a summary that writes nothing: the changed fields, the items, the spools that are created, deleted (with their IDs) or moved, the actual price per spool before and after, the total and any warnings, with Approve and save, Back to editing and Cancel. Spools that are in use or carry your own data are never deleted or moved: a filament change and an item removal need every spool of the item to be untouched, a smaller quantity deletes only the most recently created untouched spools, and a closed change says why in the form. If a spool is started elsewhere after the summary, nothing is saved and the summary is rebuilt. (https://github.com/cett/filament-catalog-local/issues/29)
  HU: A mentett vásárlás szerkeszthető: a Vásárlások oldal Szerkesztés gombja a kitöltött űrlapot nyitja meg, és a dátum, az eladó, a rendelésazonosító, a pénznem, a szállítás, a kedvezmény, a végösszeg, a megjegyzés és minden tétel (filament, változat, darabszám, árak) javítható. A mentés egy semmit nem író összegzőn megy át: a megváltozott mezők, a tételek, a létrejövő, törlődő (azonosítóval) vagy átkerülő tekercsek, a tényleges tekercsenkénti ár előtte és utána, az összeg és a figyelmeztetések, Jóváhagyom és mentem, Vissza a szerkesztéshez és Mégse gombokkal. A használatban lévő vagy saját adatot hordozó tekercset a szerkesztés soha nem törli és nem viszi át: a filamentcseréhez és a tétel törléséhez a tétel minden tekercsének érintetlennek kell lennie, a kisebb darabszám csak a legutóbb létrehozott érintetlen tekercseket törli, és a zárt változtatás az űrlapon megmondja, miért zárt. Ha az összegző után máshol megnyitnak egy tekercset, a mentés nem fut le, és az összegző újra felépül. (https://github.com/cett/filament-catalog-local/issues/29)
- A spool shows its last drying (date, temperature and hours when recorded) on the filament page and under its status in the catalog's spool table, and the drying fields of the spool event form start from the profile's drying temperature and time, and they are stored only on a drying event. (#18)
  HU: A tekercs a legutóbbi szárítását (dátum, és ha rögzítve van, hőfok és idő) mutatja a filament-oldalon és a katalógus tekercs-táblázatában a státusz alatt; a tekercs-eseményűrlap szárítási mezői a profil szárítási hőfokával és idejével indulnak, és csak szárítás-eseménynél tárolódnak. (#18)
- The Equipment page has a Drying thresholds card: the number of days after which an open spool is advised to be dried, one field per moisture sensitivity level, with the defaults 30, 7, 3 and 3 days and a reset button. A filament with a level shows its sensitivity and the days in effect in one line on its page and on its catalog card. (#18)
  HU: A Felszerelés oldalon van a Szárítási küszöbök kártya: hány nap után javasolja az app egy nyitott tekercs szárítását, nedvességérzékenységi szintenként egy mezővel, az alapértékek 30, 7, 3 és 3 nap, visszaállító gombbal. Az anyag oldala és katalógus-kártyája, ha van szintje, egy sorban mutatja az érzékenységet és az aktuális napokat. (#18)
- An open spool that is advised for drying shows a "Drying advised (N days)" badge on the filament page and in the catalog's spool table, with the level, the threshold and the date the count starts from in its tooltip. The use form shows a quiet note above its button when drying is advised; the note never blocks recording. The thresholds are the defaults until you change them on the Equipment page (30, 7, 3 and 3 days by material level). (#18)
  HU: Az a nyitott tekercs, amelyhez szárítást javasol az app, „Szárítás javasolt (N nap)” jelvényt kap a filament-oldalon és a katalógus tekercs-táblázatában; a tooltip megmondja a szintet, a határt és a dátumot, ahonnan számolunk. A „Használtam” űrlap a gomb fölött halk megjegyzést mutat, ha szárítást javasol; a megjegyzés nem akadályozza a rögzítést. A határok az alapértékek, amíg át nem állítod a Felszerelés oldalon (anyagszinttől függően 30, 7, 3 és 3 nap). (#18)
- The app has a favicon: the browser tab shows the dashboard logo (the colored ring with the dot), and the same picture is the icon when the page is added to the home screen of a phone or tablet. (https://github.com/cett/filament-catalog-local/issues/31)
  HU: Az appnak van favicon-ja: a böngészőfül a Dashboard logóját (a színes gyűrűt a ponttal) mutatja, és ugyanez a kép az ikon, ha az oldalt a telefon vagy a tablet kezdőképernyőjére teszik. (https://github.com/cett/filament-catalog-local/issues/31)
- A spool event can be edited and deleted: every line of the event log has an Edit and a Delete button, and both lead to a summary (the event, the spool before and after, the later events that change, a warning when the spool was also edited by hand) that saves only after you approve it. The spool and the later events are recalculated from the event list, ordered by date; deleting the last event goes back to the base state (sealed, nothing measured). An event dated before a stored one gets the same summary instead of being recorded silently. (https://github.com/cett/filament-catalog-local/issues/35)
  HU: A tekercs eseménye szerkeszthető és törölhető: az eseménynapló minden sorának van Szerkesztés és Törlés gombja, és mindkettő egy összegzőre visz (az esemény, a tekercs előtte és utána, a későbbi események, amelyek változnak, figyelmeztetés, ha a tekercs adatait kézzel is módosították), amely csak a jóváhagyásod után ment. A tekercset és a későbbi eseményeket a dátum szerint rendezett eseménylista alapján újraszámoljuk; az utolsó esemény törlése az alapállapotba visz vissza (bontatlan, nincs mérve). Egy tárolt eseménynél korábbi dátumú esemény csendes rögzítés helyett ugyanilyen összegzőt kap. (https://github.com/cett/filament-catalog-local/issues/35)
- A filament profile has structured fields for appearance, codes and tags: a colour swatch list, multicolour direction, finish, pattern, translucent and glow-in-the-dark markers, the HueForge transmission distance, the country of origin (chosen from the ISO codes), EAN codes for the spool and the refill, a refill flag and free tags. The form shows a colour preview and warns about a wrong EAN check digit, the filament page and the compare table show the values, the catalog can be filtered by finish, pattern, translucent, glow and tag, and the search finds tags, EAN codes, hex values and country codes. The CSV and JSON exports carry the new fields; an older export imports with them empty. The update migrates the database (twelve new empty columns): make a backup first. (https://github.com/theGoodOldDeveloper/filament-catalog-local/issues/8)
  HU: A filamentprofilnak strukturált mezői vannak a megjelenésre, a kódokra és a címkékre: színmintalista, többszínű irány, felület-, mintázat-, áttetszőség- és sötétben világítás-jelölés, a HueForge áteresztési távolság, a származási ország (az ISO kódok közül választva), EAN kódok a tekercshez és az utántöltőhöz, utántöltő-jelző és szabad címkék. Az űrlap színelőnézetet mutat és figyelmeztet a hibás EAN-ellenőrzőszámra, a filament-oldal és az összehasonlító táblázat mutatja az értékeket, a katalógus szűrhető felületre, mintázatra, áttetszőségre, világításra és címkére, a keresés pedig megtalálja a címkéket, az EAN kódokat, a hex értékeket és az országkódokat. A CSV és a JSON export hordozza az új mezőket; a régebbi export üres mezőkkel olvasható be. A frissítés migrálja az adatbázist (tizenkét új, üres oszlop): előtte készíts mentést. (https://github.com/theGoodOldDeveloper/filament-catalog-local/issues/8)
- The New filament page has a "Fill from the catalogue" section: search the public SpoolmanDB filament list, pick a product, and the form is filled in from it (every value is marked as a secondary web source, and the profile gets a source row). A product that is already in the app cannot be picked again, and the check runs once more when you save. The list is downloaded only when someone searches (never when the page opens), checked entry by entry, kept for 24 hours in a cache folder next to the database file (it is not part of the backup and can be deleted), and an older copy is used when the download fails. It has its own setting, `FILAMENT_CATALOG_SPOOLMANDB_URL` (default: the public list; an empty value or the word `off` switches the search off; only `https`, or `http` on this computer). The app still sends nothing on its own; the README, the FAQ and the docs say so with this one exception. (https://github.com/theGoodOldDeveloper/filament-catalog-local/issues/7)
  HU: Az Új filament oldalnak van „Kitöltés katalógusból” szakasza: a SpoolmanDB nyilvános filamentlistájában kereshetsz, kiválasztasz egy terméket, és az űrlap abból töltődik ki (minden érték másodlagos webes forrás jelölést kap, és a profil forrás-sort is kap). A már meglévő termék nem választható újra, és az ellenőrzés mentéskor még egyszer lefut. A lista csak keresésre töltődik le (az oldal megnyitásakor soha), bejegyzésenként ellenőrzött, 24 óráig az adatbázisfájl melletti gyorsítótár-mappában marad (nem része a mentésnek, törölhető), és letöltési hiba esetén a régebbi másolat szolgál. Külön beállítása van, a `FILAMENT_CATALOG_SPOOLMANDB_URL` (alapérték: a nyilvános lista; üres érték vagy az `off` szó kikapcsolja a keresést; csak `https`, vagy `http` ezen a gépen). Az app magától továbbra sem küld el semmit; a README, a GYIK és a docs ezzel az egy kivétellel mondja ki. (https://github.com/theGoodOldDeveloper/filament-catalog-local/issues/7)
- The app can run in Docker: the repository has a `Dockerfile` (a Linux image with the same standalone build as the Windows package, an unprivileged user, the data in one `/data` volume, a health check), a `docker-compose.example.yml` that publishes the port on the local machine only, and `scripts/docker-update.sh` for a manual update (builds the new image while the old container runs, takes a snapshot of the database files, starts the new one and waits for it to be healthy; it never rolls back by itself). A CI workflow builds the image and smoke-tests it. There is no published image and nothing is scheduled; the docs have a new "Running in Docker" section. (https://github.com/cett/filament-catalog-local/pull/60)
  HU: Az app futtatható Dockerben: a tárolóban van `Dockerfile` (Linux-kép a Windows-csomaggal azonos önálló builddel, jogosultság nélküli felhasználóval, az adatokkal egyetlen `/data` kötetben, állapotellenőrzéssel), egy `docker-compose.example.yml`, amely a portot csak a helyi gépen teszi közzé, és a `scripts/docker-update.sh` a kézi frissítéshez (az új képet a régi konténer futása közben építi, pillanatképet készít az adatbázis fájljairól, elindítja az újat, és megvárja, hogy egészséges legyen; magától soha nem lép vissza). Egy CI-munkafolyamat felépíti a képet és füstpróbát futtat rajta. Kész kép nincs közzétéve, és semmi nincs ütemezve; a dokumentációban új "Futtatás Dockerben" szakasz van. (https://github.com/cett/filament-catalog-local/pull/60)
- The Docker image can be reached on the address of the machine and behind a reverse proxy: the new optional setting `FILAMENT_CATALOG_ALLOWED_HOSTS` lists host names (exact match, no port, no wildcard; for example `filament.home,192.168.1.20`) that the host check accepts besides `127.0.0.1`, `localhost` and `[::1]`. Without the setting, a request on any other name gets `403`. Unset, nothing changes; the list is not a sign-in. The compose example and the docs say how to use it, and the Docker smoke test checks a foreign name is still refused and a listed one is answered. (https://github.com/cett/filament-catalog-local/pull/61)
  HU: A Docker-kép elérhető a gép címén és fordított proxy mögött: az új, opcionális `FILAMENT_CATALOG_ALLOWED_HOSTS` beállítás gépneveket sorol fel (pontos egyezés, port és helyettesítő karakter nélkül, például `filament.home,192.168.1.20`), amelyeket a Host-ellenőrzés a `127.0.0.1`, a `localhost` és a `[::1]` mellett elfogad. A beállítás nélkül minden más néven érkező kérés `403`-at kap. Beállítás nélkül semmi nem változik; a lista nem bejelentkezés. A compose-példa és a dokumentáció leírja a használatát, a Docker füstpróba pedig ellenőrzi, hogy az idegen név továbbra is elutasított, a felvett név pedig kap választ. (https://github.com/cett/filament-catalog-local/pull/61)

## [0.2.2] - 2026-12-08

### Fixed

- JSON import, purchases: two different purchases that share only the header (seller, order reference, date, currency, total) both stay, because the items are part of what makes a purchase the same. A purchase with an item of a skipped, uncertain profile is left out together with the spools of its items and reported in the result line. (https://github.com/theGoodOldDeveloper/filament-catalog-local/pull/12)
  HU: JSON-import, rendelések: két különböző rendelés, amely csak a fejlécen (eladó, rendelésszám, dátum, pénznem, végösszeg) egyezik, mindkettő megmarad, mert a tételek is beleszámítanak abba, hogy két rendelés ugyanaz-e. A kihagyott, bizonytalan profilú tételt tartalmazó rendelés kimarad a tételeinek tekercseivel együtt, és az eredménysor jelzi. (https://github.com/theGoodOldDeveloper/filament-catalog-local/pull/12)
- Importing your own full JSON export again no longer doubles the profiles. A profile without a SKU and without a raw material name is now recognised as the same one, and a profile the import cannot tell apart with certainty is skipped (as in the CSV import) and counted on its own in the result line, with the first three names. Profiles that earlier imports already doubled stay as they are. (https://github.com/cett/filament-catalog-local/issues/11)
  HU: A saját teljes JSON export újraimportálása már nem duplázza meg a profilokat. Az SKU és nyers anyagnév nélküli profilt az import azonosnak ismeri fel, a bizonytalanul azonosíthatót pedig kihagyja (mint a CSV import), és külön számolja az eredménysorban, az első három névvel. A korábbi importok által már megduplázott profilok megmaradnak. (https://github.com/cett/filament-catalog-local/issues/11)
- In the compare view, "differences only" no longer hides every row when a single material is chosen. (https://github.com/cett/filament-catalog-local/pull/13)
  HU: Az összehasonlításnál a "csak az eltérők" kapcsoló egyetlen kiválasztott anyagnál már nem rejti el az összes sort. (https://github.com/cett/filament-catalog-local/pull/13)
- The success message of an action (for example "Demo data loaded") is shown on the catalog page instead of an empty box. (https://github.com/cett/filament-catalog-local/pull/13)
  HU: Egy művelet sikerüzenete (például "Demo adatok betöltve") a katalógus oldalon látszik, nem üres doboz. (https://github.com/cett/filament-catalog-local/pull/13)
- The tutorial page no longer crashes when its saved view and sort preference is a stored `null`. (https://github.com/cett/filament-catalog-local/pull/41)
  HU: A Tuttirial oldal nem omlik össze, ha a mentett nézet- és rendezésbeállítás egy eltárolt `null`. (https://github.com/cett/filament-catalog-local/pull/41)

## [0.2.1] - 2026-12-07

### Fixed

- Importing a JSON export with a purchase that mixes profiles you already have and new ones no longer loses the items and spools of the existing profiles while keeping the full order total. A purchase now goes in whole or not at all, the same purchase is not imported again, and purchases and spools attach to the existing profiles. A spool of an existing profile that belongs to no imported purchase is still not imported.
  HU: Egy JSON export importálásakor a már meglévő és új profilokat vegyesen tartalmazó rendelés már nem veszíti el a meglévő profilok tételeit és tekercseit úgy, hogy a teljes végösszeg bekerül. A rendelés egészben kerül be vagy sehogy, ugyanaz a rendelés nem kerül be újra, a rendelések és a tekercsek pedig a meglévő profilokhoz kötődnek. Egy meglévő profil olyan tekercse, amely nem tartozik behozott rendeléshez, továbbra sem importálódik.

## [0.2.0] - 2026-11-24

### Added

- Windows package: `start.bat` starts the app in the background without a window; when it is already running it only opens the browser.
  HU: Windows-csomag: a `start.bat` ablak nélkül, a háttérben indítja az appot; ha már fut, csak megnyitja a böngészőt.
- A Quit button in the left menu (enabled only in the Windows package) and `stop.bat` to stop the app.
  HU: Kilépés gomb a bal oldali menüben (csak a Windows-csomagban engedélyezett), és `stop.bat` az app leállításához.

### Changed

- Windows package: `indito.bat` and `OLVASSEL.txt` are now `start.bat` and `README.txt` (English file names).
  HU: Windows-csomag: az `indito.bat` és az `OLVASSEL.txt` neve `start.bat` és `README.txt` (angol fájlnevek).
- The author link in the left menu points to the author's new web address.
  HU: A szerzői link a bal oldali menüben a szerző új webcímére mutat.

## [0.1.1] - 2026-11-23

### Changed

- The "Notify me" button of the PRO window opens the external sign-up form. The app itself neither sends nor stores an e-mail address.
  HU: A PRO ablak "Értesítést kérek" gombja a külső feliratkozó űrlapot nyitja. Maga az app nem küld el és nem tárol e-mail címet.

## [0.1.0] - 2026-11-23

First release. JSON export format version 1.

### Added

- A free, local-first filament inventory and knowledge base for 3D printing, in Hungarian and English. It runs on your own computer: no account, no cloud.
  HU: Ingyenes, helyben futó filament-leltár és tudástár 3D-nyomtatáshoz, magyarul és angolul. A saját gépeden fut: nincs fiók, nincs felhő.
- Filament profiles filled in by hand: unknown values stay empty, each value can name its source, estimates are marked with "≈", with own notes, photos and documents (JPEG, PNG, WebP or PDF, up to 10 MB).
  HU: Kézzel kitöltött filament-profilok: az ismeretlen érték üres marad, minden értéknél megadható az eredet, a becslések "≈" jelet kapnak, saját megjegyzésekkel, fotókkal és dokumentumokkal (JPEG, PNG, WebP vagy PDF, legfeljebb 10 MB).
- Purchases with several items; each item creates spools of its own, and a spool can also be added without a purchase.
  HU: Vásárlások több tétellel; minden tételből külön tekercsek jönnek létre, és tekercs vásárlás nélkül is felvehető.
- Stock tracking: "I used it" lowers the remainder of a spool as an estimate, a weighing records the measured remainder, and a change log lists the events (drying, state changes).
  HU: Készletkövetés: a "Használtam" becslésként csökkenti a tekercs maradékát, a mérés a mért maradékot rögzíti, a változásnapló pedig az eseményeket (szárítás, állapotváltás) listázza.
- The Tuttirial, a built-in knowledge base of filament types with search, filters and sorting, and a label per material (ideal, works well, borderline, not printable) computed from the printer and dryer on the Equipment page.
  HU: A Tuttirial, beépített filament-tudástár keresővel, szűrőkkel és rendezéssel, anyagonként egy címkével (ideális, jól megy, határeset, nem nyomtatható), amelyet a Felszerelés oldalon megadott nyomtatóból és szárítóból számol.
- A compare view for up to six materials, and a catalog with card, table and spool views, search and filters, and a dashboard of the stock.
  HU: Összehasonlító nézet legfeljebb hat anyaghoz, katalógus kártya-, táblázat- és tekercsnézettel, kereséssel és szűrőkkel, és egy dashboard a készletről.
- A data page: database backup, export (profiles as CSV, spools as CSV, everything as JSON), import of the JSON and CSV files without doubling identical profiles, and demo data that can be loaded and removed.
  HU: Adatkezelés oldal: adatbázis-mentés, export (profilok CSV-ben, tekercsek CSV-ben, minden JSON-ban), a JSON és CSV fájlok visszaolvasása az azonos profilok duplázása nélkül, és betölthető, majd törölhető demo adatok.
- A Windows 10/11 (64-bit) package as a ZIP: no installer, no Node, no administrator rights; the data lives in `%LOCALAPPDATA%\FilamentCatalog`.
  HU: Windows 10/11 (64 bites) csomag ZIP-ben: nem kell telepítő, Node és rendszergazdai jog; az adatok a `%LOCALAPPDATA%\FilamentCatalog` mappában vannak.
- A PRO window that shows what the planned PRO version will contain.
  HU: PRO ablak, amely megmutatja, mi lesz a tervezett PRO verzióban.
