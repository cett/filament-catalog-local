# Installation

Requirements: **Windows 10 or 11, 64-bit**. No installer is needed, you don't need Node or npm, and you don't need administrator rights.

1. **Download** the latest package from the Releases page: `https://github.com/theGoodOldDeveloper/filament-catalog-local/releases/latest`. The file name is `FilamentCatalog-<version>-win-x64.zip`, about 40 MB.
2. **Unblock (recommended, see below):** right-click the ZIP → *Properties* → tick **Unblock** next to the checkbox → *OK*.
3. **Extract:** right-click the ZIP → **Extract All**. Choose a folder you will keep (e.g. `Documents`). The extracted folder is about 109 MB. The app cannot be started from inside the ZIP; the launcher tells you so.
4. **Start:** in the extracted folder, double-click `start.bat`. A short window appears and closes, and then the browser opens by itself (the address is `http://127.0.0.1:3210`).
5. **Language:** on the first start, choose your language (Hungarian or English) in the pop-up window. This becomes the default every time you start the app.

**Quitting:** click the **"Quit"** button at the bottom of the app's left menu. The app runs in the background, so closing the browser tab does not stop it; `start.bat` then just reopens it, and `stop.bat` stops it.

By default the app only listens on your own computer (`127.0.0.1`), so the firewall will not ask, and nobody else can reach it. If port 3210 is busy, the app uses the next free port; the browser shows the exact address when it opens.

## Local network mode (reaching the app from a phone)

It is **off by default**, and can only be switched on at the computer, from the folder of the package. There is no switch in the app. Download a backup first (**Data** page → **Download backup**).

**Switching it on:** double-click `lan-on.bat`. The launcher prints this warning and goes on only after you type `IGEN` or `YES`:

> Local network mode. There is NO password: anyone on the same network (a guest's phone or a smart device too)
> - sees all your data, the purchases, the prices and the uploaded invoices,
> - can download the full backup,
> - can change and delete anything (only a backup brings it back),
> - can switch on the agent access and make a token of their own.
>
> Use it only on your own, trusted network, never on a guest or public Wi-Fi. To switch it off: lan-off.bat.
> The "Quit" button is not shown in this mode; stop the app with stop.bat.

Then the launcher:

1. fixes the port (the printed QR codes point at it, so it will not move to the next one later),
2. adds a Windows firewall rule (it asks for administrator permission; the rule lets in only private networks, and only the local subnet),
3. restarts a running app and prints the address, for example `http://192.168.1.20:3210`. Open that on the phone.

Before you print labels, reserve the address of the computer in your router (DHCP reservation), or the labels stop opening after the address changes. In this mode the window of `start.bat` prints the address and the warning on every start and closes on a key press; a bar at the top of the app shows the mode.

**Switching it off:** double-click `lan-off.bat`. It removes the firewall rule and restarts the app, listening on your own computer only again. Then, on the **Settings** page, revoke the tokens you do not know, switch off MCP and REST unless you turned them on, and check the label address and the catalogue address.

**Before you uninstall,** run `lan-off.bat`, or the firewall rule stays on the computer.

If the phone cannot reach the app: [Troubleshooting](5-troubleshooting.md#frequently-asked-questions).

## Windows warning (SmartScreen)

The package is not digitally signed, so on the first start you may see the message “Windows protected your PC”. This is not an error: Windows shows it for every unknown, downloaded program.

- **Prevention:** before extracting, unblock the ZIP (step 2).
- **If it still appears:** click **More info**, then **Run anyway**.
- If your antivirus blocks `node.exe`, the launcher stops with a message and the window does not disappear. `node.exe` is the official Node.js, signed by the OpenJS Foundation. Allow it in your antivirus, or add the folder to its exclusions.
