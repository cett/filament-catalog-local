# Installation

Requirements: **Windows 10 or 11, 64-bit**. No installer is needed, you don't need Node or npm, and you don't need administrator rights.

1. **Download** the latest package from the Releases page: `https://github.com/theGoodOldDeveloper/filament-catalog-local/releases/latest`. The file name is `FilamentCatalog-<version>-win-x64.zip`, about 40 MB.
2. **Unblock (recommended, see below):** right-click the ZIP → *Properties* → tick **Unblock** next to the checkbox → *OK*.
3. **Extract:** right-click the ZIP → **Extract All**. Choose a folder you will keep (e.g. `Documents`). The extracted folder is about 109 MB. The app cannot be started from inside the ZIP; the launcher tells you so.
4. **Start:** in the extracted folder, double-click `start.bat`. A short window appears and closes, and then the browser opens by itself (the address is `http://127.0.0.1:3210`).
5. **Language:** on the first start, choose your language (Hungarian or English) in the pop-up window. This becomes the default every time you start the app.

**Quitting:** click the **"Quit"** button at the bottom of the app's left menu. The app runs in the background, so closing the browser tab does not stop it; `start.bat` then just reopens it, and `stop.bat` stops it.

The app only listens on your own computer (`127.0.0.1`), so the firewall will not ask, and nobody else can reach it. If port 3210 is busy, or another copy is already running, the app uses the next free port; the browser shows the exact address when it opens.

## Windows warning (SmartScreen)

The package is not digitally signed, so on the first start you may see the message “Windows protected your PC”. This is not an error: Windows shows it for every unknown, downloaded program.

- **Prevention:** before extracting, unblock the ZIP (step 2).
- **If it still appears:** click **More info**, then **Run anyway**.
- If your antivirus blocks `node.exe`, the launcher stops with a message and the window does not disappear. `node.exe` is the official Node.js, signed by the OpenJS Foundation. Allow it in your antivirus, or add the folder to its exclusions.
