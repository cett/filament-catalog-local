# Frequently asked questions

**Why don't I see labels (Ideal for your printer, Borderline…) in the Tuttirial?**
Because you haven't entered your equipment yet. Open the **Equipment** page, enter at least your printer's max. nozzle and bed temperature, and save. The labels will then appear.

**The spool has run out. What should I do?**
Open the filament's data sheet, and in the **Record event** section choose the “Status change” type, then set the new state to “Empty” (or “Discarded”). The spool no longer counts towards your active stock, but its history is kept.

**Where did my data go?**
It is in the data folder: `%LOCALAPPDATA%\FilamentCatalog`. If you started the app from a new ZIP, your data is still there, because the data folder is outside the program folder. You can see the exact path on the **Data** page.

**I can't find the “I used some” button.**
It is on the spool rows of the filament data sheet and in the **Spools** view of the catalog. It is not in the Cards and Table views, because there one filament can have several spools.

**I closed the browser, but is the app still running?**
Yes. The app runs in the background until you click "Quit" (or run `stop.bat`). You can reopen the browser with `start.bat`, or at the address (usually `http://127.0.0.1:3210`).

**Do I need internet?**
No. The app does not send anything on its own.
