# Gyakori kérdések

**Miért nem látok címkét (Ideális a géphez, Határeset…) a Tuttirialban?**
Mert még nem adtad meg a felszerelésed. Nyisd meg a **Felszerelés** oldalt, add meg legalább a nyomtatód max. fúvóka- és asztalhőmérsékletét, és mentsd el. A címkék ezután megjelennek.

**Elfogyott a tekercs. Mit csináljak?**
Nyisd meg a filament adatlapját, és az **Esemény rögzítése** résznél válaszd az „Állapotváltás” típust, majd az új állapot legyen „Kiürült” (vagy „Selejtezett”). A tekercs nem számít bele az aktív készletbe, de a története megmarad.

**Hova lettek az adataim?**
Az adatmappában vannak: `%LOCALAPPDATA%\FilamentCatalog`. Ha új ZIP-ből indítottad az appot, az adatok akkor is megvannak, mert az adatmappa a programmappán kívül van. A pontos útvonalat az **Adatkezelés** oldalon látod.

**A „Használtam” gombot nem találom.**
Az adatlapon a tekercseknél és a katalógus „Tekercsek” nézetében van. A Kártyák és a Táblázat nézetben nincs, mert ott egy filamenthez több tekercs is tartozhat.

**Bezártam a böngészőt, de az app fut még?**
Igen. Az app a „Kilépés” gombig (vagy a `stop.bat` futtatásáig) a háttérben fut. A böngészőt újra megnyithatod a `start.bat` fájllal, vagy a címen (alapesetben `http://127.0.0.1:3210`).

**Szükség van internetre?**
Nem. Az app semmit nem küld el magától.
