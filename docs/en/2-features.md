# User guide

A quick overview of the left-hand menu: **Dashboard**, **Catalog**, **Prints**, **Purchases**, **Costs**, **Compare**, **Tuttirial**, **Equipment**, **Data**. The language switcher and the **PRO** button are in the top-right corner.

## The menu and the keyboard shortcuts

### The left-hand menu

On a wide screen the menu is on the left. It has eleven items; in the first column of the table below, the label is exactly as the app shows it.

| Menu item | What it is for | Where it is described |
| --- | --- | --- |
| Dashboard | A snapshot of your stock | [The Dashboard](#the-dashboard) |
| Catalog | Your filaments, with search, filters and three views | [8. Catalog views and filters](#8-catalog-views-and-filters) |
| Locations | The tree of storage places, and which spool is where | [15. Storage places](#15-storage-places) |
| Prints | Every print with the filament you logged for it, with search, a failed filter and sorting | [The print list](#the-print-list) |
| Purchases | Your recorded purchases, and the form for a new one | [3. Add a new purchase](#3-add-a-new-purchase) |
| Costs | The material cost of your prints, by month, material, filament and print | [The costs page](#the-costs-page) |
| Compare | Up to six materials side by side | [7. Compare](#7-compare) |
| Tuttirial | The built-in filament knowledge base | [6. Using the Tuttirial and searching](#6-using-the-tuttirial-and-searching) |
| Equipment | Your printer and dryer details | [2. Set up your equipment](#2-set-up-your-equipment) |
| Data | Export, import, backup and the change log | [9. Data management: export, import, backup](#9-data-management-export-import-backup) |
| Settings | The interface language, the system currency, the low-stock limit, the catalogue search and the access of AI agents | [1. First start and language](#1-first-start-and-language) |

Above the menu there is a search box: type a word and press Enter, and the **Catalog** opens with the results. At the bottom of the menu, the **+ New filament** and **+ New purchase** buttons start a new filament or a new purchase. On a narrow screen the menu is at the top of the page, as a row of small buttons.

### Keyboard shortcuts

The shortcuts are for a physical keyboard. They work with lowercase letters, without Ctrl, Alt or Meta, and they do nothing while the cursor is in an input field, a text area or a drop-down list.

| Keys | What happens |
| --- | --- |
| `/` | The cursor goes to the search box, and its content is selected |
| `n` | Opens the new filament form |
| `g`, then `d` | Opens the Dashboard |
| `g`, then `k` | Opens the Catalog |
| `g`, then `h` | Opens the Locations page |
| `g`, then `n` | Opens the Prints page |
| `g`, then `v` | Opens the Purchases page |
| `g`, then `o` | Opens the Compare page |
| `g`, then `t` | Opens the Tuttirial |
| `g`, then `e` | Opens the Equipment page |
| `g`, then `a` | Opens the Data page |
| `g`, then `s` | Opens the Settings page |

After `g`, the second key is read if you press it within 900 ms. A lowercase letter that is not in the table cancels the sequence and does nothing. `n` on its own still opens the new filament form; only after `g` it opens the Prints page.

### The print list

**Prints** lists every print you logged as a use of filament on a spool. One row is one print: its date, its name, the filament used (the grams you logged for it, with the unit), the codes of the spools it drew from (each code opens its spool in the stock section of its filament; three are shown, the rest as "+N", which opens the print), and its note. A print with no name shows as *Unnamed print*; its name is empty because the use was logged without one.

The search box matches part of a print name, ignoring upper and lower case and accents. The **Prints** filter shows all prints, only the successful ones or only the failed ones. **Project**, **Printer**, **Filament** and **Colour** keep the prints of that project, printer, filament or colour. The other filters narrow the list further: **Printed from** and **Printed to** give a date range (both ends included, on the print's latest date), and **Material**, **Maker** and **Spool** keep the prints that have a logged use on a spool of that material, maker or spool. **Clear filters** removes them all. The sort is by latest date first (the default), by name, or by the most grams logged. The totals line counts the prints, the grams and the failed ones of the list you see, and the list shows 50 prints per page.

To merge prints, tick the ones to combine and pick the one to keep with its radio button, then press **Merge the ticked prints**. The events of the ticked prints move into the kept one, and the others disappear from the list; the totals do not change. The kept print keeps its failed flag. No waste gets lost: a successful kept print takes the sum of what all of them wasted, with all grams of a failed one; a failed kept print is waste in full, a ticked successful print included, and keeps its own failure reason or, without one, the first a ticked print has. If it has no name, it takes the first ticked name, and the notes of the ticked prints are added below its note. If the joined note would be longer than 2000 characters, the merge is refused and nothing changes; shorten one of the notes first.

The list shows 25 prints per page; the page size is in the link (10, 25 or 50), and the pages move with **Previous** and **Next**. The merge works on the prints ticked on the page you see, and the header tick selects every print of that page, so show 50 to merge more at once.

To change a print's name, note, failed flag, waste or failure reason, click its name in the list. Its page has those fields and a **Save** button. The grams and spools are not edited there: they come from the logged events.

**Waste and failure reason.** A print can record what went to waste. For a successful print, **Of which waste (g)** is a part of the grams used (purge tower, purging, supports, one spoiled piece on the plate), not on top of them; it lies between 0 and the grams of the print, and an empty field means no waste is recorded. A failed print is waste in full, so it takes no figure; it takes a **Failure reason** instead (optional, one, the main one): adhesion, spaghetti, layer shift, clog or under-extrusion, filament tangled, broke or ran out, quality, model or slicing error, stopped by hand (only when nothing else fits), printer fault or power cut, or other. The list shows the reason next to the failed mark. Ticking or unticking **Failed print** clears the field that no longer applies. Enter as used grams what was actually used up, not the slicer's planned figure: a print that stopped halfway used less. Waste changes neither the stock, the stock value, the forecast nor the stored cost of a print, because its grams are already taken off and priced. Failed prints logged before this count as waste in full, with no reason given. If the grams of a print shrink later (an event is corrected or deleted), the entered waste stays as it is.

**Project.** A print can belong to a project: a short free text of at most 200 characters, for example the thing you are building. The field is on **New print**, on the “I used some” form and on the print's page; the projects already in use are offered as you type, and the list shows the project under the name. Upper and lower case, accents and spaces at the two ends do not make two projects, and the newest print's spelling is shown. To set it on several prints at once, tick them on the list (one is enough), type it into **Project of the ticked prints** and press **Set project**; **Clear project** removes it from the ticked prints. Merging prints keeps the project of the kept print; if it has none, it takes the first one a merged print has, and a different project of a merged print is dropped. The JSON export carries the project.

To log one print that used several spools, press **New print** on the list. Give its name, date and note, then one line per spool with the grams used on it; **+ line** adds a row. The form asks for the waste of a successful print (of all lines together), or, with **Failed print** ticked, for the failure reason. All the lines are saved together: if one of them is refused, for example because its date is earlier than a later event on that spool, nothing is saved.

The grams are the amounts you logged, as you typed them. With the **Spool** filter set, the grams column still adds up the whole print, every spool it drew from, not only the filtered one. A print is not limited by what the spool still holds: the spool's remaining weight stops at zero, but the print keeps the grams you entered.

A print can also name the printer it was made on. The **Printer** column of the list shows it. With one printer in Equipment the printer is set on its own; with two or more, **New print** and the print's page offer a choice. The prints you logged before this are given the printer when you have exactly one printer; with none or several they stay without one. Merging prints gives an empty target the first printer a merged print names. The export names the printer of a print, not its id: an import keeps the printer when this database has a printer of that name (the first one, if there are two of the same name), and otherwise the print comes back without one. The printers themselves come back with the printers in the file.

A print's material cost is calculated when the print is recorded, and stored with it. Each spool it drew from counts its used grams against the spool's initial weight, at the spool's price per spool (its unit price, with the shipping and the discount shared out over the purchase, as on the Purchases page), at the price in force that day. A later edit of the purchase or the spool does not change the cost of a print already recorded. A print recorded before its spool had a price or an initial weight shows unknown, and takes the price when the spool gets one. Editing a print's grams scales its stored cost in proportion, at the per-gram price it was recorded at. To price a print at today's prices (for instance after a mistyped purchase price is corrected), the print page has the “Recalculate from today's prices” button: it shows the old and the new cost line by line, and overwrites the stored cost only when you approve it, with one audit line. It cannot make a known cost unknown: when the spools' currencies differ, the action is refused. The cost is shown when every part is known: each spool was bought in the system, has an initial weight and a unit price, and the spools are in the same currency. Otherwise the list and the print's page show it as unknown; there is no partial sum.

### The costs page

**Costs** shows what the prints used and what they cost. It opens on the last twelve months; the **Period** filter sets three, six or twelve months, all time, or two dates. The filters **Material**, **Maker**, **Filament**, **Colour**, **Printer** and **Prints** (all, successful only, failed only) narrow every section at once, and the address of the page holds them, so a filtered view can be bookmarked.

At the top, the summary shows the material cost, the grams used, the cost per gram, the number of prints, the average and the median cost of a print, and how many prints have no stored cost. A note under it says how much of the grams has a known cost. A print without a stored cost is not in the cost sums, but its grams are in the gram totals, and the note counts them. The cost is the one recorded when the print was logged: a later change of a purchase does not change it. To update a print's cost on purpose, use **Recalculate from today's prices** on the print's page.

**By month** draws a column per month, split by material family; the **Grams** switch draws the grams instead. The table under the chart gives the same numbers. A click on a month name shows that month's prints. **By material** and **By colour and filament** list the material families and the ten filaments with the highest cost; a click on a material opens the print list for the same dates, and a click on a filament opens its page. **By print** shows the average, the median and the failed prints, and the ten most expensive prints.

The **Monthly** and **Yearly** switch, shown on **By month** and on **Spend**, turns both into years: one column and one row per year, **By year** instead of **By month**. The one choice drives both sections and stays in the address of the page. A year holds only what the filters show, so a year that the period or the dates cut, and the year that is not over, is marked **partial**. Prints are counted per year: a print with use in two months counts once in its year, so the print counts of the months do not add up to the year's, while the grams, the cost and the waste do. A click on a year opens that year month by month, with its dates in the **From** and **To** boxes. The other sections are not switched.

**By maker**, between the material and the colour sections, lists every maker with its grams, cost, cost per gram, prints, prints with an unknown cost and share of the total cost, the largest cost first. A print with spools of two makers counts under both, so the print counts can add up to more than the total, while the grams and the cost add up to it. A maker with no known cost shows a dash, not zero. A click on a maker shows this page filtered to that maker, with the other filters kept.

**Projects and models** adds up the prints of a project; a print without a project counts under its name, and the mark beside a line says which of the two it is. Each line shows the prints, grams, cost, prints with an unknown cost, failed prints and the first and last date; the twenty largest are listed and the rest is one line. A click on a line opens the print list with exactly those prints, under the same filters. There the filters work on the logged uses, as on this page, while a row's grams, cost and date are those of the whole print, so they can differ from the line; **Show all prints** leaves this view.

**Waste**, at the end of the print sections, shows the grams that did not become a finished part and what they cost: all of a failed print, and of a successful one the grams you entered as waste. The cost of the waste is the same share of the print's stored cost, so it is never below the cost of the failed prints. The table below lists the failed prints by failure reason (those with no reason come last), and one line under it gives the waste of the successful prints, which have no reason: the two add up to the tiles. The monthly table has an **Of which waste** column. A print with an unknown cost counts in the grams, and its number is shown beside the cost. The period and the filters apply as everywhere on the page.

**Stock and supply** shows what the spools on the shelf are worth and how long they last at the present pace. It does not depend on the period: of the filters, only **Material** applies. The one exception is **Value over time**, described below, which shows the months of the period. The tiles give the stock value, the active spools (and for how many of them the value is known) and the grams on the shelf; the part of the value that rests on an estimated remainder is marked. The table lists each material with its spools, grams, value and months of supply, and its last row is every active spool. A dash means unknown, not zero: a spool with no price, or with an unknown remainder, is counted apart in a note and is not in the value. A spool bought in another currency is not converted and is not in the value, and a discarded spool's remaining value is a loss shown on its own line, not in the stock value. **Discarded spools by month** cuts that loss by the month the spool was set to discarded, over all time; a spool set to discarded without a status event (by an edit or an import) is under *no date*. An edit leaves no event, so a spool that a status event discarded and that was then reopened and discarded again by edits stays in the month of that event. The loss is worked out at the purchase price as it is today, so editing a purchase changes past months too. It is not added to the waste of the prints: the waste is what the prints used, the loss is what was left on a spool you threw away. **Use not tied to a print** lists the grams that left a spool but belong to no print (the initial weight, minus the prints, minus the weighed remainder): cleaning, drying loss, a measuring error or lost material. Only a spool with a weighed remainder can be worked out, and a result below zero means the data does not add up: it is listed with a warning. The price table gives the lowest, the latest and the weighted average price per gram of each filament, with how many of its spools have a price; a click opens the filament. **Value over time** shows what the shelf was worth and how many grams it held at the end of each month of the page's period; with the **Yearly** switch, a year shows the value and the grams at its end, or at the last month of the period, and says which month that is (both are levels, so the months are not added up). The chart shows the value; the table has both. The app does not store past values: it counts them back from the events of the spools. A spool is on the shelf from its purchase month (without a purchase date: the month it was received), or from its first event if that is earlier, and it is valued at its purchase price as it is today. So the past can change: an edited purchase, an edited or deleted event or a deleted spool changes earlier months too. A spool that was part-used before you entered it here shows its full weight in the early months. Left out of the whole history, and counted under the table: a spool with neither a purchase nor a receipt date, and one whose events do not give what is stored for it (for example a spool entered or changed by hand). A spool with no price or weight, and one bought in another currency, is left out of the value only: its grams are counted where known, and it is counted under the table too. To bring such a spool in, record on it what its events miss: the grams with a measurement (a status event does not record grams), and a status set by hand, for example empty or discarded, with a status event.

**Forecast** estimates the next three months from the present pace: the average of the last three complete months, with the average of the last six as the other end of the band. It shows three scenarios (low, expected, cautious) in grams and in the cost of replacing the use, rounded, and the assumptions beside them. It needs three complete months of use; until then it says so and shows no number. The running month is shown on its own line and is in no average. A material with no purchase has no replacement price, so its cost is a dash and the total cost is unknown; a line under the table then gives what the materials with a known price cost on their own, as a floor. It is an estimate from the present pace, not a purchase advice.

The page only reads. To see the prints without a stored cost, tick **Unknown cost only** on the print list.

### Spend

**Spend** is what the orders cost, by the month of purchase. It is its own section and colour: it is not mixed with the cost of use. The chart and the table run over the same months as **By month**; a month with no order is a known zero. The orders with no date are a separate row, and the months and that row add up to the total. With **Yearly** the rows are years, each the sum of its months in the window; the spend is cut by whole months, so a year is **partial** here when a month of it is left out, or when it is not over.

An order with no entered total is priced by its lines. An order whose value is unknown (a line without a price, and no total) is named under the table and kept out of the spend, with a link to the Purchases page. Shipping and discount are shown beside the spend, not added to the cost of use.

**Purchase price per kg** shows the price of each material by month, with the lines it rests on. Compare the prices only within one material. **Purchase vs usage price** sets what the material cost to buy in the period against what the used grams cost; the gap can come from a price change, and also from a different mix of products bought and used.

On the start page, the **Spend** card shows this month so far. The change is set against the whole previous month and the label says so; the percentage appears only when both months are complete.

### Suppliers

**Suppliers** shows where you bought from, compared side by side, for the period the page's filters set. There is no combined score: the figures sit next to each other, the decision is yours. The sellers table lists ranked sellers (those with enough orders) by spend, a "Few orders" group below them for the rest, and a row for orders with no seller entered, kept separate and never ranked. Each row has the orders, the spend (shown as "at least" when some orders have an unknown value), its share of the known spend (a dash when the spend is unknown), the price per kg over all materials (informational: it mixes whatever was bought), the shipping and discount ratios, the share of discounted orders, and the mean delivery time, each figure with the coverage behind it. An order in another currency, a demo order, or an order with no date inside a set period is left out and counted in a note.

**Price per kg, by material** compares the price only where two or more named sellers delivered the same material family; the cheapest ranked cell is marked with the word itself, never by colour alone, and an unranked seller's cell is labelled and never the cheapest. A material with only one seller is not shown: it is no comparison.

### The Dashboard

The **Dashboard** is the start page. At the top, five tiles show **Total spools**, **In stock**, **Sealed**, **Open spools** and **Material profiles**; each tile opens the matching view of the catalog. Below them you find **Stock by material type** (measured, estimated and nominal amounts are shown separately), **Running low**, **Open spools** and **Recent purchases**. The **all →** link of a list opens the full list.

On the **Open spools** tiles the place of a spool is shown in one line, next to its material and stock: the innermost level is always whole, the parents are shortened. Clicking the place opens its page among the storage places; the rest of the tile opens the spool. The **slot** and **bag** tags show the kind of the place. **Not in the tree** means the place is only text and not linked to the places tree; **not set** means the spool has no place.

Under the tiles, **Material costs** shows three cards, each one a link into the [costs page](#the-costs-page). **Material cost, _month_** (the name of the running month) is the cost of that month so far, with the previous complete month for comparison. **Average price per gram** is the usage rate of the last twelve months, with the lowest and the highest material. **Average per print** is the average and the median cost of a print, with the share of the failed prints. A dash means unknown, not zero: a print without a stored cost is left out of the sums. Until a print has a stored cost, the place of the cards shows a short guide to the purchases and the prints. While an active spool exists, two more cards follow, both links into the stock sections of the costs page: **Stock value** (with the number of active spools, and the part that is estimated) and **Supply** (how many months the stock lasts at the present pace, the shortest material, and the open spools that run low). Without a known pace, the supply is a dash with the reason, never a number.

The browser tab shows the icon of the app: the colored ring with the dot, the same as the logo at the top of the menu. The same picture is used as the icon when you add the page to the home screen of a phone or tablet.

## 1. First start and language

On the first start, the “Choose your language” window appears. This becomes the default language every time you start the app. You can change it later at any time on the **Settings** page (in the left-hand menu, or `g`, then `s`).

The **Settings** page has five parts, and at the bottom a collapsed **Advanced settings** section:

- **Language**: the language of the interface. Saving it reloads the page.
- **System currency**: one currency for the whole database (HUF, USD or EUR). Prices are stored in it without conversion. The currency can be changed only while there are no purchases; once a purchase exists, the field is locked. If a purchase is in another currency than the system currency, the Settings page says how many there are, and those purchases show in their own currency.
- **Low-stock limit**: in grams. An open spool with this much filament or less counts as running low on the Dashboard and in the catalog filter (default: 200 g).
- **Catalogue search**: the address of the public SpoolmanDB filament list, and its on/off switch. With the switch off, the **Fill from the catalogue** section does not appear and nothing is downloaded. See [The catalogue search and the internet](3-operations.md#the-catalogue-search-and-the-internet).
- **AI agent access (MCP)**: the switch of the MCP endpoint (off by default) and the access tokens. **Create token** asks for a name (1 to 64 characters, not used before, a revoked token's name included) and shows the new token **once**, with a **Copy** button; it cannot be looked up later, so if it is lost, revoke it and make a new one. The list shows each token's name, its first characters, when it was made and last used, and whether it is active; **Revoke** (after a confirmation) stops an agent that uses it at once. Tokens can be made and revoked with the switch off. The agent reads and writes (prints, events and fields of spools, also a drying on several spools at once, material profiles with their notes, sources and print profiles, purchases, the equipment, the low-stock, currency and advanced settings, documents, the demo data, and a copy of the database when it asks for one). It can also delete: a spool, a purchase, a profile or its note, source, print profile or document, the printer or dryer profile, the drying thresholds and the demo data, merge prints and import a file; each of these needs the agent to send `confirm: true`, and without it the agent only gets a description of what would be removed and nothing changes. A correction or deletion of one event of a spool, and a change of a purchase that removes spools (which also needs `confirm_removal: true`), is carried out only after a preview of that change, with the fingerprint of the preview. It cannot change the catalogue address, the two switches, the tokens or the language, or stop the app. **Every token can write and delete**, there is no read-only token, so a token that leaks is write and delete access to your stock: the card says so next to **Create token**, and a token you suspect is revoked at once. A read writes nothing to the change log; every write an agent makes through MCP is on the change log (on the **Data** page) with the name of the token, and the list above shows when each token was last used. See [The MCP endpoint and AI agents](3-operations.md#the-mcp-endpoint-and-ai-agents).
- **Advanced settings** (collapsed by default): four numbers, each with a **Default** button that puts the default back into its box. **Save** stores all four at once: if one of them is outside its range, nothing is stored, and the error names the field that is wrong.
  - **Catalogue cache lifetime**: a whole number of hours, from 1 to 168, default 24. A downloaded catalogue stays valid this long; after that the next search downloads it again.
  - **Fit headroom**: a whole number of degrees, from 0 to 50, default 10. This much headroom is needed between the printer's maximum temperature and the top of the suggested range for the “Ideal for your printer” label.
  - **Difficulty threshold**: a whole number, from 0 to 5, default 2. A material with this printability (1-5) or lower gets at most the “Prints well” label; 0 turns the limit off.
  - **Upload size limit**: a whole number of megabytes, from 1 to 11, default 10. The app refuses a larger file on upload. The server's upper limit is 12 MB, a larger value cannot be set.
  The Tuttirial labels take the new values the next time the page opens, and the uploads and the catalogue use them from the next action. The examples in the documentation refer to the default values.

## 2. Set up your equipment

On the **Equipment** page you can enter the details of your printer and your dryer. The app uses them to calculate the **Tuttirial** labels: for every filament type you can see how well it suits your machine. Every field is optional. If you don't know a value, leave it empty; the app never makes up a value. The data is stored only on your computer.

**Printer:**

| Field | What to enter? |
| --- | --- |
| Printer model (name) | The model name of the machine. For reference only. |
| Max. nozzle temperature | The highest temperature of the nozzle. On the manufacturer's spec sheet it is called “Max. nozzle temperature”; on most machines it is 260–300 °C. |
| Max. bed temperature | The highest temperature of the heated bed. A common value is 100–120 °C. |
| Enclosed build space (door, housing) | Whether the build area has a door or a housing around it. |
| Heated chamber | Active heating of the chamber. If only the bed heats the enclosed space, choose: no. |
| Max. chamber temperature | Fill in only for a heated chamber. A common value is 45–65 °C. |
| Number of heated toolheads | How many nozzles can be heated independently. On most machines this is 1. |
| Hardened (wear-resistant) nozzle | Needed for carbon-fibre and glass-fibre materials. If you don't know, leave it at the “don't know” value. |
| Build volume | The size of the printable area. For reference only. |

**Dryer:**

| Field | What to enter? |
| --- | --- |
| Dryer model (name) | The model name of the dryer. For reference only. |
| Minimum / Maximum temperature | The adjustable temperature range. If it only works at one temperature, the two are the same. |
| Number of zones | How many spools can be dried at different temperatures. For a simple dryer, 1. |
| Capacity (spools) | How many spools fit in at the same time. |
| Power | In watts. For reference only. |

You can find the values on the machine's box, on its rating plate, or on the manufacturer's spec sheet. Save them with the **Save** button. If you leave every field empty and save, the data is deleted (the **Clear details** button does the same).

**Drying thresholds:**

**Several dryers.** You can keep more than one dryer. The default dryer keeps its card above; each other dryer gets a card of its own, where you can save, make it the default with **Make default**, or remove it with **Delete**. Add a new one under **Add a dryer**: its name is required, and two dryers cannot share a name (letter case and surrounding spaces do not count). When the default is deleted or cleared, the other dryer with the lowest id becomes the default. **Delete** and **Clear details** of a saved dryer ask once more in the card; the question names the places that lose their link. The places and their spools stay.

**A dryer and its places.** A dryer can be bound to storage places (section 15), for example to a dry box or to an AMS; the binding is chosen in the **New place** and **Rename** dialogs, and one dryer can stand on several places. A place without a dryer of its own uses the one of the nearest place above it, so the slots of a bound AMS use the dryer of the AMS. Each dryer card lists its places, with **Dry from here**.

**Drying from a place.** While at least one place is bound to a dryer, the **Equipment** page has the section **Start a drying from a place**. Choose the place; the sealed and open spools in it and below it are ticked, and you can add others with the search (50 at most in one drying). The temperature offered is the lowest drying temperature among the ticked profiles, never above the maximum of the dryer; the time offered is the longest. **Back to the suggestion** drops what you typed. You are warned about materials with different temperatures, a suggestion cut to the maximum of the dryer, spools with no drying temperature, more spools than the dryer holds, and a day in the past. A temperature above the maximum of the dryer and a day in the future cannot be saved. One save records a drying event on every ticked spool, all or none; if a spool has a later event, nothing is recorded and the message names it. The spools stay where they are.

Next to the printer and dryer cards there is the **Drying thresholds** card. It has four fields, one per moisture sensitivity level (low, medium, high and very high), in days: after this many days the app advises drying an open spool. The defaults are 30, 7, 3 and 3 days. An empty field means the default; a value counts only as a whole number from 1 to 365. If a value is wrong, nothing is saved and the error message says which level's field is wrong. The **Reset to defaults** button empties all four fields. Days are calendar days: counted from the last drying, or from opening when the spool was never dried.

Based on your settings, the Tuttirial gives every material one of four labels:

- **Ideal for your printer**: fits comfortably within your machine's data.
- **Prints well**: it prints, with a small compromise.
- **Borderline**: your machine is at its limit, or some data is missing.
- **Not printable**: your machine cannot print it.

Next to the label, the **Why?** button shows the reasons. If your dryer's temperature range does not reach a material's recommended drying temperature, it also tells you.

## 3. Add a new purchase

A purchase has two parts: first you need a **filament** (a material profile), then you record the **purchase** for it.

1. **Add a filament:** click **+ New filament**. Fill in what you know (manufacturer, product name, material family, colour…), then click **Create filament**. If you have already added a similar filament, the **Copy** button on its data sheet starts a new version from the old data. The short text fields of the form (manufacturer, brand, product type, material name, colour name, finish and the like) offer the values your own filaments already hold in a drop-down; you can type any other value.
2. **Record a purchase:** click **+ New purchase**. Enter the seller and the date. The currency is the system currency; the form only shows it. With **+ Item** you can add as many items as you bought. For each item, choose the filament, the quantity and the unit price.
2. **Record a purchase:** click **+ New purchase**. Enter the seller and the date. The seller field offers the values of your earlier purchases in a drop-down; you can still type a new value. While you have no storage place, the location field is the same kind of text field with your earlier values; once you have one, the place picker takes its place (see [15. Storage places](#15-storage-places)). The optional **Shop URL** takes the shop's web address (only http or https links are accepted). When the seller has an earlier purchase with a URL, the field starts with the latest one; you can change it. The currency is the system currency; the form only shows it. With **+ Item** you can add as many items as you bought. For each item, choose the filament, the quantity and the unit price.
3. Entering the price, shipping and discount is optional. What you don't know can stay empty.
4. **Record purchase**: each piece becomes a separate spool in “Sealed” state, with its own ID.

If you want to add a spool without a purchase, you can do so in the **Add spool without a purchase** section on the filament's data sheet.

On the **Purchases** page you can look back at your past purchases, and on the **Catalog** page at your filaments. The purchases come 25 per page, newest first; the page size is in the link (10, 25 or 50).

### Changing a purchase afterwards

Every purchase on the **Purchases** page has an **Edit** button. The form opens filled in with the stored data, and everything can be corrected: the date, the seller, the shop URL, the order ID, the shipping, the discount, the total, the note, and for every item the filament, the variant, the quantity and the prices. You can also add an item. If the purchase is in another currency than the system currency, you must confirm before saving that you have checked the amounts: saving sets the system currency, and the amounts are not converted.

The spools of the purchase change only as far as this is safe for your stock history. A spool counts as **untouched** while it is still sealed, has no remaining weight, was never opened or measured, has no event and has no note, storage method or moisture state of its own. Any other spool is **in use or carries your data** and is never deleted or moved by an edit.

| What you change | When it is allowed | What happens to the spools |
|---|---|---|
| Date, seller, shop URL, order ID, shipping, discount, total, note, prices, variant | Always | Nothing. The costs are recalculated at once. |
| Quantity up, or a new item | Always | New sealed spools with new IDs are created. The received date and the location of the form apply to them only. |
| Quantity down | While enough untouched spools are left | The most recently created untouched spools are deleted. Their IDs are listed in the summary. |
| Another filament for an item | Only if every spool of the item is untouched | The spools move to the new filament. A starting weight that was the old filament's net weight becomes the new one's. |
| Removing an item | Only if every spool of the item is untouched, and at least one item stays | The spools of the item are deleted. |

A closed change is closed in the form and says why, for example: *The product cannot be changed: 2 spools are already in use or carry their own data (FC-0012, FC-0013)*, and the quantity field shows the lowest quantity that is possible.

Saving takes two steps. **Continue to the summary** writes nothing: it shows what you are about to change: the changed fields with the old and the new value, the changed, added and removed items, how many spools are created, which IDs are deleted and which move to another filament, the actual price per spool before and after with the total of the purchase, and warnings (for example that the currency changes and the amounts are not converted, or that the total you entered differs from the total of the items). From there you can **Approve and save**, go **Back to editing** (what you typed is kept) or **Cancel**. If something changed in the meantime, for example a spool was opened in another tab, nothing is saved: the page says so and shows the summary again from the current data. A saved edit is recorded in the **Change log** of the **Data** page with one summary line.

## 4. Fill in the filament parameters by hand

You can open a filament's data sheet with the **Edit** button. The fields are grouped: identification, colour, physical properties, manufacturer print recommendation (nozzle, bed and chamber temperature, speed…), drying and storage, and so on.

- **Unknown value = leave it empty.** The app does not fill it in by guessing. You can fill in an empty field later.
- For every field you can record the **origin of the data**: manufacturer data, shop, secondary web source, your own measurement, or an estimate. This helps you decide later how much you can trust the value.
- **“≈ estimate”**: the app marks estimated values separately everywhere. For example, a spool's remaining amount is an estimate if you calculate it from usage instead of weighing it.
- **Appearance, codes and tags.** Besides the free-text fields, the data sheet has structured fields that the catalog can filter on: **Colour swatches (hex list)** (2 to 8 colours as `#RRGGBB`; the form shows a preview row of the colours while you type), **Multicolour direction** (coaxial or longitudinal), **Finish (marker)** (matte or glossy), **Pattern (marker)** (marble or sparkle), **Translucent (marker)** and **Glow in the dark (marker)** (yes, no or unknown), **Transmission distance (TD)** (the HueForge value in mm, above 0 and at most 100), **Country of origin** (chosen from a list of two-letter ISO 3166-1 codes and shown as the country name), **EAN codes** and **EAN codes (refill)** (8, 12, 13 or 14 digits, separated by commas or spaces), **Refill pack (no spool)** and **Tags** (free labels, comma separated, saved in lower case and sorted, at most 20 tags of 40 characters). A wrong EAN check digit only gives a warning in the form (and a mark on the filament page): you can still save it. Every other value outside these rules is rejected with a message when you save. All of them are optional, and the free-text finish, transparency and effect fields stay for the description.
- On the data sheet, you can describe what you experienced in the **Your own notes and experience** section (e.g. “best at 215 °C”). In the **Photos and documents** section you can upload an image or a PDF (JPEG, PNG, WebP or PDF, up to 10 MB; the Advanced settings can change this limit).

### Fill from the catalogue

At the top of the **New filament** page, the **Fill from the catalogue** section starts a profile from the public [SpoolmanDB](https://github.com/Donkie/SpoolmanDB) list of filaments (MIT licence), so you do not have to type what the list already knows. The page itself still works the same: you can ignore the section and fill the form in by hand.

- **Search.** Type at least 3 characters (a manufacturer, a product, a material or a colour; every word you type has to match) and press **Search**. You can narrow the search by manufacturer and by material family. The results come 20 to a page, with the colour, the manufacturer, the product, the material, the diameter and the weight. Opening the page does not go online; the first search does (see [The catalogue search and the internet](3-operations.md#the-catalogue-search-and-the-internet)). The manufacturer list appears after the first search.
- **Pick.** **Fill in** next to a result fills the form below. Nothing is saved until you press **Create filament**, so check the values and correct what is wrong. A line above the form lists what could not be filled in; **Back to the results** returns to your search, and you can pick another result: the form is then filled again from that one.
- **What is filled.** The manufacturer, the product name, the material family and the material as the catalogue names it, the diameter, the net weight, the empty spool weight, the colour (and the colour list of a multicolour product with its direction), the finish and pattern markers, the transmission distance, the country of origin and the spool material (plastic or cardboard, written in Hungarian as in the demo data). The density goes to the technical specifications.
- **What is not.**
  - The **nozzle and bed temperatures** are taken only from a range with a minimum and a maximum. A single temperature in the catalogue is not taken, because it does not say the range.
  - The **colour name** stays empty: the colour is part of the product name (for example “Budget Dark Green”) and cannot be cut out reliably. Fill it in if you want it.
  - **Translucent** and **glow in the dark** are filled only with “yes”. The catalogue does not say “no” (it holds “no” for everything it does not state), so an empty field means “not known”.
  - A value outside the limits of the field, or a colour code of eight digits (it is not clear which end holds the transparency), is left out and appears in the “Not filled in” line.
- **Origin.** Every filled value is marked as a **secondary web source**. If you correct a value, change its origin selector yourself (for example to your own measurement); the app does not do it for you. When you save, the profile also gets a **source** (“SpoolmanDB: manufacturer, product”, with the date of the list and the fields it stands behind) in the Sources section of its page.
- **Already in the app.** A result that matches a profile you already have is marked **Already in the app** with a link to that profile, and it cannot be picked. A result that only resembles one shows “A similar profile exists” with the link, and you can still pick it. The check runs again when you save, so a product that was added meanwhile (in another tab, for example) is not saved twice; the message names the existing profile. A profile you type in by hand is not blocked by this rule.
- **Without internet.** If the list cannot be downloaded, the section says the catalogue is not available right now, and the form below works as always. If an older copy is held, the search uses it and shows its date. **Refresh now** tries the download again at once.
- **Switching it off.** With **Search the catalogue** unticked on the Settings page the section does not appear (see [The catalogue search and the internet](3-operations.md#the-catalogue-search-and-the-internet)).
- **Source and licence.** The section names its source (SpoolmanDB, MIT licence) with a link. The licence text is in `THIRD_PARTY_NOTICES.md`.

## 5. Reduce the stock after use (“I used some”)

When you have printed something, enter how much filament you used:

1. After printing, find out how many grams were actually used up. For a print that finished, your slicer's weight is close; for one that stopped early it is less than the slicer planned.
2. Find the spool: on the filament's data sheet, or in the **Catalog** “Spools” view (you switch views with the Cards / Table / **Spools** toggle).
3. Click the **I used some** button in the spool's row.
4. In the “How much did you use?” window, enter the grams actually used in the **Used (g)** field (e.g. 42) and the name of the item. You can also change the date and add a note (e.g. “holder bracket, 3 pcs”), name its **Project**, tick **Failed print**, and record the waste of a successful print or the reason of a failed one (see [The print list](#the-print-list)); all of these are optional.
5. Click **Log it**.

The remaining amount then goes down as an **estimate (≈)**. If the spool was sealed, it changes to “Open”.

**When is it worth weighing the spool?** The slicer's estimate can drift from reality over time (discarded material, failed prints). If you want your stock to be reliable, weigh the spool from time to time on a kitchen or postal scale:

1. Weigh the spool together with the filament.
2. Subtract the **empty spool weight**. You can find it on the manufacturer's data sheet, or weigh an empty spool yourself. If you have entered it, it is also on the filament's data sheet in the “Empty spool weight” field.
3. The result is the spool's **measured remaining amount**. On the data sheet, in the **Record event** section for the spool, choose the “Measurement” type, enter the value in the **Measured remaining (g)** field, and click **Record**.

From then on, the remaining amount is shown as a measured value, not as an estimate.

**Last drying.** Among the details of a spool, the **Last drying** line shows the date, the temperature and the time of its latest drying: in the spool list of the filament page, and under the status in the spool table of the catalog. Only what is recorded is shown: if no temperature or time is entered, the line shows just the date. A spool with no recorded drying gets no line. The app always takes the latest drying event by date: if you correct or delete an older drying afterwards, the line follows.

**Drying advised.** When an open spool has been around a while, a "Drying advised (N days)" badge appears next to its status in the spool list of the filament page, and under its status in the spool table of the catalog. N counts calendar days from the last drying or, if the spool was never dried, from its opening. The badge's tooltip gives the material's moisture sensitivity level, the threshold in days and the date the count starts from. The threshold depends on the level of the material: 30 days for low, 7 days for medium, 3 days for high and very high. You can change these thresholds on the Equipment page, in the **Drying thresholds** card (see section 2). Sealed, empty and discarded spools never get the badge, and neither does a spool whose material level is unknown (PP, for example). The "Used" form shows a quiet note when the app advises drying; the note never blocks recording, and the form saves as before.

The **Drying °C / hours** fields start from the drying temperature and time of the profile, if the profile has them. You can change or clear them before you record the event. They are stored only on a drying event: on any other type (measurement, print use, status, note) they stay empty when saved.

Here you can also record “Drying” and “Status change” events, and correct or delete an event later (see [Correcting or deleting an event afterwards](#correcting-or-deleting-an-event-afterwards)). The **Change log** of the filament page is a separate section: it shows what has happened to the profile itself, not the events of its spools (see [14. The change log and deleting a filament](#14-the-change-log-and-deleting-a-filament)).

### Correcting or deleting an event afterwards

In the log under a spool (the **Record event** section, newest event first), every line has an **Edit** and a **Delete** button. They are not printed.

**The list of events is the truth.** The app works the state of a spool out of its events: it starts from the **base state** (sealed, nothing measured, not opened, not dried, the remaining amount unknown) and applies the events one after the other. The events are ordered by their **date**, and events of the same date by the order in which they were recorded. Events manage six things of a spool: its status, its remaining amount (and whether it is measured or an estimate), the date of the last measurement, the date it was opened and its moisture state. The other data of the spool (location, storage method, weight, price, note) are never touched by an event change. If you delete the last event of a spool, the spool goes back to what the remaining events give, and to the base state if none remains.

**Edit** opens the fields of the **Record event** form, filled in with the stored event. Everything can be changed, the type too. **Continue to the summary** writes nothing. **Delete** goes straight to the summary.

The summary shows, with nothing saved yet:

- what changes in the event, with the old and the new value;
- the spool before and after, field by field;
- the **later events** whose values move, with the old and the new value: an event recorded earlier or changed in the middle of the log changes the estimates of the events after it;
- the warnings and the reasons why a change cannot be saved (below).

Only **Approve and save** (or **Approve and delete**) writes. **Back to editing** (for an edit) and **Cancel** write nothing. If something changed in the meantime, for example the same filament was open in another tab and an event was recorded there, nothing is saved: you get the message *The data changed in the meantime, please review the summary again* and a fresh summary.

**A hand edit of the spool is overwritten.** If you also changed the spool's data by hand (**Edit spool data**) in a way its events do not give, the summary warns: *The spool's data was also edited by hand. Saving overwrites these with what its list of events gives*, with the old and the new value of every such field. If you approve, the spool follows its events.

**The exception: a status and an opening date you typed in stay.** A status set by hand other than *Sealed* (for example *Discarded*, or *Open* with no print behind it) is kept; a status set by hand to *Sealed* is not. An opening date set by hand is kept too. Both are kept when the change does not alter them according to the events: the replay before and after the change gives the same status and date, so the summary shows no change for them. The rest of the spool (the remaining amount, its origin, the last measurement and the moisture note) is recalculated from the events as before.

**An event dated before a stored one.** When you record a new event (with the **Record** form, or the **I used some** button) and its date is before an event already in the log, it is not recorded at once, because it changes the events after it. You are taken to the same kind of summary, and **Approve and record** saves it. An event dated after the last one is recorded at once, exactly as before, and values you edited by hand are kept.

**An old status event that cannot be read.** A status change stores its new status only as the beginning of the event's note, in the language the app had then. The app reads it in every language it knows. If a note was changed so that it no longer begins with a status name, the app cannot tell what status that event set, and it never guesses. Then every change to the *other* events of the spool is refused, and the summary names both events: the one you wanted to change and the one that cannot be read. The unreadable event itself can be edited or deleted: its form opens with no status chosen and says why. Choose a status to keep it, or delete it. If two events of one spool cannot be read, neither can be changed: that is a known limit. Leave them as they are; the other data of the spool can still be corrected with **Edit spool data**.

## 6. Using the Tuttirial and searching

The **Tuttirial** is a built-in filament knowledge base: for every filament type (PLA, PETG, ABS, nylon, carbon-fibre materials and many more) you can learn what it is good for, which settings work best for printing and drying, and what the pitfalls are.

- The values in the knowledge base are **general, typical starting ranges**, not manufacturer data. For a specific spool, the manufacturer's data sheet always comes first.
- In the **My printer** column, the labels (Ideal for your printer / Prints well / Borderline / Not printable) are calculated from the details you entered on the **Equipment** page. If you have not entered any equipment details yet, there is no label, and instead a prompt to set them up appears, with an **Edit** link that takes you there.
- **Search:** in the search box you can search by name, abbreviation, use or property (e.g. “outdoor uv”, “gear”, “cf”).
- **Filters:** fits my machine, nozzle (whether it must be hardened or not), enclosure (whether it needs a heated chamber), by temperature, or the **only what's in my own stock** tick box.
- **Sorting:** for example **Fits my machine**, **Easiest first**, **Strongest first**.
- On the card, the **Details** button opens the printing and drying tips, the drawbacks and the parameters. If you have stock of that material, the **My … filaments →** link takes you to the catalog.

## 7. Compare

On the **Compare** page you can compare up to six materials (filaments) side by side.

1. In the “Choose materials” list, tick the materials you want. You can narrow the list in the “Filter” field.
2. In the table, differing values are highlighted, and estimates are marked.
3. With the **differences only** and **hide empty rows** switches, you can make the table easier to read. You can also search among the table rows separately (e.g. “chamber”, “drying”).
4. In the “My stock” row, you can see how many spools you have.

The table also has rows for the structured appearance, code and tag fields (section 4); the colour swatches appear there as the list of hex values.

## 8. Catalog views and filters

The **Catalog** shows your filaments in three views: **Cards**, **Table** and **Spools** (spool by spool, with the actual price, fill level and remaining amount). You switch the view at the top of the page. The Cards, Table and Spools views show 25 rows per page by default; the page size is in the link (10, 25 or 50), and switching the view keeps it.

- **Search:** by manufacturer, name, SKU, material, colour, description or note. The search works with word fragments and without accents. There is also a quick search in the left-hand menu.
- **Filters:** material, manufacturer, state (e.g. “In stock (sealed + open)”, “Running low”, “Has sealed”), nozzle temperature, bed temperature, drying, chamber and more. **More filters** expands the rest (colour, diameter, date, seller, location, …). The **Clear filters** button resets everything with one click.
- **Marker filters** (under **More filters**): **Finish (marker)**, **Pattern (marker)**, **Translucent (marker)**, **Glow in the dark (marker)** and **Tag**. The finish, pattern and tag lists offer only the values that at least one of your filaments has. **Translucent** and **Glow in the dark** filter on a stated yes or no: a filament whose value is not known matches neither. A tag matches as a whole tag (“silk” does not find “silky”); in the address bar you can give several tags separated by commas (`tags=silk,fast`), and the filament must have all of them.
- The search also finds the **tags**, the **EAN codes**, the hex values of the **colour swatches** (e.g. `FF0000`) and the two-letter **country code** (e.g. `HU`); the country name is not searched.
- **Sorting:** for example by name, stock or latest purchase.
- The **Running low** label applies to open spools with 200 g or less left.

The **Dashboard** gives you a snapshot of your stock: how many spools you have, how much of each material type, what is running low, and your latest purchases.

## 9. Data management: export, import, backup

On the **Data** page:

- **Backup and restore:** here you find the **Download backup** button and the description of full backup and restore (see also the [Backup](3-operations.md#backup) section).
- **Export:** “Material profiles – CSV”, “Spools / stock – CSV” and “Full export – JSON”. The CSV files can be opened directly in Excel. The JSON export carries the stored material cost of each print: an optional `cost_amount` and `cost_currency` pair on every `print_use` event (both null when the cost is unknown). A file from before this key is still accepted; its prints then take the cost from the imported purchase price. A program that reads the file with an older version ignores these unknown keys, so the stored cost is lost in that program. A print in the file (`prints`) carries `waste_g` and `fail_reason` when they are filled; the file format version is unchanged. On import, a reason this app does not know, or a value that does not fit the failed flag, comes in empty. An older version of the app drops the two keys.
- **Storage places in the JSON:** the file carries the places (`locations`), each spool's place (`location_ref`) and the history of where it was (`moves`). The keys are written only when there is something in them, and the file format version is unchanged. A spool's `location` stays the text, so an older version of the app, which drops the new keys, keeps it. On import a place is matched to a stored one by its code, then by its parent and name, and a stored place is never changed. A place that cannot be taken in (for example an invalid name or a missing parent) is left out and named in the result line, and its spools keep their place as a text.
- **Dryers in the JSON:** the file carries the dryers (`dryers`) when there is one. On import they come in before the places and are matched by name (letter case and surrounding spaces do not count); a stored dryer is never changed, and the default changes only if no dryer was stored. A dryer without a name comes in only when no dryer is stored, and the binding of a place to it does not survive an export, because a place names its dryer. A dryer row that breaks a rule is left out and named in the result line.
- **Import (JSON / CSV):** you can import the exports above back here with the **Import file** button. Exactly matching profiles are not duplicated, so it is safe to run the import again. A profile that may or may not be the same as a stored one is skipped too; the result line counts these separately and names the first three. A purchase is imported whole or not at all: if one of its items belongs to a skipped profile, the whole purchase is left out together with its spools and the result line says so. The shop URL is optional: an export of the older shape imports without it, and a value that is not an http or https link is imported as no URL. The shop URL is not part of the identity of a purchase, so importing the same purchase again with another URL is skipped and the stored URL stays. The same purchase (same seller, order reference, date, currency, total and the same items) is not imported again; two different purchases that only share the header stay two purchases. No purchase is left out for its currency, and nothing is converted: into a database with no purchases and no chosen system currency, a backup whose purchases are all in one offered currency (EUR, for example) sets the system currency to it; any other purchase in another currency is written as it is, the result line counts it and the Settings page shows it. Purchases and spools attach to the profiles you already have, but a spool of an existing profile that belongs to no imported purchase is not imported. If the file holds two profiles with one SKU but different attributes, and no stored profile is among their candidates, restoring it into an empty database creates both as separate profiles; if a stored profile is a candidate, the row is still skipped and the result line names the number of spools of the purchase that was left out. A shop URL in the file that is not an http or https link of at most 2048 characters is not kept: the purchase is imported without it, and the result line names the purchase. The result line is red only when nothing at all was imported and there is an error; if something was imported, the errors are listed on a neutral line.
- **The structured fields in the files:** the twelve fields of section 4 are in both exports: in the CSV as the columns `color_hexes`, `multi_color_direction`, `finish_kind`, `pattern`, `translucent`, `glow`, `transmission_distance_mm`, `country_of_origin`, `eans`, `eans_refill`, `is_refill` and `tags` (after the `sds_url` column), in the JSON under the same names in each profile. The file format version is unchanged: an export made by an older version, which has none of them, imports fine and leaves them empty, and a key this version does not know is skipped. A value that breaks the rules of the field (for example an unknown country code) is not imported: that profile or row is reported as a line of the result, and the other profiles are still imported. Values typed loosely are tidied on import (hex and country in upper case, tags in lower case and sorted).
- **Change log:** every event, newest first, paged; the page size is in the link (10, 25 or 50, 25 by default). The **Source** column says where the event came from: Interface (the web pages), MCP or REST (an agent). The filter above the table narrows the list and its page count to one source. The name of the agent's token is shown when you hover over the MCP or REST badge; an Interface event has no such name, because the web pages have no login.

## 10. Load and remove demo data

If the app is still empty and you want to try it out, click the **Load demo data** button. Invented sample items are created, and each one is marked **DEMO**. When you are done, use the **Remove demo data** button on the **Data** page to remove them with one click. Your own data is not touched.

In the catalog filters you will also find **Hide DEMO records**.

## 11. The filament page

The filament page opens when you click a filament in the **Catalog**. On a wide screen it has two columns; on a narrow screen the sections come one under the other.

At the top of the page there are four buttons. **Tuttirial: …** opens the **Tuttirial** with a search for the material of this filament. **Compare** opens the **Compare** page with only this filament chosen. **Copy** starts a new filament from the data of this one, and **Edit** opens the editor (see sections 3 and 4). Under them, tiles show **Nozzle**, **Bed**, **Chamber**, **Drying**, **Cooling** and **Max. volumetric flow**.

The sections of the page, in order:

| Section | What it is for |
| --- | --- |
| Stock | The spools of the filament, the **I used some** button and the **Record event** section with the event log and its **Edit** and **Delete** buttons (sections 3 and 5). The event log is one list with the place history of the spool: each place change (from → to, the reason and the source) and each event, newest day first, and on one day the moves first. The **Show** row with **All**, **Moves** or **Events** chooses which rows you see. A move row is read only; you change the place in the spool's edit form |
| Full data sheet | All the fields of the filament, with the origin of each value; the **edit →** link opens the editor (section 4) |
| Technical data | A table of the **Property**, **Value**, **Test method** and **Origin** of the measured or published properties; without data, the section says so and points to the editor |
| Print profiles | Your saved slicer settings for this filament (section 12) |
| Purchase events | The purchases that include this filament, with **Order**, **Seller**, **Qty**, **Unit price** and **Source**; the **new purchase →** link opens the new purchase form |
| Your own notes and experience | Your notes with a date (section 13) |
| Photos and documents | Uploaded images and PDFs, and the links to the product page, TDS and SDS (section 13) |
| Sources | Where the data of the filament comes from (section 13) |
| Change log | The history of the profile (section 14) |
| Danger zone | Deleting the filament (section 14) |

The first five sections are in the left column, the other five in the right one.

On the **Full data sheet**, the structured fields (section 4) are shown readably: the colour swatches as a row of colour squares, the country of origin as its name and code in the language of the app (for example “Hungary (HU)”), and the finish, pattern and direction markers by their translated labels.

**Moisture sensitivity.** Under the header, next to the material name, a line shows the material's moisture sensitivity level and after how many days the app advises drying, for example: "Moisture sensitivity: Medium (drying advised after 7 days)". The same line appears on the catalog card. The days are the thresholds set on the Equipment page. A material with no level (PP and PPS, for example) gets no line.

The levels come from the app's own knowledge base, the moisture rating of the Tuttirial: 2 low, 3 medium, 4 high, 5 very high. The exceptions: PET is medium, although the Tuttirial's only PET entry is a composite; PA/Nylon is very high, following PA6; PP and PPS have no level. For a composite (carbon-fibre, glass-fibre and similar) the matrix in the raw name decides: "PA CF" is very high, "PLA Wood" is low.

## 12. Print profiles

In the **Print profiles** section you can save the slicer settings that work for this filament. Every saved profile is a card with its name, then the slicer, the printer, the nozzle and the version of the profile on one line, the origin of the settings, the settings themselves as key and value pairs, and the note.

To add one, click **New print profile**; while the filament has no print profile yet, the form is already open. Fill in what you know:

- **Profile name** (required), for example “0.20 mm quality”.
- **Slicer** (it starts with “Orca Slicer”), **Printer**, **Nozzle Ø (mm)** (it starts with 0.4), **Nozzle material** and **Profile version**.
- **Origin**: it works as described in section 4.
- **Values**: one setting per line, in the form “key: value”. The form starts with six names for you to fill in: `nozzle_temp_c`, `bed_temp_c`, `chamber_temp_c`, `fan_pct`, `flow_ratio` and `pressure_advance`. You can change them and add your own lines.
- **Note**.

Click **Save profile**. To change a saved profile, click **Edit** on its card: the same form opens with the saved values. The **Delete** button inside it removes the print profile at once, without a confirmation question.

## 13. Notes, documents and sources

**Your own notes and experience**. Write the text, check the date (it is today by default) and click **Add**. The newest note is at the top. The **✕** next to a note deletes it.

**Photos and documents**. Choose a file, choose its type (**Photo**, **TDS**, **SDS** or **Other**) and click **Upload**. The file can be JPEG, PNG, WebP or PDF, up to 10 MB (the limit can be changed in the Advanced settings), and the app checks the type from the content of the file. Images appear as small pictures, PDFs as a “PDF” tile; a click opens the file in a new tab, and the **✕** on it deletes the file. Under the files, the **Product page**, **TDS** and **SDS** rows show the links of the filament, if you have entered them on its data sheet.

**Sources**. The section lists where the data of the filament comes from: the title, the link, the type, the date of retrieval, the short quote and the fields it applies to. To add one, click **Add source**. The title is required. The other fields are the URL, the type (**Manufacturer**, **Seller**, **Secondary** or **Own**), the date of retrieval (today by default), the affected fields separated by commas, and a short excerpt of at most 600 characters. Click **Save**. The **✕** on a source deletes it.

## 14. The change log and deleting a filament

The **Change log** is in the right column, after **Sources**. It shows when the profile was created and last modified, and the last 30 events of the profile, for example when the profile was created or changed, a print profile was saved, a note or a source was added or deleted, or a document was uploaded or deleted. A change an agent made through MCP or REST has a warning badge. The events of the spools and the purchases are not in it. The **Data** page has its own **Change log** (section 9).

The **Danger zone** at the bottom of the right column has the **Delete material profile** button. A profile can be deleted only if no spool and no purchase item belongs to it. Otherwise an error message appears and the profile stays. The button asks no confirmation question.

## 15. Storage places

The **Locations** page is the tree of storage places: room, zone, rack, shelf, box, dry box, vacuum bag, dryer, printer, AMS, slot or other. The kind is descriptive; only a slot has a rule: no other place goes into it. A spool can be at any level of the tree.

Each place in the tree shows a number of spools: one number when as many are directly in it as in its whole branch, otherwise `directly · total`, and "empty" for an empty branch. Empty and discarded spools count too.

The selected place shows its path, its place code (the export uses it, and it does not change when the place is renamed), the places in it, and the spools of the whole branch, ten to a page, with what is left and where within the place they are.

- **New top-level place** or **New place here**: a name (1-60 characters, without `/`) and a kind. Two places on one level cannot share a name, and a full path is at most 200 characters.
- **Rename**: the name and the kind; the location text of the spools below follows.
- **Move**: the whole branch moves; the targets that cannot take it are greyed out, with the reason. The spools get a history row.
- **Drag to move** (mouse or trackpad only): drag a place onto another place, or onto the **Top level** band that shows while dragging. A drop opens the Move window with that target already chosen; nothing moves until you confirm it there. A target the window greys out takes no drop, and the reason is shown. On a touch screen the **Move** button does the same.
- **Delete**: only a place with no place and no spool in it can be deleted.

Once there is a dryer (section 2), the **New place** and **Rename** dialogs have a **Dryer** field. A place that has a dryer, its own or one from above, shows the name of the dryer and a **Dry** link to the drying section of the **Equipment** page; on the **Slots** tab the head of such a unit has the same.

### The place picker on the spool and purchase forms

As soon as there is at least one place, the location field of the spool form and the purchase form becomes a place picker (without any place it stays a text field).

- The list shows every place with its full path and the number of spools directly in it; "empty" for an empty branch.
- The search looks in the paths, without regard to case or accents. With the keyboard: the down arrow opens it, the arrows move, Enter picks, Esc closes.
- **No place**: the spool is in none.
- **+ New place…**: makes a place on the spot from a name, a kind and a parent, and picks it. It does not send the form, and what you typed stays.
- When the location text of a spool names no place, the text is shown as "not in the tree" and a save keeps it until you pick something else.
- A taken slot cannot be picked: the list shows the code of the spool in it ("taken: FC-0031"). A spool's own slot stays selectable.
- A new purchase starts with the place used last (never a slot). In a purchase you edit, the place applies only to the newly created spools and starts empty.

Outside the forms (agents, import) a spool is linked to a place when its location text is the full path or the unique name of that place.

### The Slots tab

The second tab of the Locations page (**Slots**) shows what is loaded now. A slot (an AMS slot, an external holder) holds one sealed or open spool at a time. The slots are grouped by unit (for example an AMS) and by printer ("External holders"); the **+ External holder** card adds a numbered slot directly under the printer. Other slots are added on the Tree tab.

The card of a loaded slot shows the spool, what is left (in a warning colour below 20%), the last drying and where the spool returns to when unloaded.

- **Load**: a searchable list of the sealed and open spools that are in no slot, open ones first. "Opened today" is ticked for a sealed one. A spool with no place, and no earlier place it could go back to, is asked where it should return to.
- **Swap** and **Unload**: "Return to" is by default the place the spool came into the slot from; "No place set" can be chosen too. The weighed remaining is optional; when given it is recorded as a measurement.
- **Used up**: one click. The spool stays in the slot, the slot can be loaded again, and the next load takes it out.
- **Undo**: the last operation can be taken back while you are on the page, as long as neither the spool nor the slot has changed since. The recorded event is removed and the spool moved back; the move history keeps both directions, and the rows the undo writes carry the reason **undone**.

When an undone "empty" mark leaves two spools in one slot, the card says so and either can be unloaded.

### Taking over the text locations

Locations typed before the tree existed stay texts until you take them over. While there is such a spool, the Tree tab shows a bar with their number; the **Take over locations** link next to it is always there. Nothing happens by itself:

1. **Text locations.** One row per different text (spellings that differ only in case or spacing are one row), with the number of spools. For each row choose **New top-level place** (the whole text is the name; not offered for a text with `/`), **Split the path at "/"** (missing levels are created, a new first level is a room, the deeper ones "other"; you can change the kind later), **Existing place** (for example one of the slots you made on the Tree tab) or **Stays a text**. The page suggests one. An existing place with the same name is used, never copied.
2. **A bag from the storage method** (optional). Every sealed and open spool with a ticked storage method gets a vacuum bag of its own ("Bag 0001" and on) where it is now. A spool already in a bag, in a slot, or whose location stays a text gets none, and the preview says why. The storage method text stays. A sealed spool that goes into a slot stays sealed, because the conversion only records where it already is; the preview names these spools in one line.
3. **Make a preview**, then **Apply in one step**. The preview shows the new places, the links, the bags and what stays; nothing is written without it. A problem (two spools for one slot, a name over 60 characters, a path over 200) stops the whole run. All of it is written or nothing, each spool gets one history row, and you can run it again any time.

Demo spools are left out.

### Bags and bulk moves

A vacuum bag is a storage place in the tree, of the kind "bag". A bag takes sealed or open spools; the bag stands in its own place and its spools are in it. An empty or used-up spool does not go into a bag.

On the spool lists (in the Catalogue, on the spools of a filament page and on the Locations page) every row gets a tick box. Tick them one by one or the whole page at once; the ticked count shows in the selection bar, and the bar starts the actions:

- **Move**: the ticked spools go to a chosen place. This does not load a slot: slots are loaded on the Slots tab.
- **Into a bag**: the ticked spools go into a new bag or into an existing one. For a new bag the name starts as the default name under its place (for example "Bag 0002"); you can change it, and left empty it gets the next free name. If no place is chosen, the bag goes where the spool is; a spool already in a bag gets a bag in the bag's parent place.
- **Open bags**: the ticked bags are deleted, their label code goes with them, and their spools go to the bag's place. The spools that are not ticked go there too.

The card of a spool shows which bag it is in and since when, the codes of the bag-mates, and has a **Take out of the bag** action.

On the Slots tab, the **Put it into a bag** box gives three choices: **the same bag** the spool came into the slot from (on by default when the spool came from a bag; then "Return to" is the bag's parent place and is locked, because the place is the bag's own); **an empty bag**, when the storage has one; or **a new bag** at the place you give, with the default name. For a spool that did not come from a bag the box starts off. A bag takes a spool only when it is empty: a bag with a spool or a place in it cannot be chosen. A bag does not go into a bag.

### Labels

A place and a spool have a label with a QR code. The **Label** button is on the selected place of the Locations page, on a spool of the filament page and on the two pages a label opens. A place with places in it also has **Labels with the places below**, which opens them all on one page. When spools are ticked in the catalogue's spool table or in the spool list of a place, the **Labels** button of the selection bar opens the labels of the ticked spools.

- **What is on it.** Always the QR code and a large line: the name of a place, the code of a spool (`FC-0001`). The small lines can be switched off one by one under **Fields**. A place: the places above it (a long path is cut at its start), its kind and place code. A vacuum bag: its place code only, because its content and where it is change. A spool: the manufacturer, the material and colour, the diameter and the net weight; the nozzle, bed and drying temperatures are off until you tick them. A text that does not fit is cut.
- **The label page** shows the labels as they will be printed, the address in the QR code and the **Print** button, which says how many labels go to the printer. Places, spools and bags are on tabs of their own, and one print takes the open tab: bags are printed only from **Bags**. Each label can be printed 1 to 9 times. At most 200 places and spools can be chosen at once.
- **Mode and size.** **Roll** puts one label on a page of 62 × 29, 50 × 30 or 40 × 30 mm. **A4 sheet** fills a sheet of 21 (63.5 × 38.1 mm), 14 (99.1 × 38.1 mm) or 65 (38.1 × 21.2 mm) labels; click a place on the preview to start there, so a half used sheet can be finished. **Custom** takes your own sizes: on a roll 20 to 150 mm each way; on a sheet the columns (1 to 20), the rows (1 to 40), a label of at least 10 mm, the margins (empty: the grid is centred) and the gaps (at most 50 mm). The mode, the size and the fields are remembered in this browser.
- **Small labels.** Under 40 mm of width or 22 mm of height only the QR code and the code are printed. A warning is shown when the QR code gets so small that a phone reads it with difficulty.
- **Printing.** Print at 100% scale and set the same paper size in the printer driver; only the labels are printed. **Test sheet** prints the outlines of the labels and a line of known length (50 mm, shorter on a label narrower than 54 mm): hold it against the sticker or the sheet and measure the line before you use up stickers.
- **The address.** The QR code opens `<base address>/l/<place code>` or `<base address>/s/<spool code>`. Set the base address on the label page, in the **Base address in the QR code** field, or in the **Label address** card of the Settings page; both save the same setting (`http` or `https`, a host name and a port, no path). While it is empty, the label carries the address you view the page on. A warning is shown when a phone could not use the address. The same address can be written on an NFC tag.
- **What a scan opens.** A place: the places in it and every spool in it or below it. A spool: what is left, where it is, the last drying, **Record a drying**, and the moves of the spool card: **Put it into a bag** (when it is sealed or open and not in a bag yet), **Put it back here** (the place it came from, when it is elsewhere) and **Move it elsewhere**.

To reach these pages from a phone, see [Scanning labels with a phone](3-operations.md#scanning-labels-with-a-phone).
