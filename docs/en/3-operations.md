# Operations

## Where is your data?

The program folder holds no data. Your data is stored here:

```
%LOCALAPPDATA%\FilamentCatalog
```

This is usually `C:\Users\<your name>\AppData\Local\FilamentCatalog`. The app creates the folder by itself on the first start. It holds the database (`filament-catalog.db`) and the uploaded documents (the `uploads` folder). The **Data** page also shows the exact path (“Your data is here (this folder is on your computer)”).

## Backup

- **Quick backup:** **Data → Download backup**. This is a full copy of the database (filaments, spools, purchases, settings), and it is safe to do while the app is running. It does **not** include uploaded documents.
- **Full backup:** quit the app (Quit button), then copy the data folder (`%LOCALAPPDATA%\FilamentCatalog`) to a safe place, for example a USB stick.
- **Restore:** close the app. Delete the `filament-catalog.db` files from the data folder, then copy your backup into it and name it `filament-catalog.db`. For a full backup, replace the entire contents of the folder.

## Update

1. Download the new ZIP and extract it into a **new folder**.
2. Start `start.bat` from there.
3. You can delete the old program folder.

Your data is kept, because the data folder is outside the program folder.

## Uninstall

Delete the program folder. If you also want to delete your data, delete the `%LOCALAPPDATA%\FilamentCatalog` folder too. The app does not write to the system: there is no registry entry, no service, and no Start menu icon.

## Environment variables (optional)

The app starts with no environment variable set: each one has a working default, so usually you do not have to set anything. You only need them if, for example, you want the database or the folder of the uploaded documents somewhere else (`DATABASE_URL`, `UPLOAD_DIR`).

When running from source, copy the example file and change what you want in the copy:

```bash
cp .env.example .env.local
```

Every line of `.env.local` is commented out (a default or an empty value): remove the leading `# ` of the line you want to set and edit the value. Next.js reads the file at start-up, from the project root (`npm run dev`, `npm run build`, `npm start`), so a change takes effect after the app is restarted. The name `.env` works too; if the same variable appears in more than one place, the Next.js order decides: a value actually set in the shell first, then `.env.<mode>.local` (`<mode>` is `development` in development mode and `production` otherwise), `.env.local`, `.env.<mode>`, `.env`. Because of `.gitignore` these files are not committed, while `.env.example` is. `npm run db:migrate`, `db:seed`, `db:backup` and `db:restore` read the `.env` file in the project root (if there is one), but not `.env.local` or the mode files; a value set in the shell takes precedence here too. If you put the setting in `.env.local`, give it in the shell for these commands (for example, in bash, `DATABASE_URL=file:./data/other.db npm run db:backup`) or put it in `.env`.

The single source of the list of variables is `src/config/env.ts` (name, default, description); `.env.example` mirrors it, and the test `tests/config-env.test.ts` keeps the two in step (it also checks that the source code uses no variable, and the launcher no `FILAMENT_CATALOG_*` name, that is not on the list). A new variable has to be added in both places.

The Windows package launcher does not read `.env` files, and the package contains none. It sets its own variables itself (`NODE_ENV`, `HOSTNAME`, `PORT`, `DATABASE_URL`, `UPLOAD_DIR`, `NEXT_TELEMETRY_DISABLED`), and these cannot be overridden from outside; it also sets `FILAMENT_CATALOG_ALLOW_QUIT` when it runs in the background. The data folder is given by `FILAMENT_CATALOG_DATA_DIR`. Of the app-specific variables the launcher reads only three from the environment: `FILAMENT_CATALOG_DATA_DIR` (the data folder), `FILAMENT_CATALOG_PORT` (a fixed port, 1024 to 65535) and `FILAMENT_CATALOG_NO_BROWSER` (`1` does not open a browser). The variables of the operating system itself (`LOCALAPPDATA`, `SystemRoot`, `ComSpec`) it uses to find the default data folder and to open the browser.
