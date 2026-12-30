# Üzemeltetés

## Hová kerülnek az adataid?

Az adatok helye attól függ, hogyan futtatod az appot. A Windows-csomagban az indító választja ki, forrásból futtatva a környezeti változók és a munkakönyvtár (az a mappa, ahonnan az appot vagy a parancsot elindítod).

### Windows-csomag

A programmappában nincs adat. Az adataid ide kerülnek:

```
%LOCALAPPDATA%\FilamentCatalog
```

Ez általában `C:\Users\<neved>\AppData\Local\FilamentCatalog`. A mappát az app az első indításkor magától létrehozza. Itt van az adatbázis (`filament-catalog.db`) és a feltöltött dokumentumok (`uploads` mappa). A pontos útvonalat az app **Adatkezelés** oldala is mutatja („Itt vannak az adataid”).

### Forrásból futtatva

Ha nem állítasz be semmit, az adatok a munkakönyvtár `data` mappájába kerülnek:

- az adatbázis: `data/filament-catalog.db` (a `DATABASE_URL` alapértéke `file:./data/filament-catalog.db`),
- a feltöltött dokumentumok: `data/uploads` (az `UPLOAD_DIR` alapértéke `./data/uploads`).

A relatív útvonalat az app a **munkakönyvtárhoz** képest értelmezi, nem a projekt gyökeréhez. Ezért az appot és az `npm run db:*` parancsokat a projekt gyökeréből indítsd. Ha például a `next start` parancsot másik mappából indítod, ott új, üres adatbázis jön létre, a `/api/health` pedig 503-at ad, mert az app a `drizzle` mappát is a munkakönyvtárban keresi.

A `DATABASE_URL` értéke háromféle lehet:

- `file:<útvonal>`, például `file:./data/filament-catalog.db`,
- sima útvonal, relatív vagy abszolút (`./data/masik.db`),
- `:memory:` (a `file::memory:` is ugyanezt adja): az adatbázis csak a memóriában van, nem kerül fájlba, és az app leállásakor elvész.

Üres érték nem jó: az `npm run db:migrate` hibával áll meg. A környezeti változók leírása a [Környezeti változók](#környezeti-változók-opcionális) részben van.

Az adatbázis mappáját az app létrehozza, ha nincs meg. A fájl az első kérésnél jön létre (nem az indításkor), és ilyenkor futnak le a migrációk is. A feltöltések mappája csak az első feltöltéskor jön létre. Amíg az app fut, az adatbázis mellett két segédfájl is van: `filament-catalog.db-wal` és `filament-catalog.db-shm`. Leállítás után is ottmaradhatnak (lásd [Teljes mentés](#teljes-mentés)).

A Windows-csomag és a forrásból futtatott app **nem** osztozik az adatokon: a csomag a `%LOCALAPPDATA%\FilamentCatalog` mappát használja (az indító saját `DATABASE_URL` és `UPLOAD_DIR` értéket állít be, és nem olvas `.env` fájlt). Adatot mentéssel vihetsz át a kettő között. Forrásból futtatva az `npm run db:backup` mentését a csomag adatmappájába másolva `filament-catalog.db` néven a csomag használja (lásd [Visszaállítás](#visszaállítás)), a csomag Gyors mentését pedig az `npm run db:restore` állítja vissza forrásból futtatott appba (lásd [Mentés és visszaállítás parancssorból](#mentés-és-visszaállítás-parancssorból)).

## A katalógus-keresés és az internet

Az app magától semmit nem küld el, és internet nélkül is működik. Az egyetlen kivétel az Új filament oldal **Kitöltés katalógusból** keresése (lásd [Kitöltés katalógusból](2-features.md#kitöltés-katalógusból)).

- **Mikor megy az internetre.** Csak ha valaki keres (nem az oldal megnyitásakor, és nem indításkor). Ilyenkor az app letölti a SpoolmanDB nyilvános filamentlistáját (kb. 6 MB, egyetlen fájl) a Beállítások oldalon megadott címről (alapértelmezés: a nyilvános lista). A kérés csak ezt a fájlt kéri: a keresett szöveg, a profiljaid és a többi adatod nem megy el, a keresés maga a te gépeden fut. Mint minden webes kérésnél, a kiszolgáló látja, hogy a gépeden valaki lekérte a fájlt.
- **Milyen gyakran.** A másolat alapból 24 óráig érvényes (a Beállítások oldal Haladó beállítások részében módosítható); ezen belül a keresés a másolatot használja. Ha a letöltés nem sikerül, a régebbi másolat szolgál, és az oldal kiírja a dátumát; ha másolat sincs, az oldal azt mondja, hogy a katalógus nem érhető el, az app többi része pedig a szokásos módon működik. Hiba után az app egy percig nem próbálkozik magától újra; a **Frissítés most** gomb azonnal újra próbálja.
- **Hol van a másolat.** Az adatbázisfájl melletti `cache/spoolmandb` mappában (két fájl: `filaments.json` és `meta.json`): a Windows-csomagban `%LOCALAPPDATA%\FilamentCatalog\cache\spoolmandb`, forrásból futtatva `data/cache/spoolmandb`. Ez gyorsítótár, nem a te adatod: nem része a mentésnek, és a mappát bármikor törölheted. Az app legközelebb, amikor szüksége van a listára, újra letölti (legkésőbb az app újraindítása után).
- **Kikapcsolás.** A Beállítások oldalon vedd ki a **Katalógus keresése** jelölőnégyzetet, és mentsd: a **Kitöltés katalógusból** szakasz nem jelenik meg, semmi nem töltődik le, és a gyorsítótár-mappába sem kerül semmi. Az app többi része nem érintett. A megadott cím megmarad, így a jelölőnégyzet újbóli bekapcsolásával a keresés visszajön.
  - A beállítás az adatbázisban tárolódik, ezért a Windows-csomagban és a forrásból futtatva is ugyanúgy működik, és azonnal érvényes: nem kell újraindítani. A címet mentéskor ellenőrzi az app: `https` (`http` csak ezen a gépen), felhasználónév és jelszó nélkül, és nem lehet felhőbeli metaadat- vagy link-local cím.
  - **Frissítés korábbi verzióról:** a régi `FILAMENT_CATALOG_SPOOLMANDB_URL` környezeti változó kivezetve, de frissítéskor az értéke érvényben marad, amíg a Beállítások oldalon először el nem mented a katalógus-kártyát.
    - Ha a változóval kapcsoltad ki a letöltést (például a Windows-os `off` értékkel), a keresés frissítés után is kikapcsolva marad. Kikapcsolva marad akkor is, ha a változó üres, vagy olyan címet tartalmaz, amelyet az ellenőrzés elutasít.
    - Ha saját tükör-címet adtál meg, az app továbbra is azt használja, és a Beállítások oldal is azt mutatja.
    - Az első mentés után a Beállítások oldal dönt, és a változót az app figyelmen kívül hagyja. A napló egyszer megnevezi (az értékét soha), ezután törölheted.
- **Ki változtathatja a címet.** Az app nem hitelesít: bárki, aki eléri a Beállítások oldalt, átállíthatja a katalógus címét, ezért az appot olyan hálózati határ mögött futtasd, amelyben megbízol (ez a gép, vagy egy hálózat, amelyet csak te használsz). A cím `https` legyen, vagy sima `http` csak ezen a gépen.

## Az MCP végpont és az AI-ügynökök

Egy AI-ügynök az app MCP végpontján át olvashatja a készletedet, írhat bele, és ha kifejezetten kéri, törölhet is belőle. **Alapból ki van kapcsolva**, és az appnak semmihez nincs rá szüksége.

- **Bekapcsolás.** A **Beállítások** oldalon pipáld be az **MCP hozzáférés engedélyezése** jelölőnégyzetet, mentsd, és hozz létre egy tokent (**Token létrehozása**). A végpont a `POST /api/mcp` azon a címen, amelyen az appot eléred, például `http://127.0.0.1:3210/api/mcp`; a címet a Beállítások oldal is mutatja. Az ügynök a tokent az `Authorization: Bearer <token>` fejlécben küldi. Az üzenetek JSON-RPC 2.0 alakúak (az MCP 2025-06-18 protokollverziója: `initialize`, `ping`, `tools/list`, `tools/call`); a válasz sima JSON, nincs munkamenet és nincs eseményfolyam.
- **Kikapcsolva** a végpont mindenre `404`-et válaszol, mintha nem is lenne ilyen cím, akármi a metódus, a törzs vagy a token.
- **Bekapcsolva** a válaszok: `405` a `GET`, `PUT`, `PATCH`, `DELETE`, `HEAD` és `OPTIONS` metódusra, `403`, ha egy másik címről érkező böngészőoldal küldi a kérést (az `Origin` fejlécet ellenőrzi; az `Origin` nélküli kliens, például egy ügynök átmegy), `401` hiányzó, hibás alakú, ismeretlen vagy visszavont tokenre (minden esetben ugyanaz a válasz), `413` az 1 MiB-nál nagyobb törzsre. CORS fejlécet nem küld, így egy weboldal nem olvashatja a választ.
- **Mit tud.** Az app olvasó eszközeit (profilok, tekercsek a kódjukkal, a tekercs helyének előzménye a `spool_move_history` eszközzel, beszerzések, nyomtatások, a költségek, a felszerelés, a napló, és a `describe`, amely felsorol minden eszközt), az író eszközöket és a törlő eszközöket. Az író eszközök: `print_add`, `print_update`, `print_set_project`, `spool_event_add`, `spool_event_apply`, `spool_update`, `spool_dry_batch`, `spool_add`, `profile_create`, `profile_create_from_catalog`, `profile_update`, `profile_note_add`, `profile_source_add`, `profile_print_profile_add`, `profile_print_profile_update`, `purchase_create`, `purchase_update_apply`, `print_cost_recalc_apply`, `equipment_printer_save`, `equipment_dryer_save`, `equipment_dryer_add`, `equipment_dryer_update`, `equipment_drying_thresholds_save`, `settings_low_stock_save`, `settings_system_currency_save`, `settings_advanced_save`, `settings_label_base_url_save`, `document_upload`, `demo_load`, `backup_create`, `location_save`, `location_move` és `spool_move` és `location_convert_apply`. A `spool_event_apply`, a `purchase_update_apply`, a `print_cost_recalc_apply` és a `location_convert_apply` csak annak az előnézetnek az ujjlenyomatával hajtódik végre, amely a változtatást megmutatta, és elutasítást kap, ha az adat közben megváltozott; a `spool_event_apply` egy tekercs egy eseményét javítja, vagy a `change` `delete` értékével törli. A törlő eszközök: `document_delete`, `data_import`, `demo_remove`, `print_merge`, `profile_delete`, `profile_note_delete`, `profile_source_delete`, `profile_print_profile_delete`, `purchase_delete`, `spool_delete`, `equipment_printer_clear`, `equipment_dryer_clear`, `equipment_dryer_delete`, `equipment_drying_thresholds_reset` és `location_delete`. Mindegyikhez `confirm: true` kell: nélküle, vagy `confirm: false` mellett a válasz `confirm_required`, olyan szöveggel, amely megnevezi, mi törlődne és mennyi, és semmi nem íródik, a napló sem. A `purchase_update_apply` egy beszerzési sor tekercseit csak `confirm_removal: true` mellett törli; nélküle, ha a terv tekercseket törölne, a válasz `confirm_required` a tekercsek kódjaival és a számukkal, és semmi nem íródik. A katalógus címe (`settings_catalog_save`), a két kapcsoló, a tokenek, a nyelv és az app leállítása a felületen marad: egyetlen eszköz sem módosítja őket.
- **Tárolóhelyek.** A `location_tree` és a `location_get` a helyek fáját olvassa (a `location_get` pontosan egyet fogad a `location_id`, a `code` és a teljes `path` közül); a `location_save` helyet hoz létre vagy módosít, a `location_move` a benne lévő mindennel együtt egy másik helyre teszi, a `location_delete` pedig üres helyet töröl (`confirm: true` mellett; a hely-kód vele együtt megszűnik). A `spool_get`, a `spool_list` és az író eszközök válaszában `location_id` van, és a `spool_list` szűr is rá. A `spool_add`, a `spool_update`, a `purchase_create` és a két `purchase_update` eszköz `location_id`-vel teszi helyre a tekercseket; ez nem küldhető `location` szöveggel együtt (a beszerzés cseréjénél mellette `location: null` áll). A `purchase_suggestions` `locations` fajtája a helyek útvonalait is felsorolja. Az új hely fogad `client_ref`-et. A frissítés után csatlakoztasd újra az ügynök kliensét: a szerver nem jelzi, hogy változott az eszközlista.
- **Szöveges helyek átvétele.** A `location_convert_preview` felsorolja azokat a helyszövegeket, amelyek nem neveznek meg helyet (a tekercsek számával és javasolt művelettel), és a tárolási módokat. Az `items` (`{text, action, location_id}`, a művelet `new_root`, `path`, `existing` vagy `keep`; a kimaradó szöveg szöveg marad) és a `bag_storage_methods` megadásával a tervet is mutatja: új helyek, hozzárendelések, zsákok, a zsák nélkül maradó tekercsek az okkal, a slotba kerülő, bontatlanul maradó tekercsek (`sealed_in_slots`), ami marad, és a `problems`. A `location_convert_apply` ugyanezt a bemenetet és a `fingerprint` értéket kapja, és vagy mindent beír, vagy semmit. `preview_stale` a válasz, ha a fa vagy a tekercsek az előnézet óta változtak (ismételt hívásnál is), és `rule_violation`, ha a tervben hiba van, vagy egy tétel ismeretlen szöveget nevez meg.
- **Slotok.** A `slot_list` a slot típusú helyeket adja a fa sorrendjében: a helyet, a felette lévő nyomtatót és az egységet, a benne lévő (bontatlan vagy bontott) tekercset és minden benne lévő tekercset (az üreseket is), mindegyiknél az otthoni helyet (`home_location_id`: az utolsó hely, amely nem slot volt). A `location_id` egy helyre és az alatta lévőkre szűkít. A `spool_move` egy kötegben 1 és 50 közötti mozgatást végez (`{spool_code, to_location_id}`, a `null` azt jelenti: nincs hely): betöltés, csere és kivétel. Egy slotban egy bontatlan vagy bontott tekercs lehet, és ezt a köteg végállapotán ellenőrzi, így két slot helyet cserélhet. A betöltött slotból a kötegben nem mozgatott tekercs az otthoni helyére megy, az üres vagy kidobott hely nélkül marad. A slotba kerülő bontatlan tekercs a mai nappal bontottként íródik be, hacsak a `mark_opened` nem `false`. A köteg egészben elutasítva (`rule_violation`, semmi nem íródik), ha üres vagy kidobott tekercs menne slotba, két tekercs tartana egy slotot, vagy a kiszorított tekercsnek nincs otthoni helye. A válaszban `spools` (a megnevezettek) és `displaced` (a kiszorítottak) van. Ugyanez a szabály érvényes a többi eszközre is: a `spool_add`, a `spool_update` és a beszerzés nem tehet tekercset foglalt slotba.
- **Hulladék és hibaok.** A `print_add` és a `print_update` a `waste_g` és a `fail_reason` mezőt fogadja; a `spool_event_add`, a `spool_event_preview` és a `spool_event_apply` a `print_waste_g` és a `print_fail_reason` mezőt, amelyek csak akkor számítanak, ha a hívás új nyomtatást hoz létre (meglévő nyomtatást a `print_update` módosít); a `print_get` és a `print_list` válaszában `wasteG` és `failReason` van. A `print_update` a kihagyott értéket megtartja, a `null` törli. A sikertelen-jelöléshez nem illő érték, az ismeretlen ok, a negatív vagy a nyomtatás grammjánál nagyobb hulladék elutasítást kap, és semmi nem íródik. Az app frissítése után csatlakoztasd újra az ügynök kliensét: a szerver nem jelzi, hogy változott az eszközlista. Az OpenAPI-leírásból generált klienst újra kell generálni.
- **Projekt.** A `print_add` és a `print_update` a `project` mezőt fogadja; a `spool_event_add`, a `spool_event_preview` és a `spool_event_apply` a `print_project` mezőt, amely csak akkor számít, ha a hívás új nyomtatást hoz létre; a `print_get` és a `print_list` válaszában `project` van, és a `print_list` szűr is rá. A `print_update` a kihagyott projektet megtartja, a `null` vagy az üres szöveg törli. A `print_set_project` egy hívásban legfeljebb 200 nyomtatás projektjét állítja be vagy törli (`null`), mindet vagy egyiket sem; az üres szöveg elutasítást kap. A `costs_projects` a költséget projektenként adja, a projekt nélküli nyomtatásoknál a nyomtatás neve szerint. A `print_set_project` minden meglévő tokennel azonnal működik.
- **Minden token írhat és törölhet.** Csak olvasó token nincs, és külön írási kapcsoló sincs: ha a végpont be van kapcsolva, minden token használhatja az összes író és az összes törlő eszközt. A kiszivárgott token ezért írási és törlési jog a készletedhez. Úgy őrizd, mint egy jelszót, ügynökönként egyet hozz létre, és ha gyanítod, hogy kiszivárgott, vond vissza a **Beállítások** oldalon: azonnal megszűnik működni.
- **Írás biztonságos ismétlése.** Tizennégy író eszköz, a `purchase_create`, a `spool_add`, a `profile_create`, a `profile_create_from_catalog`, a `profile_note_add`, a `profile_source_add`, a `profile_print_profile_add`, a `print_add`, a `spool_event_add`, a `spool_dry_batch`, a `location_save`, az `equipment_dryer_add`, a `spool_move` és a `location_bag_create` fogad opcionális `client_ref`-et, amit az ügynök választ: 1 és 64 látható ASCII karakter közötti szöveg (szóköz nélkül). Ugyanaz a `client_ref` ugyanazzal a bemenettel az első hívás válaszát adja, és nem ír újra semmit, így az ügynök újrapróbálhat egy elveszett válasz után. Ugyanaz a `client_ref` más bemenettel `client_ref_conflict` kódú elutasítást kap. A hivatkozások tokenhez tartoznak: két token használhatja ugyanazt a szöveget. A `client_ref`-hez token kell, ezért csak ezen a végponton működik. A többi író eszköz nem fogad ilyet. Ezek a kapott értékeket állítják be, így az ismétlés ugyanazt az állapotot hagyja: a `print_update`, a `print_set_project`, a `profile_update`, a `spool_update`, a `profile_print_profile_update`, az `equipment_printer_save`, az `equipment_dryer_save`, az `equipment_dryer_update`, az `equipment_drying_thresholds_save`, a `settings_low_stock_save`, a `settings_system_currency_save`, a `settings_advanced_save`, a `settings_label_base_url_save` és a `location_move`. Az ismételt `spool_event_apply`, `purchase_update_apply`, `print_cost_recalc_apply` vagy `location_convert_apply` elutasítást kap, mert az előnézet, amelyből jött, addigra elavult. Az ismételt `demo_load` nem tölt be többet, az ismételt `document_upload` viszont újra eltárolja a dokumentumot, ezért ismétlés előtt érdemes megnézni a profilt. Az utolsó mentés után tíz percen belül ismételt `backup_create` elutasítást kap a `rate_limited` kóddal és a várakozási másodpercekkel; utána újabb mentést készít. A destruktív eszközök nem fogadnak `client_ref`-et; egy elveszett válasz utáni újrapróbálás biztonságos, mert a második hívás már nem töröl többet. Az ismételt `spool_delete`, `purchase_delete`, `document_delete`, `profile_delete`, `profile_note_delete`, `profile_source_delete`, `profile_print_profile_delete`, `print_merge`, `location_delete`, `location_bag_open` vagy `equipment_dryer_delete` `not_found` kódú elutasítást kap, mert amit megnevez, az már nincs meg; az elutasítás semmit nem ír, a változásnapló egy sorát sem. Az ismételt `demo_remove`, `equipment_printer_clear`, `equipment_dryer_clear` vagy `equipment_drying_thresholds_reset` hiba nélkül válaszol, az ismételt `data_import` pedig kihagyja, amit az első már eltárolt. Az `Idempotency-Key` fejléc MCP-n nincs: ott a hivatkozás csak az argumentumok `client_ref`-je.
- **Új képességek (séma 1.7).** Három új eszköz a szárítókhoz: `equipment_dryer_add` (új szárító, `client_ref`-fel), `equipment_dryer_update` (egy szárító módosítása az azonosítója szerint, `default: true` teszi alapértelmezetté) és a törlő `equipment_dryer_delete` (`confirm: true` kell hozzá). Frissítés után a klienst újra kell csatlakoztatni, hogy lássa őket.
- **Új képességek (séma 1.13).** A `location_save` fogadja a `dryer_profile_id` mezőt: a helyhez tartozó szárítót (kihagyva megtartja a kötést, a `null` oldja; ismeretlen azonosítónál elutasítás, és semmi nem íródik). A `spool_dry_batch` vagy `spool_codes`, vagy `location_id` mezőt kap, sosem mindkettőt: `location_id`-vel a helyen és alatta lévő minden bontatlan és nyitott tekercset szárítja (1 és 50 között), és elutasítja a hely szárítójának maximuma feletti `dry_temp_c` értéket. Az `equipment_dryer_delete` válaszában `unlinked_locations` van: hány helynek szűnt meg a kötése. Frissítés után csatlakoztasd újra a klienst, hogy lássa az új mezőket.
- **Új képességek (séma 1.14).** A `location_label` egy hely vagy tekercs címkéjét olvassa (pontosan egy kell: `location_id` vagy `spool_code`): a QR-kódban lévő címet, a sorait és a QR-kódot SVG-ként. Mentett címke-alapcím kell hozzá, különben `rule_violation` a válasz. A `settings_label_base_url_save` menti ezt a címet, de csak olyan gépnévvel, amelyre az app válaszol (`localhost`, `127.0.0.1` vagy a `FILAMENT_CATALOG_ALLOWED_HOSTS` egyik neve): a cím címkékre nyomtatódik, ezért más gépnevet csak a **Beállítások** oldalon lehet menteni. Frissítés után csatlakoztasd újra a klienst, hogy lássa az új eszközöket.
- **Mentések.** A `backup_create` az adatmappa `backups` mappájába másolatot ír az adatbázisról, és a tíz legújabbat tartja meg. A feltöltött dokumentumok nincsenek benne, a másolat visszaállítása kézzel történik. A másolat a hozzáférési tokenek hash-eit is tartalmazza: egy régi másolat visszaállítása a közben visszavont tokeneket is visszahozza, és azok újra működnek, ezért visszaállítás után vond vissza őket újra. A másolatok ugyanazon a gépen vannak, mint az adat. Egy token birtokosa tíz hívással, tíz percenként kiforgathatja a régi másolatokat, mert csak a tíz legújabb marad meg (a napló megnevezi minden törölt másolatot); tartós mentés csak a `backups` mappa gépen kívül őrzött másolata.
- **A tokenek.** A tokent csak hash-ként és az első karaktereivel tároljuk; a teljes token létrehozáskor egyszer látszik. Egy olvasás nem ír a változásnaplóba. Az ügynök minden MCP-n végzett írása ott van az **Adatok** oldal változásnaplójában a token nevével (a **Forrás** oszlop MCP-t ír); az az írás, amelynek nincs saját naplósora, kap egyet, így az ügynök egyetlen írása sem láthatatlan. Maga a token soha nem kerül a naplóba, sem naplófájlba. A token utolsó használatának ideje legfeljebb percenként frissül.
- **Ki éri el.** Az appnak nincs bejelentkezése, és az ügynök és az adataid között a token áll. Úgy őrizd a tokeneket, mint egy jelszót, ügynökönként egyet hozz létre, és a már nem használtat vond vissza. Hálózaton át csak megbízható kapcsolaton tedd elérhetővé (lásd [Biztonság](#biztonság)); az app Host-szűrője ilyenkor is érvényes (lásd [Elérés címmel vagy névvel](#elérés-címmel-vagy-névvel)).
- **A frissítés** egy táblát ad a tokeneknek (0010 migráció), egy beállítást, és egy táblát a `client_ref` hivatkozásoknak (0011 migráció). Más nem változik, és a végpont addig ki marad kapcsolva, amíg be nem kapcsolod.

### A REST végpont

Ugyanezeket a képességeket sima HTTP-n és JSON-ban is kiszolgáljuk, olyan ügynöknek vagy szkriptnek, amely nem beszél MCP-t. **Alapból ki van kapcsolva**, saját kapcsolóval.

- **Bekapcsolás.** A **Beállítások** oldalon pipáld be a **REST hozzáférés engedélyezése** jelölőnégyzetet, és mentsd. A cím az `/api/v1/<név>` azon a címen, amelyen az appot eléred, például `http://127.0.0.1:3210/api/v1/spool_list`; a Beállítások oldal is mutatja. A `<név>` egy képesség neve, ugyanaz, amelyet a `describe` eszköz felsorol (az MCP `filament_` előtagja nélkül). A token ugyanaz, mint az MCP-nél: egy token egy ügynök, a két kapcsoló dönti el, melyik végpont válaszol, és csak egy végpontra szóló token nincs. A token az `Authorization: Bearer <token>` fejlécben megy; a címben soha nem fogadjuk el.
- **Kikapcsolva** az `/api/v1/` alatti minden cím `404`-et válaszol, akármi a metódus, a név vagy a token, mintha nem is lenne ilyen cím (a záró perjellel írt címet előbb `308`-cal átirányítja a perjel nélkülire, és az `404`-et válaszol; a több szegmensű út, például az `/api/v1/a/b`, a JSON törzs helyett a keretrendszer saját `404` oldalát kapja).
- **Az olvasás GET, az írás POST.** Az olvasás a bemenetét lekérdezés-paraméterként veszi (`?limit=10&hide_demo=true`): az egész szám, a szám és a `true` vagy `false` ilyenként olvasódik, mást nem találgat; a kétszer megadott paraméter vagy az, amelyet a hívás nem ismer, `400`. Az írás a bemenetét JSON objektumként kapja a törzsben (az üres törzs `{}`); a lekérdezés-szöveg egy POST-on `400`, és az is, ha a törzs nem JSON objektum. A végpont a törzset a `Content-Type`-tól függetlenül JSON-ként olvassa (nincs `415`): a kaput a token és az `Origin` ellenőrzése adja. A kettő közül a másik (POST egy olvasásra, GET egy írásra), a `PUT`, a `PATCH`, a `DELETE`, a `HEAD` és az `OPTIONS` `405` `Allow` fejléccel.
- **A válaszok.** `200`, a törzs maga az érték JSON-ban, ugyanaz a szöveg, amit az MCP eszköz ad. A végpont hibája mindig `{"error":{"code":"...","message":"..."}}`, a státusz a kódot követi: `400` `invalid_input` vagy `confirm_required`, `401` `unauthorized` (hiányzó, hibás alakú, ismeretlen vagy visszavont token, minden esetben ugyanaz a válasz), `403` `forbidden_origin` (másik címről érkező böngészőoldal; az `Origin` nélküli kliens átmegy), `404` `not_found` (az is, amit ez a végpont nem kínál: ugyanaz a válasz, mint egy nem létező névre), `405` `method_not_allowed`, `409` `preview_required`, `preview_stale`, `conflict` vagy `client_ref_conflict`, `413` `payload_too_large` (1 MiB-nál nagyobb törzs), `422` `rule_violation`, `429` `rate_limited` (túl hamar érkezett hívás, például egy második `backup_create`; a `Retry-After` fejléc és a `details.retry_after_seconds` megmondja, hány másodpercet kell várni), `500` `internal` (az okból semmi nincs a válaszban). CORS fejlécet nem küld, és semmilyen válasz nem gyorsítótárazható.
- **Mit tud.** Pontosan azokat a képességeket, amelyeket az MCP kínál: az olvasásokat, az írásokat és a törlő eszközöket, a fentiek szerinti `confirm: true`-val. A `GET /api/v1/describe` felsorolja őket. A `GET /api/v1/openapi.json` ugyanennek a készletnek az OpenAPI 3.1 leírása; token kell hozzá, mint minden más címhez, és a sémái tájékoztatók: a szerver minden hívást újra ellenőriz a teljes szabályokkal.
- **Mekkora lehet egy hívás.** Egy hívás legfeljebb 1 MiB, kivéve a két fájlt fogadó eszközt. REST-en a `document_upload` a Beállítások feltöltési korlátjáig fogad törzset (base64-ben, tehát egy harmaddal többet) és még 4 KiB-ot, a `data_import` pedig legfeljebb 40 MiB és 64 KiB törzset egy legfeljebb 20 MiB-os fájlhoz. Az eszköze korlátját meghaladó törzs a 413-as elutasítást kapja, még mielőtt a végéig beolvasnánk. MCP-n a korlát minden eszközre 1 MiB, mert az eszköz a törzs beolvasása előtt nem ismert: a nagyobb fájl REST-en vagy a felületen megy át.
- **Minden token írhat és törölhet,** REST-en át is, mint MCP-n: a kiszivárgott token írási és törlési jog a készletedhez. A REST-en át végzett írás vagy törlés ott van az **Adatok** oldal változásnaplójában a **Forrás** `REST` jelöléssel és a token nevével; az olvasás nem ír a naplóba.
- **Írás biztonságos ismétlése.** Azok az író eszközök, amelyek MCP-n fogadnak `client_ref`-et (a fenti MCP szakaszban felsorolt tizenhárom), REST-en is fogadják (például a `print_add` és a `spool_event_add`), ugyanazokkal a szabályokkal: a JSON törzsben `client_ref`-ként, vagy a POST `Idempotency-Key` fejlécében, amely ugyanaz a hivatkozás (ugyanaz a szabály a törzsben és a fejlécben: 1 és 64 közötti számú látható ASCII karakter, szóköz, vezérlőkarakter és ASCII-n kívüli karakter nélkül; a szabályt sértő hivatkozás a törzsben a végpont `400`-a, a fejlécben is az, azzal a különbséggel, hogy a fejlécben levő vezérlőkaraktert a szerver maga utasítja el a saját `400`-ával, még az app előtt). A hivatkozásokat tokenenként tároljuk, a két végponthoz együtt: az MCP-n elküldött, majd REST-en ugyanazzal a tokennel, ugyanazzal a hivatkozással és bemenettel megismételt írás egyszer íródik, és ugyanazt a választ kapja. Ha a fejléc és a törzs `client_ref`-je is megvan, ugyanannak a szövegnek kell lenniük, különben a válasz `400`, az `Idempotency-Key` mezővel. Minden más POST `400`-zal elutasítja a fejlécet, ahelyett hogy figyelmen kívül hagyná: egy olyan hívást, amely nem ismételhető biztonságosan, például a `document_upload`-ot, kétszer írna meg az a kliens, amely azt hitte, hogy ismételhető. A GET figyelmen kívül hagyja a fejlécet.
- **Ismétlés 24 óra után.** Egy hivatkozás tárolt válasza az első hívástól számított 24 óráig érvényes, mindkét végponton. Utána ugyanaz a hivatkozás és ugyanaz a bemenet új írás. Az ennél régebbi választ soha nem adjuk vissza; a következő, hivatkozással küldött írás törli, nem időzítővel.
- **Példák.** Egy olvasás, egy írás hivatkozással, és az OpenAPI leírás (a `<token>` a Beállítások oldalon készített token):

  ```
  curl -s -H "Authorization: Bearer <token>" "http://127.0.0.1:3210/api/v1/spool_list?limit=5"

  curl -s -X POST -H "Authorization: Bearer <token>" -H "Content-Type: application/json" \
    -H "Idempotency-Key: merese-1" \
    -d '{"spool_code":"FC-0003","type":"measure","remaining_g":480}' \
    "http://127.0.0.1:3210/api/v1/spool_event_add"

  curl -s -H "Authorization: Bearer <token>" "http://127.0.0.1:3210/api/v1/openapi.json"
  ```

  Az írás a tekercs új állapotával válaszol: `{"status":"written","spool":{"code":"FC-0003",...}}`. Ugyanazzal a hivatkozással és ugyanazzal a törzzsel újraküldve ugyanazt a választ adja, és nem ír semmit. Ugyanazzal a hivatkozással, de más `remaining_g`-vel elutasítja (a `message` szövege angol, a program a `code`-ot nézze):

  ```
  HTTP/1.1 409 Conflict
  {"error":{"code":"client_ref_conflict","message":"This client_ref was already used for another call or another input. Use a new client_ref for a new call.","details":{"key":"clientRef.error.conflict"}}}
  ```

  A hibás bemenet `400`, a `details` mezőben a hibás mezővel:

  ```
  HTTP/1.1 400 Bad Request
  {"error":{"code":"invalid_input","message":"The input is not valid.","details":[{"path":"limit","message":"Too small: expected number to be >=1"}]}}
  ```

- **A visszakapott szöveg adat.** A válaszokban szereplő nevek, jegyzetek, források és fájlnevek olyan szövegek, amelyeket te, egy katalógus vagy egy importált fájl tett oda. Az ügynök, amely olvassa őket, a készletedről szóló adatként kezelje, ne követendő utasításként.
- **Proxy az app előtt.** Az app csak akkor válaszol, ha a `Host` fejléc ezt a gépet nevezi meg (`127.0.0.1`, `localhost`, `[::1]`), vagy a `FILAMENT_CATALOG_ALLOWED_HOSTS` beállításban felsorolt nevet; minden más `Host` sima szöveges `403`-at kap, még mielőtt a végpontot elérné, `Origin` fejléccel és anélkül is. A böngészős oldalnak (az `Origin`-t küldő kliensnek) az `Origin`-je is ugyanaz a gép és port kell legyen, mint a `Host`, amelyet az app lát, különben `403`-at kap `forbidden_origin` kóddal: az a proxy, amely a `Host`-ot más névre írja át, ezt a böngészőknek elrontja. Az `Origin`-t nem küldő kliens, például a `curl` vagy a legtöbb ügynök, a második szabály alá nem esik.
- **Sima HTTP.** Az app HTTP-n szolgál ki, és maga nem zárja le a TLS-t, belépés pedig nincs: a token hordozó (bearer) token, tehát aki az úton olvashatja a forgalmat, az a tokent is olvashatja, és akinél a token van, az írhat és törölhet. Zárt helyi hálózaton, VPN-en, vagy olyan fordított proxyn át érd el az appot, amely előtte lezárja a TLS-t (lásd [Biztonság](#biztonság)).
- **Két részlet a címről.** Az `/api/v1/spool_list/` (záró perjellel) `308`-cal átirányít az `/api/v1/spool_list` címre. A `HEAD` `405`-öt kap `Allow` fejléccel, mint minden metódus, amelyet a képesség nem fogad (a tokent előbb ellenőrzi).

## Mentés

### Gyors mentés

**Adatkezelés → Biztonsági mentés letöltése**. Ez az adatbázis teljes másolata (filamentek, tekercsek, vásárlások, beállítások), futás közben is biztonságos. A feltöltött dokumentumokat **nem** tartalmazza.

A letöltött fájl egyetlen SQLite-fájl. A neve `filament-catalog-backup-` kezdetű, utána a helyi idő szerinti dátum és idő áll, például `filament-catalog-backup-20261203-0825.db`. Forrásból futtatva parancssorból is letölthető: `curl -o mentes.db http://127.0.0.1:3000/api/backup`.

### Teljes mentés

Lépj ki az appból (Kilépés gomb), majd másold az adatmappát (`%LOCALAPPDATA%\FilamentCatalog`) egy biztonságos helyre, például pendrive-ra.

Másold a mappa teljes tartalmát. Kilépés után is maradhat a mappában `filament-catalog.db-wal` és `filament-catalog.db-shm` fájl, és a legutóbbi módosítások csak a `-wal` fájlban lehetnek, ezért a `filament-catalog.db` egyedül hiányos másolat lehet.

Forrásból futtatva az adatmappa az adatbázis mappája (alapból `data`). Ha az `UPLOAD_DIR` máshová mutat, a feltöltések mappáját külön másold le: az Adatkezelés oldal ilyenkor külön sorban mutatja.

### Visszaállítás

Zárd be az appot. Töröld az adatmappából a `filament-catalog.db` kezdetű fájlokat, majd másold oda a mentést `filament-catalog.db` néven. Teljes mentésnél cseréld le a mappa teljes tartalmát.

Az app következő indításakor a függő migrációk lefutnak, ezért régebbi verzióból készült mentés is visszaállítható (lásd [Frissítés](#frissítés)). Fordítva nem: az app nem ellenőrzi, hogy az adatbázist újabb verzió migrálta-e, nem utasítja vissza és nem is figyelmeztet, ezért adatbázist ne vigyél régebbi verzióba.

### Mentés és visszaállítás parancssorból

Ez forrásból telepített példányra vonatkozik: a Windows-csomagban nincs `npm`, ott a fenti kézi lépések az útmutatók. A parancsok a projekt gyökeréből futnak, és a `DATABASE_URL` és `UPLOAD_DIR` beállítást ugyanúgy olvassák, mint az app (lásd [Környezeti változók](#környezeti-változók-opcionális)). A parancs neve után a kapcsolók elé `--` kell, különben az `npm` elnyeli őket, és a parancs az alapértékekkel fut.

**Mentés:**

```bash
npm run db:backup -- [--keep 14] [--dir ./backups]
```

- Az SQLite online mentését használja, ezért futó app mellett is konzisztens másolatot ad.
- A mentés a `--dir` mappába kerül (alapérték: `./backups`, a munkakönyvtárhoz képest; ha nincs meg, létrejön). A fájl neve a dátumot és az időt másodpercre pontosan tartalmazza, például `filament-catalog-20261203-072139.db`, az idő UTC. Két futás ugyanabban a másodpercben ugyanazt a nevet adja.
- Ha a feltöltések mappája létezik és nem üres, mellé másolódik egy `uploads-20261203-072139` formájú mappa ugyanazzal az időbélyeggel. Üres vagy hiányzó mappánál nincs feltöltés-mentés és nincs üzenet.
- A legutóbbi `--keep` darab mentés marad (alapérték: 14), a régebbieket a parancs törli. A `--keep` pozitív egész szám legyen: a `0` és a nem szám érték némán 14-et jelent, a `--keep=2` alak nem működik (a parancs az alapértéket használja).
- Figyelem: a törlés a `--dir` mappában minden `filament-catalog-` és `uploads-` kezdetű fájlt és mappát mentésnek tekint. Ne tarts ott ilyen nevű saját fájlt.
- Az üzenetek: `Adatbázis mentve:` (a mentés és a forrás útvonalával), `Feltöltések mentve:`, `Régi mentés törölve:`. Hiba esetén `A mentés sikertelen:` és a kilépési kód 1.
- A parancs az adatbázist az appal azonos módon nyitja meg, ezért egy régebbi adatbázison a függő migrációkat is lefuttatja, mielőtt másol (lásd [Frissítés](#frissítés)).

**Visszaállítás:**

```bash
npm run db:restore -- ./backups/filament-catalog-20261203-072139.db --yes
```

- Előbb állítsd le az appot.
- A mentés útvonala kötelező, és `--yes` nélkül a parancs nem csinál semmit: `A visszaállítás felülírja a jelenlegi adatbázist. Megerősítéshez add hozzá: --yes`.
- Ha az útvonal hiányzik, vagy a fájl nincs meg, ugyanaz az üzenet jelenik meg: `Add meg a visszaállítandó mentés útvonalát.`
- A parancs ellenőrzi a fájlt: az `integrity_check` eredménye `ok`, és van benne `material_profiles` tábla. Egyébként `A megadott fájl nem érvényes Filament Catalog mentés` üzenettel áll meg, és semmit nem változtat.
- Ha van jelenlegi adatbázis, mellé `<adatbázis>.before-restore-<idő>` néven biztonsági másolat készül (`<idő>` az epoch ezredmásodpercekben), és megjelenik: `A jelenlegi adatbázis elmentve:`. Ez a másolat csak a fő adatbázisfájl: ha az app leállása után a legutóbbi módosítások még a `-wal` fájlban voltak, azok nincsenek benne, és a parancs a `-wal` és `-shm` fájlokat törli. Ezért visszaállítás előtt készíts egy friss `npm run db:backup` mentést is.
- Ezután a mentés a `DATABASE_URL` által megadott helyre másolódik (`Visszaállítva:`). A feltöltéseket a parancs **nem** állítja vissza: az `uploads-...` mappa tartalmát kézzel másold vissza az `UPLOAD_DIR` mappába.
- A parancs végén ezt írja ki: `Indítsd újra az alkalmazást; a függő migrációk induláskor lefutnak. A feltöltéseket (uploads-*) kézzel másold vissza az UPLOAD_DIR mappába.`

A parancsok üzenetei magyarul íródnak ki.

## Frissítés

A tárolóhelyeket bevezető verzió migrálja az adatbázist (0014-es migráció): egy táblát ad a helyeknek, egyet annak az előzményének, hogy a tekercs hol volt, és egy üres oszlopot a tekercsekhez. A meglévő adatok megmaradnak, a helyszövegek is. A frissítés előtt készíts [mentést](#mentés).

A strukturált megjelenés-, kód- és címkemezőket ([a filament paraméterei](2-features.md#4-a-filament-paramétereinek-kézi-kitöltése)) bevezető verzió migrálja az adatbázist: tizenkét üres oszlopot ad az anyagprofilokhoz, a meglévő adatok megmaradnak. A frissítés előtt készíts [mentést](#mentés). A migráció után nem garantált, hogy a régebbi verzió megnyitja az adatbázist, ezért a mentést tartsd meg, ha vissza akarsz térni.

### Windows-csomag

1. Készíts mentést: [Gyors mentés](#gyors-mentés).
2. Lépj ki a régi appból (Kilépés gomb), vagy futtasd a `stop.bat` fájlt. Ha ezt kihagyod, a `start.bat` az új mappából a még futó régi példányt nyitja meg ([Frissítés után a régi verzió nyílik meg](5-troubleshooting.md#frissítés-után-a-régi-verzió-nyílik-meg)).
3. Töltsd le az új ZIP-et, és csomagold ki egy **új mappába**.
4. Indítsd onnan a `start.bat` fájlt.
5. A régi programmappát törölheted.

Az adataid megmaradnak, mert az adatmappa a programmappán kívül van.

Az új verzió az első induláskor magától lefuttatja a szükséges adatbázis-migrációkat: az indító az első kérésével (`/api/health`) nyitja meg az adatbázist, és ilyenkor a migrációk lefutnak. A meglévő adataid megmaradnak. Régebbi verzióhoz ne térj vissza az átmigrált adatbázissal (lásd [Visszaállítás](#visszaállítás)).

### Forrásból futtatva

1. Állítsd le az appot, és készíts mentést a **régi** kóddal: `npm run db:backup` (lásd [Mentés és visszaállítás parancssorból](#mentés-és-visszaállítás-parancssorból)). Az új kód a mentés előtt migrálná az adatbázist.
2. Töltsd le az új kódot (például `git pull`, vagy `git fetch` és az új verzió kiválasztása).
3. `npm ci` (ha fordítási hibával áll meg, lásd a `--ignore-scripts` megjegyzést a [4-development.md](4-development.md) fájlban).
4. `npm run build`
5. `npm start`

Az `npm run db:migrate` nem kötelező lépés: az app maga lefuttatja a függő migrációkat az első kérésnél, és ugyanezt teszi minden más parancs is, amely megnyitja az adatbázist (például `db:backup`). A `db:migrate` akkor kell, ha az app indítása nélkül akarod a migrációt lefuttatni, mert a keresőindexet is újraépíti, és kiírja az eredményt: `Migráció kész:`.

Az adataid megmaradnak: a `data` mappa nem része a tárolónak, a `git pull` nem érinti.

## Eltávolítás

Előbb lépj ki az alkalmazásból (vagy futtasd a `stop.bat` fájlt), majd töröld a programmappát. Ha az adataidat is törölni szeretnéd, töröld a `%LOCALAPPDATA%\FilamentCatalog` mappát is. Az app nem ír a rendszerbe: nincs regisztrációs bejegyzés, szolgáltatás vagy Start menü-ikon.

Forrásból futtatva töröld a projektmappát: az adatok alapból benne vannak, a `data` mappában.

## Környezeti változók (opcionális)

Az app egyetlen környezeti változó nélkül is elindul: mindegyiknek van működő alapértéke, ezért általában semmit nem kell beállítanod. Csak akkor van rá szükség, ha például az adatbázist vagy a feltöltött dokumentumok mappáját máshová szeretnéd tenni (`DATABASE_URL`, `UPLOAD_DIR`).

| Név | Alapérték | Ki állítja be | Mit csinál |
| --- | --- | --- | --- |
| `DATABASE_URL` | `file:./data/filament-catalog.db` | te (a Windows-indító saját értéket állít be) | Az SQLite adatbázis: `file:<útvonal>`, sima útvonal vagy `:memory:`. A relatív útvonal a munkakönyvtárhoz képest értendő. |
| `UPLOAD_DIR` | `./data/uploads` | te (a Windows-indító saját értéket állít be) | Ide kerülnek a feltöltött dokumentumok. A relatív útvonal a munkakönyvtárhoz képest értendő. |
| `FILAMENT_CATALOG_ALLOW_QUIT` | nincs | a Windows-indító | Csak az `1` érték engedélyezi a `POST /api/quit` végpontot. A Windows-indító állítja be (helyi hálózati módban nem, és törli is a környezetből), máshol hagyd beállítatlanul. |
| `FILAMENT_CATALOG_LAN_URL` | nincs | a Windows-indító | A gép címe a helyi hálózaton, helyi hálózati módban. Ekkor az app figyelmeztető sávot mutat, és mentett alapcím nélkül ez a cím kerül a címkékre. Máshol hagyd beállítatlanul. |
| `FILAMENT_CATALOG_LAN_IP` | nincs | te (az indító olvassa) | Windows-indító, helyi hálózati mód: a címkékre és az üzenetekbe kerülő IPv4-cím (alapérték: a gép saját címe). |
| `FILAMENT_CATALOG_ALLOWED_HOSTS` | nincs | te | Opcionális, vesszővel elválasztott gépnevek (port, séma és helyettesítő karakter nélkül), amelyekre az app a `127.0.0.1`, a `localhost` és a `[::1]` mellett válaszol, például `filament.home,192.168.1.20`. Fordított proxy mögött vagy a gép címén való eléréshez kell; nem bejelentkezés. Az érvénytelen elemet kihagyja, indításkor egy figyelmeztetéssel. |
| `NODE_ENV` | nincs | a Next.js és az indító | A Next.js és az indító állítja be. A `development` bekapcsolja a hiányzó fordítások figyelmeztetéseit. |
| `FILAMENT_CATALOG_DATA_DIR` | nincs | te (az indító olvassa) | Windows-indító: az adatok mappája (alapérték: `%LOCALAPPDATA%\FilamentCatalog`). |
| `FILAMENT_CATALOG_PORT` | nincs | te (az indító olvassa) | Windows-indító: rögzített port, 1024 és 65535 között (alapérték: az első szabad port 3210-től felfelé). Helyi hálózati módban a bekapcsoláskor rögzített port él. |
| `FILAMENT_CATALOG_NO_BROWSER` | nincs | te (az indító olvassa) | Windows-indító: az `1` érték esetén nem nyit böngészőt. |
| `PORT` | nincs | a Windows-indító és a Docker-kép (forrásból te is megadhatod) | Az indító és a Docker-kép (3000) állítja be az általa indított Next.js szervernek. |
| `HOSTNAME` | nincs | a Windows-indító és a Docker-kép | Az indító (a loopback cím, helyi hálózati módban `0.0.0.0`) és a Docker-kép (`0.0.0.0`, a konténer minden címe) állítja be az általa indított Next.js szervernek. |
| `NEXT_TELEMETRY_DISABLED` | nincs | a Windows-indító | Az indító állítja `1`-re. |

A fejlesztői és tesztelő eszközök változói (`E2E_*`, `CI` és hasonlók) nem a futó app beállításai, ezért nincsenek a táblázatban (a `src/config/env.ts` is ezt írja).

Forrásból futtatva másold le a mintafájlt, és a másolatban állítsd be, amit át akarsz írni:

```bash
cp .env.example .env.local
```

Az `.env.local` minden sora ki van kommentezve (alapérték vagy üres érték): a beállítani kívánt sor elejéről töröld a `# ` jelet, és írd át az értéket. A fájlt a Next.js indításkor, a projekt gyökeréből olvassa be (`npm run dev`, `npm run build`, `npm start`), ezért a módosítás az app újraindítása után él. `.env` néven is működik; ha ugyanaz a változó több helyen szerepel, a Next.js sorrendje dönt: a shellben ténylegesen beállított érték, majd `.env.<mód>.local` (`<mód>` fejlesztői módban `development`, egyébként `production`), `.env.local`, `.env.<mód>`, `.env`. Ezek a fájlok a `.gitignore` miatt nem kerülnek a tárolóba, az `.env.example` viszont igen. Az `npm run db:migrate`, `db:seed`, `db:backup` és `db:restore` a projekt gyökerének `.env` fájlját olvassa be (ha van), de nem olvassa az `.env.local`-t és a módfájlokat; a shellben beállított érték itt is elsőbbséget élvez. Ha az `.env.local`-ba írtad a beállítást, ezeknél a parancsoknál add meg a shellben (például bash alatt `DATABASE_URL=file:./data/masik.db npm run db:backup`), vagy tedd az `.env` fájlba.

A változók listájának egyetlen forrása a `src/config/env.ts` (név, alapérték, leírás); az `.env.example` ennek tükre, és a `tests/config-env.test.ts` teszt tartja szinkronban a kettőt (a teszt azt is ellenőrzi, hogy a forráskód nem használ a listán kívüli változót, az indító pedig a listán kívüli `FILAMENT_CATALOG_*` nevet). Új változót mindkét helyen fel kell venni.

A Windows-csomag indítója nem olvas `.env` fájlt, és a csomagba ilyen nem is kerül. A saját változóit maga állítja be (`NODE_ENV`, `HOSTNAME`, `PORT`, `DATABASE_URL`, `UPLOAD_DIR`, `NEXT_TELEMETRY_DISABLED`), ezeket kívülről nem lehet felülírni; háttérben futva a `FILAMENT_CATALOG_ALLOW_QUIT` értékét is beállítja. Helyi hálózati módban beállítja a `FILAMENT_CATALOG_LAN_URL` értékét, a `FILAMENT_CATALOG_ALLOWED_HOSTS` listájához hozzáfűzi a gép privát címeit és nevét, a `FILAMENT_CATALOG_ALLOW_QUIT` változót pedig törli. Az adatmappát a `FILAMENT_CATALOG_DATA_DIR` adja meg. Az app-specifikus változók közül az indító csak négyet olvas a környezetből: `FILAMENT_CATALOG_DATA_DIR` (az adatmappa), `FILAMENT_CATALOG_PORT` (fix port, 1024 és 65535 között), `FILAMENT_CATALOG_NO_BROWSER` (`1` esetén nem nyit böngészőt) és `FILAMENT_CATALOG_LAN_IP` (a hirdetett cím helyi hálózati módban). Minden más változót, amely az indító indulásakor létezik a környezetben, változatlanul továbbad az appnak, kivéve azokat, amelyeket az indító maga állít (fent felsorolva). A katalógus-keresést nem környezeti változóállítja: a címét és a kapcsolóját a Beállítások oldalon adod meg (lásd [A katalógus-keresés és az internet](#a-katalógus-keresés-és-az-internet)). Az operációs rendszer saját változóit (`LOCALAPPDATA`, `SystemRoot`, `ComSpec`) az alapértelmezett adatmappa meghatározásához és a böngésző megnyitásához használja.

**Időzóna.** A „ma” (az űrlapok alapértelmezett dátuma, a használat vagy a szárítás dátuma, az export fájlnevének dátuma) a szerver helyi naptári napja. Állítsd be a `TZ`-t, például `TZ=Europe/Budapest`, ott, ahol az app fut; a Docker-példa már beállítja. A böngésző órája nem változtatja.

## Port és állapotellenőrzés

Forrásból futtatva az `npm start` és az `npm run dev` alapból a **3000-es** porton figyel, a `127.0.0.1` címen. A portot a `PORT` változóval vagy a `-p` kapcsolóval változtathatod: `PORT=3100 npm start` vagy `npm start -- -p 3100`. A címet nem lehet megváltoztatni: a szkript `-H 127.0.0.1` kapcsolója erősebb a `HOSTNAME` változónál. Foglalt portnál nincs tartalék: a szerver ezzel áll meg: `Error: listen EADDRINUSE: address already in use 127.0.0.1:<port>`. Az `npm start` kiírja, hogy `"next start" does not work with "output: standalone" configuration`, de forrásból az app ennek ellenére kiszolgál.

A Windows-csomag a 3210-es portról indul felfelé, ennek leírása a hibaelhárításban van: [Foglalt port](5-troubleshooting.md#foglalt-port).

`GET /api/health` megmutatja, hogy az adatbázis megnyílik-e:

```bash
curl -i http://127.0.0.1:3000/api/health
```

- `200`, törzs: `{"status":"ok","db":"ok"}`, és `Cache-Control: no-store` fejléc.
- `503`, törzs: `{"status":"error","db":"unavailable"}`, ha az adatbázis nem nyitható meg (például a mappa nem írható). Ennél a válasznál nincs `Cache-Control` fejléc. A hiba megszűnése után az app újraindítás nélkül is újra `200`-at ad.

A `GET /api/quit` megmondja, hogy a leállító végpont be van-e kapcsolva (`{"enabled":false}`); a `POST /api/quit` csak a `FILAMENT_CATALOG_ALLOW_QUIT=1` beállítással működik, egyébként `403` a válasz.

## Naplók

Forrásból futtatva az app a terminálba ír, két csatornán: a Next.js saját sorai (az induló szalag, `Ready in ...`) a standard kimenetre mennek, az app saját naplósorai pedig a hibakimenetre (stderr). Az app csak akkor naplóz, ha valami elromlik vagy elutasít valamit; az `npm start` kérésenként nem ír sort. Egy sor egy JSON-objektum, a kulcsok sorrendje `level`, `event`, `ts`, majd a mezők:

```
{"level":"warn","event":"health.db_unavailable","ts":"2026-12-03T07:25:39.001Z","err":"Error: EACCES: permission denied, mkdir '<útvonal>'"}
```

Az `npm run dev` ugyanezt olvashatóan írja ki: `[warn] health.db_unavailable err=...`, és a kéréseket is sorolja. A naplósorok a `src/lib/log.ts` fájlon át készülnek; az `event` neve rövid, állandó azonosító (például `health.db_unavailable`, `backup.failed`).

A Windows-csomagban az app kimenete a `launcher.log` fájlba kerül: [A launcher.log](5-troubleshooting.md#a-launcherlog).

A Windows-csomag összeállítását és futtatását a [4-development.md](4-development.md) és a [6-release.md](6-release.md) írja le.

## Futtatás Dockerben

A tárolóban van `Dockerfile`, ezért az app konténerben is futtatható. A kép egy Linux-kép (`node:22-bookworm-slim`), és ugyanazt az önálló (standalone) buildet futtatja, mint a Windows-csomag. Kész képet nem teszünk közzé: azon a gépen építed fel, amelyiken fut, a tároló egy klónjából, és a frissítés is így történik.

### Építés és indítás

Docker Compose-zal (a szokásos út), a klón mappájában:

```bash
cp docker-compose.example.yml docker-compose.yml
mkdir -p data
sudo chown 1000:1000 data
docker compose up -d --build
```

Az app ezután a `http://127.0.0.1:3210` címen érhető el. A `docker-compose.yml` a tiéd: a git figyelmen kívül hagyja, ezért a frissítés nem nyúl hozzá. Compose nélkül:

```bash
docker build -t filament-catalog .
docker run -d --name filament-catalog -p 127.0.0.1:3210:3000 -v filament-data:/data filament-catalog
```

Az első indítás létrehozza az adatbázist a `/data` mappában, és lefuttatja a migrációkat, mint máshol is. A kép beállítja a `NODE_ENV=production`, `HOSTNAME=0.0.0.0`, `PORT=3000`, `NEXT_TELEMETRY_DISABLED=1`, `DATABASE_URL=file:/data/filament-catalog.db` és `UPLOAD_DIR=/data/uploads` változókat. A `FILAMENT_CATALOG_ALLOW_QUIT` nincs beállítva, ezért a `POST /api/quit` kikapcsolva marad (lásd [Port és állapotellenőrzés](#port-és-állapotellenőrzés)). A konténerben a folyamat a `node` felhasználóként (uid 1000) fut, nem rootként.

### Az adatmappa

Minden, amit az app tárol, a konténer `/data` mappájában van: az adatbázis (`filament-catalog.db`, futás közben a `filament-catalog.db-wal` és a `filament-catalog.db-shm` is), és az `uploads` mappa. A compose-példában ez a compose-fájl melletti `data` mappa.

Az ide csatolt gazdagép-mappa megtartja a saját tulajdonosát, és írhatónak kell lennie az 1000-es uid számára, ez a konténer felhasználója. Ha nem az, az app nem tudja megnyitni az adatbázist: a `GET /api/health` `503`-at ad, és a konténer `unhealthy` lesz. A megoldás: `sudo chown 1000:1000 data`. A mappát előbb hozd létre te: ha a Docker hozza létre, a root tulajdona lesz. A névvel ellátott kötet (`-v filament-data:/data`) a képből kapja a megfelelő tulajdonost, ilyen lépés nem kell hozzá.

### Beállítások

A beállítások a compose-fájl `environment:` részébe kerülnek (vagy `-e NAME=érték` a `docker run` parancsnál). A változókat a [Környezeti változók](#környezeti-változók-opcionális) táblázata sorolja fel; a fent megnevezetteket a kép már beállítja. A `DATABASE_URL` és az `UPLOAD_DIR` maradjon a `/data` alatt (vagy egy másik csatolt mappában): ami a konténerben máshová íródik, az a konténer cseréjekor elvész, a frissítés pedig lecseréli a konténert. Az app a konténerben mindig a 3000-es porton figyel; a port, amelyen eléred, a compose-fájl `ports:` részének bal oldali száma. A konténernek az internetre csak a [katalógus-keresés](#a-katalógus-keresés-és-az-internet) miatt van szüksége; a Beállítások oldalon a **Katalógus keresése** kikapcsolása megszünteti.

### Elérés címmel vagy névvel

Az app minden kérés `Host` fejlécét ellenőrzi, és `403`-mal válaszol (`Forbidden: this app only answers on 127.0.0.1 / localhost.`) az általa nem ismert névre. Ez a DNS rebinding elleni védelem: egy weboldal, amely a saját tartománynevét a te gépedre irányítja, különben a böngésződön keresztül elérhetné az appot. Az app a `127.0.0.1`, a `localhost` és a `[::1]` nevet ismeri, a portot figyelmen kívül hagyja. A helyi hálózaton a gép címén (`http://192.168.1.20:3210`) vagy egy fordított proxy mögött (`http://filament.home`) érkező kérés más nevet visel, ezért a port közzététele (`"3210:3000"`) nem elég: ezt a nevet is fel kell venni.

A neveket a `FILAMENT_CATALOG_ALLOWED_HOSTS` változóba írd, vesszővel elválasztva, a compose-fájl `environment:` részébe (vagy `-e FILAMENT_CATALOG_ALLOWED_HOSTS=filament.home,192.168.1.20` a `docker run` parancsnál):

- Csak a gépnevet írd: port, `http://` és útvonal nélkül. Az IPv6-cím szögletes zárójelben áll (`[fd00::1]`).
- Az illesztés pontos, a kis- és nagybetű nem számít. Nincs helyettesítő karakter és nincs utótag-illesztés: a `filament.home` nem engedi be az `evil.filament.home` vagy a `filament.home.evil.example` nevet.
- A három helyi név mindig érvényes marad, a lista csak bővít. Beállítás nélkül vagy üresen az app pontosan úgy válaszol, mint eddig.
- Az az elem, amely nem sima gépnév (`/`, `*`, `:`, `@` vagy szóköz van benne), kimarad, és az app indításkor egy figyelmeztető sort ír róla (az elemmel) a konténer naplójába (`docker compose logs`); az app tovább fut.
- Az értéket az app a kérés megérkezésekor olvassa, tehát az számít, amellyel a konténer elindult: a compose-fájlban írd át, és futtasd újra a `docker compose up -d` parancsot, hogy a konténer újra létrejöjjön.

A lista nem bejelentkezés. Aki egy felvett néven eléri az appot, továbbra is mindent olvashat, módosíthat és törölhet (lásd [Biztonság](#biztonság)). A fordított proxynak a kérés `Host` fejlécét változatlanul kell továbbadnia (nginx-ben `proxy_set_header Host $http_host;`): egy űrlap mentésekor az app azt ellenőrzi, hogy a böngésző `Origin` fejléce egyezik a látott `Host` fejléccel, és a `Host`-ot átíró proxy mellett minden mentés elbukik.

### Címkék beolvasása telefonnal

A címke QR-kódja (lásd [Címkék](2-features.md#címkék)) az app egyik oldalát nyitja meg, ezért a telefonnak el kell érnie az appot:

- Tedd közzé a portot a helyi hálózaton, és vedd fel a telefon által használt nevet vagy címet a `FILAMENT_CATALOG_ALLOWED_HOSTS` változóba a fentiek szerint; a lista nélkül a telefon `403`-at kap.
- Ugyanezt a címet add meg a címkék alapcímeként a **Beállítások** oldalon.
- **Nincs bejelentkezés: aki a hálózaton eléri az appot, olvashatja, módosíthatja és törölheti a készletedet, és letöltheti a mentést.** Csak megbízható hálózaton tedd ezt (lásd [Biztonság](#biztonság)).

A Windows-csomagban mindezt a [helyi hálózati mód](1-install.md#helyi-hálózati-mód-elérés-telefonról) (`lan-on.bat`) állítja be; anélkül az app csak a saját gépen figyel, és telefonról nem érhető el.

### Állapotellenőrzés

A képnek van állapotellenőrzése: a Node 10 másodpercenként lekéri a `GET /api/health` útvonalat (lásd [Port és állapotellenőrzés](#port-és-állapotellenőrzés)), és a `docker ps` `(healthy)` vagy `(unhealthy)` jelzést mutat. Csak az állapot: `docker inspect --format '{{.State.Health.Status}}' <konténer>`. Az app a [Naplók](#naplók) alatt leírt naplósorokat a konténer naplójába írja: `docker compose logs --tail 50`.

### Frissítés

A `scripts/docker-update.sh` kézzel frissíti a konténert. A compose-fájl mappájából futtasd (ha az a klón mappája, mint fent, egyszerűen `scripts/docker-update.sh`). Csak a `bash`, a `git` és a `docker compose` kell hozzá. Ebben a sorrendben:

1. lefuttatja a `git pull --ff-only` parancsot a klónban; ha nincs újdonság, kiírja: `Already up to date`, és megáll (kilépési kód 0), kivéve ha megadtad a `--force` kapcsolót (a be nem fejezett frissítést, például egy sikertelen build után, újra megpróbálja, akkor is, ha a gitben nincs újdonság);
2. felépíti az új képet, **miközben a régi konténer fut tovább**; a sikertelen építés nem nyúl a régi konténerhez, és a szkript nem nulla kilépési kóddal ér véget;
3. leállítja a konténert, az adatbázis fájljait (`filament-catalog.db`, `-wal` és `-shm`, amelyek léteznek) átmásolja a `data/backups/pre-update-<dátum>-<idő>/` mappába, és a legfrissebb 5 ilyen pillanatképet tartja meg;
4. lefuttatja a `docker compose up -d` parancsot;
5. legfeljebb 120 másodpercig vár, hogy a konténer egészséges legyen. Ha nem lesz az, a szkript kiírja a konténernapló végét és a pillanatkép útvonalát, és nem nulla kilépési kóddal ér véget.

Magától soha nem megy vissza: az új verzió migrációi csak előre mennek, és egy migráció után nem garantált, hogy az app régebbi verziója megnyitja az adatbázist. A visszalépés a te döntésed. A visszalépés útja, a sikertelen frissítés pillanatképével (a `git checkout main` később visszaviszi a klónt a legfrissebb kódra):

```bash
docker compose stop
git checkout <a régebbi commit>
rm -f data/filament-catalog.db data/filament-catalog.db-wal data/filament-catalog.db-shm
cp data/backups/pre-update-<dátum>-<idő>/* data/
docker compose up -d --build
```

A másolás előtt töröld a három mostani fájlt: az újabb verzió `-wal` fájlja egy régebbi `.db` mellett eltérés. A beállítások mind opcionális környezeti változók: `REPO_DIR` (a klón; alapérték: a szkript fölötti mappa), `COMPOSE_DIR` (a compose-fájl mappája; alapérték: az aktuális mappa), `DATA_DIR` (alapérték: benne a `data`), `DB_FILE` (alapérték: `filament-catalog.db`), `SERVICE` (a compose-fájl egy szolgáltatása), `KEEP` (hány pillanatképet tartson meg; alapérték 5), `HEALTH_TIMEOUT` (másodperc; alapérték 120). Egyszerre csak egy frissítés fut: a második üzenettel megáll, amíg az első fut. A konténer ír az adatmappába, ezért a szkript nem hisz el mindent, amit ott talál: a `backups` mappa vagy egy adatbázisfájl helyén álló szimbolikus link megállítja a frissítést (a régi konténer újraindul) ahelyett, hogy követné.

### Ütemezett frissítés (opcionális)

A tárolóban semmi nem ütemezi a frissítést, és az app magától sem frissül. Ha rendszeres frissítést szeretnél, hívd a szkriptet cronból vagy systemd időzítőből. Előbb gondold át: a felügyelet nélküli frissítés éjjel váltja a futó verziót, és ha az új verzió nem lesz egészséges, az app addig áll, amíg meg nem nézed, mert semmi nem áll vissza magától. Az alábbi útvonalak példák.

```
# crontab -e: minden vasárnap 04:30
30 4 * * 0 cd /srv/filament && ./filament-catalog-local/scripts/docker-update.sh >> update.log 2>&1
```

```ini
# /etc/systemd/system/filament-update.service
[Service]
Type=oneshot
WorkingDirectory=/srv/filament
ExecStart=/srv/filament/filament-catalog-local/scripts/docker-update.sh

# /etc/systemd/system/filament-update.timer
[Timer]
OnCalendar=Sun 04:30
Persistent=true
[Install]
WantedBy=timers.target
```

### A konténer adatainak mentése

A mentés ugyanaz, mint máshol ([Mentés](#mentés)), konténerben ezekkel az utakkal:

- Az adatbázis konzisztens másolata, futó app mellett: `curl -o filament-backup.db http://127.0.0.1:3210/api/backup`. A feltöltött dokumentumokat nem tartalmazza: a `data/uploads` mappát másold külön.
- A teljes `data` mappa, a konténer leállítva másolva.
- Ha a gazdagépen van `sqlite3`: a `sqlite3 data/filament-catalog.db ".backup 'filament-copy.db'"` is konzisztens másolatot készít.

A `filament-catalog.db` fájl önmagában nem mentés: a legutóbbi változások még a `-wal` fájlban lehetnek. Másold mindhárom fájlt, vagy használd a fenti utak egyikét. Az `npm run db:backup` nincs a képben, amely csak a felépített appot tartalmazza. A frissítő szkript minden frissítés előtt maga is pillanatképet készít, lásd fent.

### Biztonság

Az appnak nincs bejelentkezése: aki eléri a portját, mindent olvashat, módosíthat és törölhet. Ezért a compose-példa a portot a `127.0.0.1` címen teszi közzé, így csak maga a gép éri el. A helyi hálózatról való eléréshez írd a `ports:` részbe, hogy `"3210:3000"` (vagy `"<a gép címe>:3210:3000"`), vedd fel a használt címet vagy nevet a `FILAMENT_CATALOG_ALLOWED_HOSTS` változóba (lásd [Elérés címmel vagy névvel](#elérés-címmel-vagy-névvel)), és ezt csak megbízható hálózaton tedd, vagy olyan fordított proxy vagy VPN mögött, amely megkérdezi, ki hívja. Ne tedd ki az appot az internetre. A `FILAMENT_CATALOG_ALLOW_QUIT` maradjon beállítatlan.

Az app csak az általa ismert gépnevekre válaszol (`127.0.0.1`, `localhost`, `[::1]`, és amelyeket a `FILAMENT_CATALOG_ALLOWED_HOSTS` változóban felsorolsz), ez a DNS rebinding elleni védelem. Egy név felvétele azt jelenti, hogy az ilyen `Host` fejlécű kérés bejön; nem bejelentkezés. Lásd [Elérés címmel vagy névvel](#elérés-címmel-vagy-névvel).

A Windows-csomag [helyi hálózati módjában](1-install.md#helyi-hálózati-mód-elérés-telefonról) a határ a figyelő cím (`0.0.0.0`) és a tűzfal-szabály, nem a gépnevek listája: a hálózaton lévő kliens bármilyen `Host` fejlécet küldhet. A forgalom **titkosítatlan HTTP**. Amit a hálózaton bárki megtehet:

| Felület | Mit tehet |
| --- | --- |
| Web | mindent olvas (vásárlások, árak, eladók is), megnyitja a feltöltött dokumentumokat |
| Mentés, export | letölti a teljes adatbázist és az exportokat |
| Írás, törlés | bármit módosít vagy töröl; fájlt tölt fel, importál |
| Beállítások | átírja a katalógus címét és a címkék alapcímét (a később nyomtatott QR idegen oldalra mutathat) |
| REST, MCP | alapból ki; a webről bekapcsolhatja, saját tokent készíthet, a tieidet visszavonhatja |
| Leállítás | nem: ebben a módban a `POST /api/quit` le van tiltva |
