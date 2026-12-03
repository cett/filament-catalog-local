# Release notes – template

Making a release:

1. `package.json` → `version` (e.g. `0.2.0`), commit, tag: `v0.2.0`.
2. `npm ci --ignore-scripts && npm run package:win` (on a Windows x64 machine).
3. Files to attach to the GitHub Release:
   - `dist/FilamentCatalog-<version>-win-x64.zip`
   - `dist/FilamentCatalog-<version>-win-x64.zip.sha256`
4. Copy the text below into the Release description and fill in the `<…>` parts.

---

## Filament Catalog v<version>

### 🇬🇧 English

**Download:** `FilamentCatalog-<version>-win-x64.zip` (about 40 MB) – Windows 10/11, 64-bit.
Nothing to install: extract it and double-click `start.bat`.

**What's new**
- <…>

**Fixes**
- <…>

**Updating from an earlier version:** extract the new ZIP into a new folder and start it from there.
Your data (`%LOCALAPPDATA%\FilamentCatalog`) is kept; the old program folder can be deleted.
Before updating, consider downloading a backup on the Data page.

**Windows warning:** the package is not digitally signed, so on first start you may see
"Windows protected your PC". Click *More info → Run anyway*.

**Checksum (SHA256):** `<contents of the .sha256 file>`

No prebuilt package; run from source (see [the developer section of the README](4-development.md)).
