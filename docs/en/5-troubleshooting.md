# Troubleshooting and frequently asked questions

## If the app does not start

### What the launcher window shows

The launcher window prints every message in Hungarian and in English. When the start succeeds you see `Running: http://127.0.0.1:3210` (the port number may differ, see [A busy port](#a-busy-port)), and the window closes by itself after a few seconds. When it fails, the `HIBA / ERROR` heading is followed by the cause and a `Napló / log:` line with the path of `launcher.log`, and `start.bat` stops (`pause`) so the window stays open and prints `The app did not start. See the message above; details: README.txt`. If the app does not answer for 90 seconds, you get `The app did not start in time. Close this window and try again.` If you try again right after a failure, see [Started twice](#started-twice).

### The launcher.log

The launcher starts the app in the background and writes its output to `launcher.log` in the data folder (by default `%LOCALAPPDATA%\FilamentCatalog`, see [Where is your data?](3-operations.md#where-is-your-data)). The file holds only the log of the last start, because every background start overwrites it. It is not written when the launcher only finds an already running instance, nor when the data folder cannot be created. After a successful start it is short, a few lines; after a failure the launcher also prints its last 12 lines into the window. After a failure the log can contain the path of the data folder, which on a default install contains your Windows account name (`C:\Users\<your name>\AppData\Local\FilamentCatalog`), so remove it before you send the log anywhere.

### A busy port

If port 3210 is busy, the app does not stop: it uses the next free port (3211, 3212, ... up to 3259), and the window prints the actual address. If all 50 ports are busy, you see: `No free port between 3210 and 3259. Close some programs or restart the computer.` If you asked for a fixed port with the `FILAMENT_CATALOG_PORT` variable, a busy port is an error: `The requested port <port> is in use. Choose another one or unset FILAMENT_CATALOG_PORT.` An invalid value is an error too (not an integer, below 1024 or above 65535): `FILAMENT_CATALOG_PORT is invalid: "<value>" (expected a number between 1024 and 65535).` Setting the variable is described in [Environment variables](3-operations.md#environment-variables-optional).

### The data folder or the database

If the data folder cannot be created or is not writable, you see: `The data folder cannot be created or is not writable: <path> (<error code>)`. Choose another folder with the `FILAMENT_CATALOG_DATA_DIR` variable (see [Environment variables](3-operations.md#environment-variables-optional)), or fix the permissions of the folder. If the database cannot be opened, the window stays at the `Starting…` line for about a minute and a half, then prints: `The database cannot be opened in: <path>. Your antivirus may be blocking it, or the file is damaged.` The log lines of the app may appear above this message; the last three lines are what matters. Allow the data folder in your antivirus; if the file is damaged, restore your backup following the Restore item of the [Backup](3-operations.md#backup) section.

### The package files are not found

If `start.bat` prints `ERROR: the package files were not found next to the launcher.`, `runtime\node.exe` or `app\server.js` is missing next to `start.bat`. The message says to extract the whole ZIP into a folder first (right-click, Extract All) and to run `start.bat` from the extracted folder. `stop.bat` reports it in the same way when the package files are missing next to it.

### Windows or the antivirus blocks it

If `start.bat` prints `ERROR: the bundled runtime (runtime\node.exe) cannot be started.`, Windows or your antivirus is probably blocking the runtime. The steps (unblocking the ZIP, antivirus exclusions) and the description of the SmartScreen warning are in the [Windows warning (SmartScreen)](1-install.md#windows-warning-smartscreen) section. If the start gets stuck at the database after the runtime has started, see [The data folder or the database](#the-data-folder-or-the-database).

## If the app runs but you cannot find it

### You lost the address

Run `start.bat` again. If the app is already running, the launcher does not start a new one: it prints the address (`The app is already running: <address>`) and opens the browser. The address may differ from `http://127.0.0.1:3210` if port 3210 was busy. The address of the running instance is also in the `server.json` file of the data folder (the `url` field).

### The old version opens after an update

If you run `start.bat` from a new ZIP while the old version is still running in the background, the launcher does not start a new one: it prints `The app is already running: <address>` and opens the old instance. The version number at the top of the window is the new one even then. First quit the old app (the **Quit** button) or run `stop.bat` (the one in the new folder works too: stopping finds the running instance through the data folder), then run `start.bat` from the new folder.

### Started twice

If you double-click `start.bat` twice, the second window does not start a new app. If the first one is still starting, the second prints `The app is already starting…`, waits for the first one, opens the same app and closes; if the first one is already running, the second prints `The app is already running: <address>` and opens the running app. A failed start, however, leaves a `starting.lock` file in the data folder, and for two minutes the launcher believes that a start is still in progress. If you try again during that time, after `The app is already starting…` it waits for a minute and a half and then prints: `Starting did not succeed. Please try again.` Wait two minutes after the failed start. If you do not want to wait, and the previous start ended with an error message (the window stopped), run `stop.bat`: if it prints `The app is not running.`, you may delete the `starting.lock` file from the data folder; the next start then runs at once. Do not delete it while a start is still in progress (the window sits at the `Starting…` line, for at most a minute and a half).

## Frequently asked questions

**Why don't I see labels (Ideal for your printer, Borderline…) in the Tuttirial?**
Because you haven't entered your equipment yet. Open the **Equipment** page, enter at least your printer's max. nozzle and bed temperature, and save. The labels will then appear.

**The spool has run out. What should I do?**
Open the filament's data sheet, and in the **Record event** section choose the “Status change” type, then set the new state to “Empty” (or “Discarded”). The spool no longer counts towards your active stock, but its history is kept.

**Where did my data go?**
It is in the data folder: `%LOCALAPPDATA%\FilamentCatalog`. If you started the app from a new ZIP, your data is still there, because the data folder is outside the program folder. You can see the exact path on the **Data** page.

**I can't find the “I used some” button.**
It is on the spool rows of the filament data sheet and in the **Spools** view of the catalog. It is not in the Cards and Table views, because there one filament can have several spools.

**A spool's location is marked "not in the tree". What do I do?**
Its location is a text that names no storage place. It stays as it is until you change it. To move many such spools into the tree at once, open the Locations page and click **Take over locations** (see [Storage places](2-features.md#taking-over-the-text-locations)).

**The QR code of a label does not open on my phone.**
The phone has to reach the app at the address in the code (you see it on the label page). `localhost` and `127.0.0.1` mean the phone itself, a `403` means the host name is not in `FILAMENT_CATALOG_ALLOWED_HOSTS`, and the Windows package listens on its own computer only by default: a phone reaches it in [local network mode](1-install.md#local-network-mode-reaching-the-app-from-a-phone) only. See [Scanning labels with a phone](3-operations.md#scanning-labels-with-a-phone). A label printed with an old address has to be printed again.

**I switched on local network mode, but the phone cannot reach the app.**
Check these in turn:

- **Same network.** The phone has to be on the same Wi-Fi, without mobile data or a VPN. A guest Wi-Fi, or the "client isolation" of some routers, keeps devices from seeing each other.
- **Public network profile.** The firewall rule works on private networks only; `start.bat` says so when it sees this. If it is your own, trusted network: Settings → Network & internet → the properties of the connection → **Private network**.
- **Missing rule.** If you declined the administrator question, or an update went into a new folder, run `lan-on.bat` again.
- **Blocking rule.** If Windows once asked by itself and you clicked "Cancel", a blocking rule was made, and it beats the allowing one. Windows Defender Firewall → Advanced settings → Inbound Rules: delete the blocking entries for the `runtime\node.exe` of the package.
- **Changed address.** The router may have given the computer a new address. `start.bat` prints the current one; reserve it in the router (DHCP reservation) and print the labels again. If it prints a wrong address (several network cards, a VPN), give the right one in the `FILAMENT_CATALOG_LAN_IP` environment variable.

**The printed label is shifted, cut or spread over two pages.**
In the print window set the scale to 100%, the margins to none and switch off headers and footers. Set the paper size you chose on the label page (for a sheet: A4) in the printer driver too. Safari before 18.2 does not take the paper size from the page: choose it in the print window. **Test sheet** on the label page shows the shift before you use up stickers.

**I closed the browser, but is the app still running?**
Yes. The app runs in the background until you click "Quit" (or run `stop.bat`). You can reopen the browser with `start.bat`, or at the address (usually `http://127.0.0.1:3210`).

**Do I need internet?**
No. The app does not send anything on its own. There is one exception: when you use the “Fill from the catalogue” search, the app reads the public SpoolmanDB catalogue from the internet (the text you search for stays on your computer). You can switch it off on the Settings page by unticking **Search the catalogue** (see [The catalogue search and the internet](3-operations.md#the-catalogue-search-and-the-internet)). Everything else works without internet.
