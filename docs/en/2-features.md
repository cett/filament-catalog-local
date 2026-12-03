# User guide

A quick overview of the left-hand menu: **Dashboard**, **Catalog**, **Purchases**, **Compare**, **Tuttirial**, **Equipment**, **Data**. The language switcher and the **PRO** button are in the top-right corner.

## The menu and the keyboard shortcuts

### The left-hand menu

On a wide screen the menu is on the left. It has seven items; in the first column of the table below, the label is exactly as the app shows it.

| Menu item | What it is for | Where it is described |
| --- | --- | --- |
| Dashboard | A snapshot of your stock | [The Dashboard](#the-dashboard) |
| Catalog | Your filaments, with search, filters and three views | [8. Catalog views and filters](#8-catalog-views-and-filters) |
| Purchases | Your recorded purchases, and the form for a new one | [3. Add a new purchase](#3-add-a-new-purchase) |
| Compare | Up to six materials side by side | [7. Compare](#7-compare) |
| Tuttirial | The built-in filament knowledge base | [6. Using the Tuttirial and searching](#6-using-the-tuttirial-and-searching) |
| Equipment | Your printer and dryer details | [2. Set up your equipment](#2-set-up-your-equipment) |
| Data | Export, import, backup and the change log | [9. Data management: export, import, backup](#9-data-management-export-import-backup) |

Above the menu there is a search box: type a word and press Enter, and the **Catalog** opens with the results. At the bottom of the menu, the **+ New filament** and **+ New purchase** buttons start a new filament or a new purchase. On a narrow screen the menu is at the top of the page, as a row of small buttons.

### Keyboard shortcuts

The shortcuts are for a physical keyboard. They work with lowercase letters, without Ctrl, Alt or Meta, and they do nothing while the cursor is in an input field, a text area or a drop-down list.

| Keys | What happens |
| --- | --- |
| `/` | The cursor goes to the search box, and its content is selected |
| `n` | Opens the new filament form |
| `g`, then `d` | Opens the Dashboard |
| `g`, then `k` | Opens the Catalog |
| `g`, then `v` | Opens the Purchases page |
| `g`, then `o` | Opens the Compare page |
| `g`, then `t` | Opens the Tuttirial |
| `g`, then `e` | Opens the Equipment page |
| `g`, then `a` | Opens the Data page |

After `g`, the second key is read if you press it within 900 ms. A lowercase letter that is not in the table cancels the sequence and does nothing, so `g` then `n` does not open a new filament.

### The Dashboard

The **Dashboard** is the start page. At the top, five tiles show **Total spools**, **In stock**, **Sealed**, **Open spools** and **Material profiles**; each tile opens the matching view of the catalog. Below them you find **Stock by material type** (measured, estimated and nominal amounts are shown separately), **Running low**, **Open spools** and **Recent purchases**. The **all →** link of a list opens the full list.

## 1. First start and language

On the first start, the “Choose your language” window appears. This becomes the default language every time you start the app. You can change it later at any time with the language switcher in the top-right corner.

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

Based on your settings, the Tuttirial gives every material one of four labels:

- **Ideal for your printer**: fits comfortably within your machine's data.
- **Prints well**: it prints, with a small compromise.
- **Borderline**: your machine is at its limit, or some data is missing.
- **Not printable**: your machine cannot print it.

Next to the label, the **Why?** button shows the reasons. If your dryer's temperature range does not reach a material's recommended drying temperature, it also tells you.

## 3. Add a new purchase

A purchase has two parts: first you need a **filament** (a material profile), then you record the **purchase** for it.

1. **Add a filament:** click **+ New filament**. Fill in what you know (manufacturer, product name, material family, colour…), then click **Create filament**. If you have already added a similar filament, the **Copy** button on its data sheet starts a new version from the old data.
2. **Record a purchase:** click **+ New purchase**. Enter the seller, the date and the currency. With **+ Item** you can add as many items as you bought. For each item, choose the filament, the quantity and the unit price.
3. Entering the price, shipping and discount is optional. What you don't know can stay empty.
4. **Record purchase**: each piece becomes a separate spool in “Sealed” state, with its own ID.

If you want to add a spool without a purchase, you can do so in the **Add spool without a purchase** section on the filament's data sheet.

On the **Purchases** page you can look back at your past purchases, and on the **Catalog** page at your filaments.

## 4. Fill in the filament parameters by hand

You can open a filament's data sheet with the **Edit** button. The fields are grouped: identification, colour, physical properties, manufacturer print recommendation (nozzle, bed and chamber temperature, speed…), drying and storage, and so on.

- **Unknown value = leave it empty.** The app does not fill it in by guessing. You can fill in an empty field later.
- For every field you can record the **origin of the data**: manufacturer data, shop, secondary web source, your own measurement, or an estimate. This helps you decide later how much you can trust the value.
- **“≈ estimate”**: the app marks estimated values separately everywhere. For example, a spool's remaining amount is an estimate if you calculate it from usage instead of weighing it.
- On the data sheet, you can describe what you experienced in the **Your own notes and experience** section (e.g. “best at 215 °C”). In the **Photos and documents** section you can upload an image or a PDF (JPEG, PNG, WebP or PDF, up to 10 MB).

## 5. Reduce the stock after use (“I used some”)

When you have printed something, enter how much filament you used:

1. After printing, your slicer shows the estimated weight of the part in grams.
2. Find the spool: on the filament's data sheet, or in the **Catalog** “Spools” view (you switch views with the Cards / Table / **Spools** toggle).
3. Click the **I used some** button in the spool's row.
4. In the “How much did you use?” window, enter the slicer's estimate in the **Used (g)** field (e.g. 42). You can also add a date and a note (e.g. “holder bracket, 3 pcs”), but this is optional.
5. Click **Log it**.

The remaining amount then goes down as an **estimate (≈)**. If the spool was sealed, it changes to “Open”.

**When is it worth weighing the spool?** The slicer's estimate can drift from reality over time (discarded material, failed prints). If you want your stock to be reliable, weigh the spool from time to time on a kitchen or postal scale:

1. Weigh the spool together with the filament.
2. Subtract the **empty spool weight**. You can find it on the manufacturer's data sheet, or weigh an empty spool yourself. If you have entered it, it is also on the filament's data sheet in the “Empty spool weight” field.
3. The result is the spool's **measured remaining amount**. On the data sheet, in the **Record event** section for the spool, choose the “Measurement” type, enter the value in the **Measured remaining (g)** field, and click **Record**.

From then on, the remaining amount is shown as a measured value, not as an estimate.

Here you can also record “Drying” and “Status change” events, and at the bottom of the data sheet the **Change log** shows what has happened to the profile.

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

## 8. Catalog views and filters

The **Catalog** shows your filaments in three views: **Cards**, **Table** and **Spools** (spool by spool, with the actual price, fill level and remaining amount). You switch the view at the top of the page.

- **Search:** by manufacturer, name, SKU, material, colour, description or note. The search works with word fragments and without accents. There is also a quick search in the left-hand menu.
- **Filters:** material, manufacturer, state (e.g. “In stock”, “Running low”, “Has sealed (unopened) spools”), nozzle temperature, bed temperature, drying, chamber and more. **More filters** expands the rest (colour, diameter, date, seller, location, …). The **Clear filters** button resets everything with one click.
- **Sorting:** for example by name, stock or latest purchase.
- The **Running low** label applies to spools with less than 200 g left.

The **Dashboard** gives you a snapshot of your stock: how many spools you have, how much of each material type, what is running low, and your latest purchases.

## 9. Data management: export, import, backup

On the **Data** page:

- **Backup and restore:** here you find the **Download backup** button and the description of full backup and restore (see also the [Backup](3-operations.md#backup) section).
- **Export:** “Material profiles – CSV”, “Spools / stock – CSV” and “Full export – JSON”. The CSV files can be opened directly in Excel.
- **Import (JSON / CSV):** you can import the exports above back here with the **Import file** button. Exactly matching profiles are not duplicated, so it is safe to run the import again.
- **Change log:** the last 60 events.

## 10. Load and remove demo data

If the app is still empty and you want to try it out, click the **Load demo data** button. Invented sample items are created, and each one is marked **DEMO**. When you are done, use the **Remove demo data** button on the **Data** page to remove them with one click. Your own data is not touched.

In the catalog filters you will also find **Hide DEMO records**.
