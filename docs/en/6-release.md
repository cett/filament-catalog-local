# Release

## Versioning

The rules are in [CONTRIBUTING.md](../../CONTRIBUTING.md); in short:

- Semantic Versioning in the 0.x form: a new feature, or any change the user sees in their own data, raises the minor number (0.2.0 to 0.3.0); a fix raises the patch number (0.2.0 to 0.2.1).
- A change of the database export format (`EXPORT_VERSION` in `src/server/export/json-export.ts`) or a new migration under `drizzle/` is named in its changelog entry.
- The version number is set in `package.json` only, with `npm version <x.y.z> --no-git-tag-version` (npm keeps `package-lock.json` in step). No other file holds it.

## Making a release

1. Rename `[Unreleased]` in `CHANGELOG.md` to the new version and its date (`## [0.3.0] - 2026-12-31`), and open a new, empty `[Unreleased]` above it.
2. Set the version in `package.json` (for example `npm version 0.3.0 --no-git-tag-version`), commit, tag: `v0.3.0`.
3. Build the package: `npm ci --ignore-scripts && npm run package:win` (on a Windows x64 machine; the steps are in [Building the Windows package](4-development.md#building-the-windows-package)). Files to attach to the GitHub Release:
   - `dist/FilamentCatalog-<version>-win-x64.zip`
   - `dist/FilamentCatalog-<version>-win-x64.zip.sha256`
4. Use the new version section of `CHANGELOG.md`, with the English bullets and their `HU:` twins, as the bilingual text of the GitHub Release, in the template below.

## The release text template

Copy the text below into the Release description and fill in the `<…>` parts. The lists What's new and Fixes are not written by hand: they come from the new version section of `CHANGELOG.md` (the bullets under Fixed and Security go under Fixes, the bullets under Added, Changed and Removed go under What's new). The Release text has both languages: this is the English block, and the Hungarian block is in [the Hungarian chapter](../hu/6-release.md).

For macOS and Linux there is no prebuilt package: they run from source, see [4-development.md](4-development.md).

```markdown
## Filament Catalog v<version>

### 🇬🇧 English

**Download:** `FilamentCatalog-<version>-win-x64.zip` (about 40 MB) - Windows 10/11, 64-bit.
Nothing to install: extract it and double-click `start.bat`.

**What's new**
- <…>

**Fixes**
- <…>

**Updating from an earlier version:** first quit the old app (or run `stop.bat`), otherwise `start.bat` opens the old one that is still running. Then extract the new ZIP into a new folder and start it from there.
Your data (`%LOCALAPPDATA%\FilamentCatalog`) is kept; the old program folder can be deleted.
Before updating, consider downloading a backup on the Data page.

**Windows warning:** the package is not digitally signed, so on first start you may see
"Windows protected your PC". Click *More info → Run anyway*.

**Checksum (SHA256):** `<contents of the .sha256 file>`
```
