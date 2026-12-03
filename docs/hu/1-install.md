# Telepítés

Rendszerkövetelmény: **Windows 10 vagy 11, 64 bites**. Nem kell telepítő, nem kell Node vagy npm, és rendszergazdai jog sem kell.

1. **Töltsd le** a legfrissebb csomagot a Releases oldalról: `https://github.com/theGoodOldDeveloper/filament-catalog-local/releases/latest`. A fájl neve `FilamentCatalog-<verzió>-win-x64.zip`, kb. 40 MB.
2. **Tiltás feloldása (ajánlott, lásd lent):** jobb gomb a ZIP-en → *Tulajdonságok* → pipa a **Tiltás feloldása** mellett → *OK*.
3. **Kicsomagolás:** jobb gomb a ZIP-en → **Az összes kibontása**. Válassz egy mappát, amit meg is tartasz (pl. `Dokumentumok`). A kicsomagolt mappa kb. 109 MB. A ZIP-en belülről az app nem indítható, az indító ezt ki is írja.
4. **Indítás:** a kicsomagolt mappában kattints duplán a `start.bat` fájlra. Egy rövid ablak megjelenik és bezárul, majd magától megnyílik a böngésző (a cím `http://127.0.0.1:3210`).
5. **Nyelv:** az első indításkor felugró ablakban válaszd ki a nyelvet (magyar vagy angol). Ez lesz az alapértelmezett minden induláskor.

**Kilépés:** kattints az alkalmazás bal oldali menüjének alján a **„Kilépés”** gombra. Az app a háttérben fut, ezért a böngészőlap bezárása nem állítja le; ilyenkor a `start.bat` újra megnyitja, a `stop.bat` pedig leállítja.

Az app csak a saját gépeden figyel (`127.0.0.1`), ezért a tűzfal nem kérdez, és más nem éri el. Ha a 3210-es port foglalt, vagy már fut egy másik példány, a következő szabad portot használja; a pontos címet megnyitáskor a böngésző mutatja.

## Windows-figyelmeztetés (SmartScreen)

A csomag nincs digitálisan aláírva, ezért az első indításkor megjelenhet a „A Windows megvédte a számítógépet” üzenet. Ez nem jelent hibát, a Windows így szól minden ismeretlen, letöltött programra.

- **Megelőzés:** a kicsomagolás előtt oldd fel a tiltást a ZIP-en (2. lépés).
- **Ha mégis megjelenik:** kattints a **További információ** feliratra, majd a **Futtatás mindenképpen** gombra.
- Ha a víruskereső blokkolja a `node.exe` fájlt, az indító egy üzenettel megáll, és nem tűnik el az ablak. A `node.exe` hivatalos, az OpenJS Foundation által aláírt Node.js. Engedélyezd a víruskeresődben, vagy tedd a mappát kivételek közé.
