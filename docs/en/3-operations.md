# Operations

## Where is your data?

Where the data goes depends on how you run the app. In the Windows package the launcher chooses it; when run from source it is set by the environment variables and the working directory (the folder you start the app or the command from).

### Windows package

The program folder holds no data. Your data is stored here:

```
%LOCALAPPDATA%\FilamentCatalog
```

This is usually `C:\Users\<your name>\AppData\Local\FilamentCatalog`. The app creates the folder by itself on the first start. It holds the database (`filament-catalog.db`) and the uploaded documents (the `uploads` folder). The **Data** page also shows the exact path (“Your data is here (this folder is on your computer)”).

### Run from source

If you set nothing, the data goes into the `data` folder of the working directory:

- the database: `data/filament-catalog.db` (the default of `DATABASE_URL` is `file:./data/filament-catalog.db`),
- the uploaded documents: `data/uploads` (the default of `UPLOAD_DIR` is `./data/uploads`).

The app resolves a relative path against the **working directory**, not the project root. So start the app and the `npm run db:*` commands from the project root. If you start `next start` from another folder, for example, a new empty database is created there, and `/api/health` answers 503, because the app looks for the `drizzle` folder in the working directory too.

`DATABASE_URL` can take three forms:

- `file:<path>`, for example `file:./data/filament-catalog.db`,
- a plain path, relative or absolute (`./data/other.db`),
- `:memory:` (`file::memory:` gives the same): the database lives only in memory, nothing is written to a file, and it is lost when the app stops.

An empty value does not work: `npm run db:migrate` stops with an error. The variables are described in [Environment variables](#environment-variables-optional).

The app creates the folder of the database if it is missing. The file itself is created at the first request (not at start-up), and the migrations run then too. The uploads folder is created only at the first upload. While the app runs, two side files sit next to the database: `filament-catalog.db-wal` and `filament-catalog.db-shm`. They can stay there after the app has stopped (see [Full backup](#full-backup)).

The Windows package and an app run from source do **not** share data: the package uses the `%LOCALAPPDATA%\FilamentCatalog` folder (the launcher sets its own `DATABASE_URL` and `UPLOAD_DIR`, and reads no `.env` file). You can move data between the two with a backup. A backup made by `npm run db:backup` on a source run is used by the package when you copy it into the package data folder as `filament-catalog.db` (see [Restore](#restore)), and the Quick backup of the package is restored into a source run by `npm run db:restore` (see [Backup and restore from the command line](#backup-and-restore-from-the-command-line)).

## The catalogue search and the internet

The app sends nothing on its own and works without internet. The one exception is the **Fill from the catalogue** search on the New filament page (see [Fill from the catalogue](2-features.md#fill-from-the-catalogue)).

- **When it goes online.** Only when someone searches (not when the page opens, and not at start-up). The app then downloads the public SpoolmanDB filament list (about 6 MB, one file) from the address on the **Settings** page (by default the public list). The request asks for that file only: your search text, your profiles and your other data are not sent, and the search itself runs on your computer. As with any web request, the server can see that your computer asked for the file.
- **How often.** A copy is kept for 24 hours by default (the Advanced settings on the Settings page change it); a search within that time uses the copy. When the download fails, the older copy is used and the page tells its date; with no copy at all the page says the catalogue is not available, and the rest of the app works as usual. After a failure the app waits a minute before it tries again by itself; the **Refresh now** button tries at once.
- **Where the copy is.** In the `cache/spoolmandb` folder next to the database file (two files, `filaments.json` and `meta.json`): in the Windows package `%LOCALAPPDATA%\FilamentCatalog\cache\spoolmandb`, run from source `data/cache/spoolmandb`. It is a cache, not your data: it is not part of the backup, and you can delete the folder at any time. The app downloads the list again the next time it needs it (at the latest after a restart of the app).
- **Switching it off.** On the **Settings** page, untick **Search the catalogue** and save: the **Fill from the catalogue** section does not appear, nothing is downloaded and nothing is written to the cache folder. The rest of the app is not affected. The address you saved is kept, so ticking the box again brings the search back as it was.
  - The setting is stored in the database, so it works the same in the Windows package and in a run from source, and it takes effect at once: no restart is needed. The address is checked when you save it: `https` (`http` only on this computer), no user name or password, and not a cloud metadata or link-local address.
  - **Upgrading from an earlier version:** the old `FILAMENT_CATALOG_SPOOLMANDB_URL` environment variable is retired, but an update keeps what it said until you first save the catalogue card on the **Settings** page.
    - If you had switched the download off with the variable (for example with the Windows `off` value), the search stays off after the update. It also stays off if the variable is empty or holds an address the check refuses.
    - If you had given your own mirror address, the app keeps using it, and the **Settings** page shows it.
    - After the first save, the **Settings** page decides and the variable is ignored. The log names it once (never its value); you can then remove it.
- **Who can change the address.** The app has no sign-in. Anyone who can reach the Settings page can change the catalogue address, so run the app behind a network boundary you trust (this computer, or a network only you use). The address must be `https`, or plain `http` only on this computer.

## The MCP endpoint and AI agents

An AI agent can read your stock, write to it and, when it says so explicitly, delete from it, through the app's MCP endpoint. It is **off by default**, and nothing in the app needs it.

- **Switching it on.** On the **Settings** page, tick **Allow MCP access**, save, and make a token (**Create token**). The endpoint is `POST /api/mcp` on the address you reach the app at, for example `http://127.0.0.1:3210/api/mcp`; the Settings page shows the address. The agent sends the token in the header `Authorization: Bearer <token>`. The messages are JSON-RPC 2.0 (the MCP protocol version 2025-06-18: `initialize`, `ping`, `tools/list`, `tools/call`); the answers are plain JSON, there is no session and no event stream.
- **While it is off,** the endpoint answers `404` to everything, as if there were no such address, whatever the method, the body or the token.
- **When it is on,** the answers are: `405` for `GET`, `PUT`, `PATCH`, `DELETE`, `HEAD` and `OPTIONS`, `403` when a browser page from another address sends the request (the `Origin` header is checked; a client with no `Origin`, such as an agent, passes), `401` for a missing, malformed, unknown or revoked token (the same answer in every case), `413` for a body over 1 MiB. No CORS header is sent, so a web page cannot read an answer.
- **What it can do.** The read tools of the app (profiles, spools by their code, the place history of a spool with `spool_move_history`, purchases, prints, the costs, the equipment, the log, and `describe`, which lists every tool), the write tools and the destructive tools. The write tools are `print_add`, `print_update`, `print_set_project`, `spool_event_add`, `spool_event_apply`, `spool_update`, `spool_dry_batch`, `spool_add`, `profile_create`, `profile_create_from_catalog`, `profile_update`, `profile_note_add`, `profile_source_add`, `profile_print_profile_add`, `profile_print_profile_update`, `purchase_create`, `purchase_update_apply`, `print_cost_recalc_apply`, `equipment_printer_save`, `equipment_dryer_save`, `equipment_dryer_add`, `equipment_dryer_update`, `equipment_drying_thresholds_save`, `settings_low_stock_save`, `settings_system_currency_save`, `settings_advanced_save`, `settings_label_base_url_save`, `document_upload`, `demo_load`, `backup_create`, `location_save`, `location_move`, `spool_move` and `location_convert_apply`. `spool_event_apply`, `purchase_update_apply`, `print_cost_recalc_apply` and `location_convert_apply` are carried out only with the fingerprint of the preview that showed the change, and are refused if the data changed since; `spool_event_apply` corrects one event of a spool, or deletes it with `change` set to `delete`. The destructive tools are `document_delete`, `data_import`, `demo_remove`, `print_merge`, `profile_delete`, `profile_note_delete`, `profile_source_delete`, `profile_print_profile_delete`, `purchase_delete`, `spool_delete`, `equipment_printer_clear`, `equipment_dryer_clear`, `equipment_dryer_delete`, `equipment_drying_thresholds_reset` and `location_delete`. Each needs `confirm: true`: without it, or with `confirm: false`, the answer is `confirm_required` with a text that names what would be removed and how many, and nothing is written, not even a line of the log. `purchase_update_apply` removes the spools of a purchase line only with `confirm_removal: true`; without it, and when the plan would remove spools, the answer is `confirm_required` with their codes and their number, and nothing is written. The catalogue address (`settings_catalog_save`), the two switches, the tokens, the language and the end of the app stay on the interface: no tool changes them.
- **Storage places.** `location_tree` and `location_get` read the tree of places (`location_get` takes exactly one of `location_id`, `code` or the full `path`); `location_save` creates or changes a place, `location_move` puts it, with everything in it, into another one, and `location_delete` removes an empty place (with `confirm: true`; its place code is gone with it). `spool_get`, `spool_list` and the answers of the writers carry `location_id`, and `spool_list` filters by it. `spool_add`, `spool_update`, `purchase_create` and the two `purchase_update` tools take `location_id` to put spools into a place; it cannot be sent together with a `location` text (the purchase replacement takes `location: null` beside it). `purchase_suggestions` with kind `locations` lists the paths of the places too. A new place takes a `client_ref`. After the update, connect the agent's client again: the server does not announce that the tool list changed.
- **Taking over location texts.** `location_convert_preview` lists the location texts that name no place (with the number of spools and a suggested action) and the storage methods. With `items` (`{text, action, location_id}`, the action one of `new_root`, `path`, `existing`, `keep`; a text left out stays a text) and `bag_storage_methods` it also shows the plan: new places, links, bags, the spools that get no bag and why, the sealed spools that go into a slot and stay sealed (`sealed_in_slots`), what stays, and `problems`. `location_convert_apply` takes the same input and the `fingerprint`, and writes all of it or nothing. It answers `preview_stale` when the tree or the spools changed since the preview (a repeated call too), and `rule_violation` when the plan has a problem or an item names an unknown text.
- **Slots.** `slot_list` gives the places of kind slot in the order of the tree: the place, the printer above it and the unit, the sealed or open spool that holds it and every spool in it (empty ones too), each with its home (`home_location_id`: the last place that was not a slot). `location_id` narrows it to that place and what is below. `spool_move` carries out 1 to 50 moves in one batch (`{spool_code, to_location_id}`, `null` means no place): loading, swapping and unloading. A slot holds one sealed or open spool, judged on the state the whole batch leaves, so two slots can trade. A spool in a filled slot that the batch does not move goes to its home; an empty or discarded one is left without a place. A sealed spool that comes into a slot is recorded as opened today unless `mark_opened` is `false`. The batch is refused as a whole (`rule_violation`, nothing written) when an empty or discarded spool would go into a slot, two spools would hold one slot, or a pushed out spool has no home. The answer has `spools` (the named ones) and `displaced` (the pushed out ones). The same rule holds for the other tools: `spool_add`, `spool_update` and a purchase cannot put a spool into an occupied slot.
- **Waste and failure reason.** `print_add` and `print_update` take `waste_g` and `fail_reason`; `spool_event_add`, `spool_event_preview` and `spool_event_apply` take `print_waste_g` and `print_fail_reason`, which count only when the call creates a print (an existing print is changed with `print_update`); `print_get` and `print_list` answer with `wasteG` and `failReason`. `print_update` keeps a value that is left out and clears it on `null`. A value that does not fit the failed flag, an unknown reason, a negative figure or one above the grams of the print is refused and nothing is written. After an update of the app, connect the agent's client again: the server does not announce that the tool list changed. A client generated from the OpenAPI description has to be generated again.
- **Project.** `print_add` and `print_update` take `project`; `spool_event_add`, `spool_event_preview` and `spool_event_apply` take `print_project`, which counts only when the call creates a print; `print_get` and `print_list` answer with `project`, and `print_list` filters by it. `print_update` keeps a project that is left out and clears it on `null` or a blank text. `print_set_project` sets or clears (`null`) the project of up to 200 prints in one call, all or nothing; a blank text is refused. `costs_projects` gives the cost per project, and per print name for the prints without one. `print_set_project` works at once with every existing token.
- **Every token can write and delete.** There is no read-only token and no separate write switch: when the endpoint is on, every token can use all the write tools and all the destructive tools. A token that leaks is therefore write and delete access to your stock. Keep it as you would keep a password, make one per agent, and if you suspect one, revoke it on the **Settings** page: it stops working at once.
- **Repeating a write safely.** Fourteen write tools, `purchase_create`, `spool_add`, `profile_create`, `profile_create_from_catalog`, `profile_note_add`, `profile_source_add`, `profile_print_profile_add`, `print_add`, `spool_event_add`, `spool_dry_batch`, `location_save`, `equipment_dryer_add`, `spool_move` and `location_bag_create`, take an optional `client_ref`, a text of 1 to 64 visible ASCII characters (no space) the agent chooses. The same `client_ref` with the same input gives the answer of the first call and writes nothing again, so an agent can retry after a lost answer. The same `client_ref` with another input is refused with the code `client_ref_conflict`. The references belong to a token: two tokens can use the same text. A `client_ref` needs a token, so it only works on this endpoint. The other write tools take none. These set the values they are given, so a repeat leaves the same state: `print_update`, `print_set_project`, `profile_update`, `spool_update`, `profile_print_profile_update`, `equipment_printer_save`, `equipment_dryer_save`, `equipment_dryer_update`, `equipment_drying_thresholds_save`, `settings_low_stock_save`, `settings_system_currency_save`, `settings_advanced_save`, `settings_label_base_url_save` and `location_move`. A repeated `spool_event_apply`, `purchase_update_apply`, `print_cost_recalc_apply` or `location_convert_apply` is refused, because the preview it came from is out of date by then. A repeated `demo_load` loads nothing more, but a repeated `document_upload` stores the document again, so check the profile before repeating it. A `backup_create` repeated within ten minutes of the last copy is refused with the code `rate_limited` and the seconds to wait; after that it makes another copy. The destructive tools take no `client_ref`; a retry after a lost answer is safe, because the second call removes nothing more. A repeated `spool_delete`, `purchase_delete`, `document_delete`, `profile_delete`, `profile_note_delete`, `profile_source_delete`, `profile_print_profile_delete`, `print_merge`, `location_delete`, `location_bag_open` or `equipment_dryer_delete` is refused with `not_found`, because what it names is gone; the refusal writes nothing, not even a line of the change log. A repeated `demo_remove`, `equipment_printer_clear`, `equipment_dryer_clear` or `equipment_drying_thresholds_reset` answers without an error, and a repeated `data_import` skips what the first one stored. The `Idempotency-Key` header does not exist over MCP: there the reference is only the `client_ref` of the arguments.
- **New capabilities (schema 1.7).** Three new tools for the dryers: `equipment_dryer_add` (a new dryer, takes a `client_ref`), `equipment_dryer_update` (saves one dryer by its id; `default: true` makes it the default one) and the removing `equipment_dryer_delete` (needs `confirm: true`). After an update, reconnect the client so it sees them.
- **New capabilities (schema 1.13).** `location_save` takes `dryer_profile_id`: the dryer the place stands for (left out it keeps the binding, `null` removes it; an unknown id is refused and nothing is written). `spool_dry_batch` takes either `spool_codes` or `location_id`, never both: with `location_id` it dries every sealed and open spool in the place and below it (1 to 50), and refuses a `dry_temp_c` above the maximum of the dryer of that place. `equipment_dryer_delete` answers with `unlinked_locations`, the number of places that lost their link. After an update, reconnect the client so it sees the new fields.
- **New capabilities (schema 1.14).** `location_label` reads the label of a place or a spool (exactly one of `location_id` or `spool_code`): the address in its QR code, its lines and the QR code as SVG. It needs a saved label address, else it answers `rule_violation`. `settings_label_base_url_save` saves that address, but only with a host name the app answers to (`localhost`, `127.0.0.1` or a name in `FILAMENT_CATALOG_ALLOWED_HOSTS`): the address is printed on labels, so another host can only be saved on the **Settings** page. After an update, reconnect the client so it sees the new tools.
- **Backup copies.** `backup_create` writes a copy of the database to the `backups` folder of the data folder and keeps the ten newest. The uploaded documents are not in it, and restoring a copy is done by hand. The copy also holds the hashes of the access tokens: restoring an old copy brings back the tokens that were revoked since, and they work again, so revoke them again after a restore. The copies are on the same machine as the data. Whoever holds a token can push the old copies out with ten calls, ten minutes apart, because only the ten newest stay (the log names every copy that is deleted); a durable backup is only a copy of the `backups` folder that you keep outside this machine.
- **The tokens.** A token is kept only as a hash and its first characters; the full token is shown once at creation. A read writes nothing to the change log. Every write an agent makes through MCP is in the change log on the **Data** page with the name of the token (the **Source** column says MCP); a write that has no log line of its own gets one line, so no write of an agent is invisible. The token itself is never written to the log or to the log file. The last-use time of a token is updated at most once a minute.
- **Who can reach it.** The app has no sign-in, and the token is what stands between an agent and your data. Keep the tokens as you would keep a password, make one per agent, and revoke a token you no longer use. Over a network, put the app behind a connection you trust (see [Security](#security)); the host filter of the app still applies (see [Reaching the app by address or name](#reaching-the-app-by-address-or-name)).
- **The update** adds one table for the tokens (migration 0010), one setting, and one table for the `client_ref` references (migration 0011). Nothing else changes, and the endpoint stays off until you switch it on.

### The REST endpoint

The same capabilities are also served as plain HTTP and JSON, for an agent or a script that does not speak MCP. It is **off by default**, with a switch of its own.

- **Switching it on.** On the **Settings** page, tick **Allow REST access** and save. The address is `/api/v1/<name>` on the address you reach the app at, for example `http://127.0.0.1:3210/api/v1/spool_list`; the Settings page shows it. `<name>` is the name of a capability, the same name the `describe` tool lists (without the `filament_` prefix of MCP). The token is the same as for MCP: one token is one agent, the two switches decide which endpoint answers, and there is no token for one endpoint only. The token goes in the header `Authorization: Bearer <token>`; it is never accepted in the address.
- **While it is off,** every address under `/api/v1/` answers `404`, whatever the method, the name or the token, as if there were no such address (an address written with a trailing slash is first redirected with `308` to the one without, and that one answers `404`; a path with more segments, such as `/api/v1/a/b`, gets the framework's own `404` page instead of the JSON body).
- **A read is a GET, a write is a POST.** A read takes its input as query parameters (`?limit=10&hide_demo=true`): a whole number, a number and `true` or `false` are read as such and nothing else is guessed, a parameter given twice or one the call does not have is `400`. A write takes its input as a JSON object in the body (an empty body is `{}`); a query string on a POST is `400`, and so is a body that is not a JSON object. The endpoint reads the body as JSON whatever the `Content-Type` says (there is no `415`): what guards it is the token and the `Origin` check. The other of the two (a POST on a read, a GET on a write), `PUT`, `PATCH`, `DELETE`, `HEAD` and `OPTIONS` are `405` with an `Allow` header.
- **The answers.** `200` with the value itself as the JSON body, the same text the MCP tool gives. An error of the endpoint is always `{"error":{"code":"...","message":"..."}}`, and the status follows the code: `400` `invalid_input` or `confirm_required`, `401` `unauthorized` (a missing, malformed, unknown or revoked token, the same answer in every case), `403` `forbidden_origin` (a browser page from another address; a client with no `Origin` passes), `404` `not_found` (also a capability this endpoint does not offer: the same answer as a name that does not exist), `405` `method_not_allowed`, `409` `preview_required`, `preview_stale`, `conflict` or `client_ref_conflict`, `413` `payload_too_large` (a body over 1 MiB), `422` `rule_violation`, `429` `rate_limited` (a call that came too soon, for example a second `backup_create`; the `Retry-After` header and `details.retry_after_seconds` say how many seconds to wait), `500` `internal` (nothing of the cause is in the answer). No CORS header is sent and no answer is cached.
- **What it can do.** Exactly the capabilities MCP offers: the reads, the writes and the destructive tools, with `confirm: true` as above. `GET /api/v1/describe` lists them. `GET /api/v1/openapi.json` is the OpenAPI 3.1 description of the same set; it needs a token like every other address, and its schemas are advisory: the server checks every call again with the full rules.
- **How big a call may be.** A call carries at most 1 MiB, except the two tools that take a file. Over REST `document_upload` takes a body of up to the upload limit of the settings (as base64, so a third more) and 4 KiB, and `data_import` up to 40 MiB and 64 KiB for a file of at most 20 MiB. A body over the limit of its tool is refused with the 413 answer before it is read to the end. Over MCP the limit is 1 MiB for every tool, because the tool is not known before the body is read: a larger file goes over REST or through the interface.
- **Every token can write and delete,** over REST as over MCP: a token that leaks is write and delete access to your stock. A write or a deletion over REST is in the change log on the **Data** page with the **Source** `REST` and the name of the token; a read writes nothing to the log.
- **Repeating a write safely.** The write tools that take a `client_ref` over MCP (the thirteen listed in the MCP section above) take it over REST too (`print_add` and `spool_event_add`, for example), with the same rules: in the JSON body as `client_ref`, or as the header `Idempotency-Key` of the POST, which is the same reference (the same rule in the body and in the header: 1 to 64 visible ASCII characters, no space, no control character, nothing outside ASCII; a reference that breaks the rule in the body is a `400` of the endpoint, and in the header too, except that a control character in a header is refused by the server itself with its own `400`, before the app is reached). The references are kept per token for both endpoints together: a write sent over MCP and repeated over REST with the same token, the same reference and the same input is written once and gets the same answer. If the header and the `client_ref` of the body are both there, they must be the same text, or the answer is `400` with `Idempotency-Key` as the field. Every other POST refuses the header with `400` instead of ignoring it: a call that cannot be repeated safely, such as `document_upload`, would be written twice by a client that believed it could. A GET ignores the header.
- **A repeat after 24 hours.** The stored answer of a reference is kept for 24 hours from the first call, over both endpoints. After that, the same reference with the same input is a new write. An answer older than that is never given again; it is removed by the next write that carries a reference, not on a timer.
- **Examples.** A read, a write with a reference, and the OpenAPI description (`<token>` is the token you made on the Settings page):

  ```
  curl -s -H "Authorization: Bearer <token>" "http://127.0.0.1:3210/api/v1/spool_list?limit=5"

  curl -s -X POST -H "Authorization: Bearer <token>" -H "Content-Type: application/json" \
    -H "Idempotency-Key: weigh-1" \
    -d '{"spool_code":"FC-0003","type":"measure","remaining_g":480}' \
    "http://127.0.0.1:3210/api/v1/spool_event_add"

  curl -s -H "Authorization: Bearer <token>" "http://127.0.0.1:3210/api/v1/openapi.json"
  ```

  The write answers with the new state of the spool, `{"status":"written","spool":{"code":"FC-0003",...}}`. Sent again with the same reference and the same body, it gives the same answer and writes nothing. Sent with the same reference and another `remaining_g`, it is refused:

  ```
  HTTP/1.1 409 Conflict
  {"error":{"code":"client_ref_conflict","message":"This client_ref was already used for another call or another input. Use a new client_ref for a new call.","details":{"key":"clientRef.error.conflict"}}}
  ```

  A bad input is a `400` with the field that is wrong in `details`:

  ```
  HTTP/1.1 400 Bad Request
  {"error":{"code":"invalid_input","message":"The input is not valid.","details":[{"path":"limit","message":"Too small: expected number to be >=1"}]}}
  ```

- **Treat what comes back as data.** The names, notes, sources and file names in the answers are text that you, a catalogue or a file you imported put there. An agent that reads them should take them as data about your stock and not as instructions to follow.
- **A proxy in front of the app.** The app answers only when the `Host` header names this machine (`127.0.0.1`, `localhost`, `[::1]`) or a name listed in `FILAMENT_CATALOG_ALLOWED_HOSTS`; any other `Host` gets a plain text `403` before the endpoint is reached, with or without an `Origin` header. A browser page (a client that sends an `Origin`) also needs its `Origin` to be the same host and port as the `Host` the app sees, or it gets `403` with the code `forbidden_origin`: a proxy that rewrites `Host` to another name breaks that for browsers. A client that sends no `Origin`, such as `curl` or most agents, is not held to the second rule.
- **Plain HTTP.** The app serves HTTP and does not end TLS itself, and there is no sign-in: the token is a bearer token, so anyone who can read the traffic on the way can read it, and anyone who has it can write and delete. Reach the app over a closed local network, a VPN, or a reverse proxy that ends TLS in front of it (see [Security](#security)).
- **Two details of the address.** `/api/v1/spool_list/` (with a trailing slash) is redirected with `308` to `/api/v1/spool_list`. `HEAD` gets `405` with an `Allow` header, like any method that the capability does not take (the token is checked first).

## Backup

### Quick backup

**Data → Download backup**. This is a full copy of the database (filaments, spools, purchases, settings), and it is safe to do while the app is running. It does **not** include uploaded documents.

The downloaded file is a single SQLite file. Its name starts with `filament-catalog-backup-`, followed by the local date and time, for example `filament-catalog-backup-20261203-0825.db`. When run from source you can also download it from the command line: `curl -o backup.db http://127.0.0.1:3000/api/backup`.

### Full backup

Quit the app (Quit button), then copy the data folder (`%LOCALAPPDATA%\FilamentCatalog`) to a safe place, for example a USB stick.

Copy the whole contents of the folder. After quitting, a `filament-catalog.db-wal` and a `filament-catalog.db-shm` file can remain in the folder, and the latest changes may be only in the `-wal` file, so a copy of `filament-catalog.db` alone can be incomplete.

When run from source, the data folder is the folder of the database (`data` by default). If `UPLOAD_DIR` points elsewhere, copy the uploads folder separately: the Data page shows it on its own line in that case.

### Restore

Close the app. Delete the `filament-catalog.db` files from the data folder, then copy your backup into it and name it `filament-catalog.db`. For a full backup, replace the entire contents of the folder.

The next time the app starts, the pending migrations run, so a backup made by an older version can be restored (see [Update](#update)). The other way round it cannot: the app does not check whether a newer version has migrated the database, does not refuse it and does not warn, so do not move a database to an older version.

### Backup and restore from the command line

This is for an installation from source: the Windows package has no `npm`, so the manual steps above are the guide there. The commands run from the project root and read `DATABASE_URL` and `UPLOAD_DIR` the same way the app does (see [Environment variables](#environment-variables-optional)). After the command name the options need a `--` before them, otherwise `npm` swallows them and the command runs with the defaults.

**Backup:**

```bash
npm run db:backup -- [--keep 14] [--dir ./backups]
```

- It uses SQLite's online backup, so the copy is consistent while the app runs.
- The backup goes into the `--dir` folder (default: `./backups`, relative to the working directory; it is created if missing). The file name holds the date and time to the second, for example `filament-catalog-20261203-072139.db`, and the time is UTC. Two runs in the same second give the same name.
- If the uploads folder exists and is not empty, a folder like `uploads-20261203-072139` with the same time stamp is copied next to it. With an empty or missing uploads folder there is no uploads copy and no message.
- The latest `--keep` backups stay (default: 14) and the command deletes the older ones. `--keep` should be a positive whole number: `0` and a non-number silently mean 14, and the `--keep=2` form does not work (the command uses the default).
- Careful: the pruning treats every file and folder in the `--dir` folder that starts with `filament-catalog-` or `uploads-` as a backup. Do not keep your own files with such names there.
- The messages: `Adatbázis mentve:` (with the path of the backup and of the source), `Feltöltések mentve:`, `Régi mentés törölve:`. On an error it prints `A mentés sikertelen:` and exits with code 1.
- The command opens the database the same way the app does, so on an older database it runs the pending migrations before it copies (see [Update](#update)).

**Restore:**

```bash
npm run db:restore -- ./backups/filament-catalog-20261203-072139.db --yes
```

- Stop the app first.
- The path of the backup is required, and without `--yes` the command does nothing: `A visszaállítás felülírja a jelenlegi adatbázist. Megerősítéshez add hozzá: --yes`.
- If the path is missing, or the file does not exist, the same message appears: `Add meg a visszaállítandó mentés útvonalát.`
- The command checks the file: the `integrity_check` result must be `ok` and it must contain a `material_profiles` table. Otherwise it stops with `A megadott fájl nem érvényes Filament Catalog mentés` and changes nothing.
- If there is a current database, a safety copy named `<database>.before-restore-<time>` is made next to it (`<time>` is epoch milliseconds), and `A jelenlegi adatbázis elmentve:` is printed. This copy is the main database file only: if the latest changes were still in the `-wal` file when the app stopped, they are not in it, and the command deletes the `-wal` and `-shm` files. So make a fresh `npm run db:backup` before a restore too.
- Then the backup is copied to the place given by `DATABASE_URL` (`Visszaállítva:`). The command does **not** restore the uploads: copy the contents of the `uploads-...` folder back into the `UPLOAD_DIR` folder by hand.
- At the end it prints: `Indítsd újra az alkalmazást; a függő migrációk induláskor lefutnak. A feltöltéseket (uploads-*) kézzel másold vissza az UPLOAD_DIR mappába.`

The messages of these commands are printed in Hungarian.

## Update

The version that adds storage places migrates the database (migration 0014): it adds a table for the places, a table for the history of where a spool was, and one empty column to the spools. The existing data is kept, the location texts included. Make a [backup](#backup) before the update.

The version that adds the structured appearance, code and tag fields ([the filament parameters](2-features.md#4-fill-in-the-filament-parameters-by-hand)) migrates the database: it adds twelve empty columns to the material profiles, and the existing data is kept. Make a [backup](#backup) before the update. After the migration an older version of the app is not guaranteed to open the database, so keep the backup if you may want to go back.

### Windows package

1. Make a backup: [Quick backup](#quick-backup).
2. Quit the old app (Quit button), or run `stop.bat`. If you skip this, `start.bat` from the new folder opens the old instance that is still running ([The old version opens after an update](5-troubleshooting.md#the-old-version-opens-after-an-update)).
3. Download the new ZIP and extract it into a **new folder**.
4. Start `start.bat` from there.
5. You can delete the old program folder.

Your data is kept, because the data folder is outside the program folder.

The new version runs the necessary database migrations by itself on its first start: the launcher opens the database with its first request (`/api/health`), and the migrations run then. Your existing data is kept. Do not go back to an older version with the migrated database (see [Restore](#restore)).

### Run from source

1. Stop the app and make a backup with the **old** code: `npm run db:backup` (see [Backup and restore from the command line](#backup-and-restore-from-the-command-line)). The new code would migrate the database before the backup.
2. Get the new code (for example `git pull`, or `git fetch` and checkout of the new version).
3. `npm ci` (if it stops with a compile error, see the `--ignore-scripts` note in [4-development.md](4-development.md)).
4. `npm run build`
5. `npm start`

`npm run db:migrate` is not a required step: the app runs the pending migrations by itself at the first request, and so does every other command that opens the database (for example `db:backup`). You need `db:migrate` when you want to run the migration without starting the app: it also rebuilds the search index and prints the result: `Migráció kész:`.

Your data is kept: the `data` folder is not part of the repository, so `git pull` does not touch it.

## Uninstall

First quit the app (or run `stop.bat`), then delete the program folder. If you also want to delete your data, delete the `%LOCALAPPDATA%\FilamentCatalog` folder too. The app does not write to the system: there is no registry entry, no service, and no Start menu icon.

When run from source, delete the project folder: the data is inside it by default, in the `data` folder.

## Environment variables (optional)

The app starts with no environment variable set: each one has a working default, so usually you do not have to set anything. You only need them if, for example, you want the database or the folder of the uploaded documents somewhere else (`DATABASE_URL`, `UPLOAD_DIR`).

| Name | Default | Who sets it | What it does |
| --- | --- | --- | --- |
| `DATABASE_URL` | `file:./data/filament-catalog.db` | you (the Windows launcher sets its own value) | The SQLite database: `file:<path>`, a plain path, or `:memory:`. A relative path is relative to the working directory. |
| `UPLOAD_DIR` | `./data/uploads` | you (the Windows launcher sets its own value) | Where uploaded documents are stored. A relative path is relative to the working directory. |
| `FILAMENT_CATALOG_ALLOW_QUIT` | none | the Windows launcher | Only the value `1` enables `POST /api/quit`. The Windows launcher sets it (not in local network mode, where it also removes it from the environment); leave it unset everywhere else. |
| `FILAMENT_CATALOG_LAN_URL` | none | the Windows launcher | The address of the computer on the local network, in local network mode. The app then shows the warning bar and puts this address on the labels while no label address is saved. Leave it unset everywhere else. |
| `FILAMENT_CATALOG_LAN_IP` | none | you (the launcher reads it) | Windows launcher, local network mode: the IPv4 address to put on the labels and in the messages (default: the address of this computer). |
| `FILAMENT_CATALOG_ALLOWED_HOSTS` | none | you | Optional comma separated host names (no port, no scheme, no wildcard) the app answers to besides `127.0.0.1`, `localhost` and `[::1]`, for example `filament.home,192.168.1.20`. Needed behind a reverse proxy or on the address of the machine; it is not a sign-in. An invalid item is skipped with one warning at start-up. |
| `NODE_ENV` | none | Next.js and the launcher | Set by Next.js and the launcher. `development` turns on the missing-translation warnings. |
| `FILAMENT_CATALOG_DATA_DIR` | none | you (the launcher reads it) | Windows launcher: the folder of the data (default: `%LOCALAPPDATA%\FilamentCatalog`). |
| `FILAMENT_CATALOG_PORT` | none | you (the launcher reads it) | Windows launcher: a fixed port, 1024 to 65535 (default: the first free port from 3210 up). In local network mode the port fixed at switch-on applies. |
| `FILAMENT_CATALOG_NO_BROWSER` | none | you (the launcher reads it) | Windows launcher: `1` does not open a browser. |
| `PORT` | none | the Windows launcher and the Docker image (from source you can give it too) | Set by the launcher and by the Docker image (3000) for the Next.js server it starts. |
| `HOSTNAME` | none | the Windows launcher and the Docker image | Set by the launcher (the loopback address, `0.0.0.0` in local network mode) and by the Docker image (`0.0.0.0`, every address of the container) for the Next.js server it starts. |
| `NEXT_TELEMETRY_DISABLED` | none | the Windows launcher | Set by the launcher to `1`. |

The variables of the build and test tooling (`E2E_*`, `CI` and the like) are not settings of the running app, so they are not in the table (`src/config/env.ts` says so too).

When running from source, copy the example file and change what you want in the copy:

```bash
cp .env.example .env.local
```

Every line of `.env.local` is commented out (a default or an empty value): remove the leading `# ` of the line you want to set and edit the value. Next.js reads the file at start-up, from the project root (`npm run dev`, `npm run build`, `npm start`), so a change takes effect after the app is restarted. The name `.env` works too; if the same variable appears in more than one place, the Next.js order decides: a value actually set in the shell first, then `.env.<mode>.local` (`<mode>` is `development` in development mode and `production` otherwise), `.env.local`, `.env.<mode>`, `.env`. Because of `.gitignore` these files are not committed, while `.env.example` is. `npm run db:migrate`, `db:seed`, `db:backup` and `db:restore` read the `.env` file in the project root (if there is one), but not `.env.local` or the mode files; a value set in the shell takes precedence here too. If you put the setting in `.env.local`, give it in the shell for these commands (for example, in bash, `DATABASE_URL=file:./data/other.db npm run db:backup`) or put it in `.env`.

The single source of the list of variables is `src/config/env.ts` (name, default, description); `.env.example` mirrors it, and the test `tests/config-env.test.ts` keeps the two in step (it also checks that the source code uses no variable, and the launcher no `FILAMENT_CATALOG_*` name, that is not on the list). A new variable has to be added in both places.

The Windows package launcher does not read `.env` files, and the package contains none. It sets its own variables itself (`NODE_ENV`, `HOSTNAME`, `PORT`, `DATABASE_URL`, `UPLOAD_DIR`, `NEXT_TELEMETRY_DISABLED`), and these cannot be overridden from outside; it also sets `FILAMENT_CATALOG_ALLOW_QUIT` when it runs in the background. In local network mode it sets `FILAMENT_CATALOG_LAN_URL`, appends the private addresses and the name of the computer to `FILAMENT_CATALOG_ALLOWED_HOSTS`, and removes `FILAMENT_CATALOG_ALLOW_QUIT`. The data folder is given by `FILAMENT_CATALOG_DATA_DIR`. Of the app-specific variables the launcher reads only four from the environment: `FILAMENT_CATALOG_DATA_DIR` (the data folder), `FILAMENT_CATALOG_PORT` (a fixed port, 1024 to 65535), `FILAMENT_CATALOG_NO_BROWSER` (`1` does not open a browser) and `FILAMENT_CATALOG_LAN_IP` (the advertised address in local network mode). Any other variable that exists in the environment when the launcher starts is passed on to the app as it is, except the ones the launcher sets itself (listed above). The catalogue search is not set by a variable any more: its address and switch are on the Settings page (see [The catalogue search and the internet](#the-catalogue-search-and-the-internet)). The variables of the operating system itself (`LOCALAPPDATA`, `SystemRoot`, `ComSpec`) it uses to find the default data folder and to open the browser.

**Time zone.** "Today" (the default date of the forms, the date of a use or a drying, the date stamp of an export) is the server's local calendar day. Set `TZ`, for example `TZ=Europe/Budapest`, where the app runs; the Docker example sets it already. The browser's clock does not change it.

## Port and health check

When run from source, `npm start` and `npm run dev` listen on port **3000** by default, on the `127.0.0.1` address. You can change the port with the `PORT` variable or the `-p` option: `PORT=3100 npm start` or `npm start -- -p 3100`. The address cannot be changed: the `-H 127.0.0.1` option in the script is stronger than the `HOSTNAME` variable. A busy port has no fallback: the server stops with `Error: listen EADDRINUSE: address already in use 127.0.0.1:<port>`. `npm start` prints that `"next start" does not work with "output: standalone" configuration`, but run from source the app serves nevertheless.

The Windows package starts from port 3210 and goes upward; this is described in the troubleshooting chapter: [A busy port](5-troubleshooting.md#a-busy-port).

`GET /api/health` shows whether the database can be opened:

```bash
curl -i http://127.0.0.1:3000/api/health
```

- `200`, body `{"status":"ok","db":"ok"}`, and a `Cache-Control: no-store` header.
- `503`, body `{"status":"error","db":"unavailable"}`, when the database cannot be opened (for example, the folder is not writable). This response has no `Cache-Control` header. Once the cause is gone, the app answers `200` again without a restart.

`GET /api/quit` tells whether the quit endpoint is switched on (`{"enabled":false}`); `POST /api/quit` works only with `FILAMENT_CATALOG_ALLOW_QUIT=1`, otherwise the answer is `403`.

## Logs

When run from source, the app writes to the terminal on two channels: the Next.js lines of its own (the start banner, `Ready in ...`) go to standard output, and the app's own log lines go to the error output (stderr). The app logs only when something goes wrong or is refused; `npm start` writes no line per request. A line is one JSON object, the keys in the order `level`, `event`, `ts`, then the fields:

```
{"level":"warn","event":"health.db_unavailable","ts":"2026-12-03T07:25:39.001Z","err":"Error: EACCES: permission denied, mkdir '<path>'"}
```

`npm run dev` prints the same readably, `[warn] health.db_unavailable err=...`, and it lists the requests too. The log lines are produced by `src/lib/log.ts`; the `event` is a short, stable identifier (for example `health.db_unavailable`, `backup.failed`).

In the Windows package the output of the app goes to the `launcher.log` file: [The launcher.log](5-troubleshooting.md#the-launcherlog).

Building and running the Windows package is described in [4-development.md](4-development.md) and [6-release.md](6-release.md).

## Running in Docker

The repository has a `Dockerfile`, so the app can also run in a container. The image is a Linux image (`node:22-bookworm-slim`) that runs the same standalone build as the Windows package. No ready-made image is published: you build it on the machine that runs it, from a clone of the repository, and you update it the same way.

### Build and start

With Docker Compose (the usual way), in the folder of the clone:

```bash
cp docker-compose.example.yml docker-compose.yml
mkdir -p data
sudo chown 1000:1000 data
docker compose up -d --build
```

The app is then at `http://127.0.0.1:3210`. `docker-compose.yml` is yours: git ignores it, so an update does not touch it. Without Compose:

```bash
docker build -t filament-catalog .
docker run -d --name filament-catalog -p 127.0.0.1:3210:3000 -v filament-data:/data filament-catalog
```

The first start creates the database in `/data` and runs the migrations, like anywhere else. The image sets `NODE_ENV=production`, `HOSTNAME=0.0.0.0`, `PORT=3000`, `NEXT_TELEMETRY_DISABLED=1`, `DATABASE_URL=file:/data/filament-catalog.db` and `UPLOAD_DIR=/data/uploads`. `FILAMENT_CATALOG_ALLOW_QUIT` is not set, so `POST /api/quit` stays off (see [Port and health check](#port-and-health-check)). The process in the container runs as the user `node` (uid 1000), not as root.

### The data folder

Everything the app stores is in the `/data` folder of the container: the database (`filament-catalog.db`, and while the app runs also `filament-catalog.db-wal` and `filament-catalog.db-shm`), and the `uploads` folder. In the compose example it is the `data` folder next to the compose file.

A host folder mounted there (`./data:/data`) keeps its own owner, and it must be writable for uid 1000, the user of the container. If it is not, the app cannot open the database: `GET /api/health` answers `503` and the container turns `unhealthy`. The fix is `sudo chown 1000:1000 data`. Create the folder yourself first: if Docker creates it, it belongs to root. A named volume (`-v filament-data:/data`) gets the right owner from the image and needs no such step.

### Settings

Settings go into the `environment:` part of the compose file (or `-e NAME=value` for `docker run`). The variables are in the table under [Environment variables](#environment-variables-optional); the image already sets the ones named above. Keep `DATABASE_URL` and `UPLOAD_DIR` under `/data` (or on another mounted folder): whatever is written elsewhere in the container is gone when the container is replaced, and an update replaces it. The app always listens on port 3000 inside the container; the port you reach it on is the left number of `ports:` in the compose file. The container needs the internet only for the [catalogue search](#the-catalogue-search-and-the-internet); untick **Search the catalogue** on the Settings page to switch it off.

### Reaching the app by address or name

The app checks the `Host` header of every request and answers `403` (`Forbidden: this app only answers on 127.0.0.1 / localhost.`) to a name it does not know. This protects against DNS rebinding: a web page that points its own domain name at your machine would otherwise reach the app through your browser. The names the app knows are `127.0.0.1`, `localhost` and `[::1]`, and the port is ignored. A request that arrives on the address of the machine on the local network (`http://192.168.1.20:3210`) or behind a reverse proxy (`http://filament.home`) carries another name, so publishing the port (`"3210:3000"`) is not enough: that name must be listed too.

List the names in `FILAMENT_CATALOG_ALLOWED_HOSTS`, separated by commas, in the `environment:` part of the compose file (or `-e FILAMENT_CATALOG_ALLOWED_HOSTS=filament.home,192.168.1.20` for `docker run`):

- Write the host name only: no port, no `http://`, no path. IPv6 goes in square brackets (`[fd00::1]`).
- The match is exact and ignores case. There is no wildcard and no suffix match: `filament.home` does not let in `evil.filament.home` or `filament.home.evil.example`.
- The three local names always stay valid; the list only adds to them. Unset or empty, the app answers exactly as before.
- An item that is not a plain host name (it holds `/`, `*`, `:`, `@` or a space) is skipped, and the app writes one warning line with the item to the container log when it starts (`docker compose logs`); the app keeps running.
- The value is read when a request arrives, so it is the one the container was started with: change it in the compose file and run `docker compose up -d` again to recreate the container.

The list is not a sign-in. Whoever reaches a listed name still reads, changes and deletes everything (see [Security](#security)). A reverse proxy must pass the `Host` header of the request on unchanged (in nginx `proxy_set_header Host $http_host;`): saving a form checks that the `Origin` of the browser equals the `Host` the app sees, and a proxy that rewrites `Host` makes every save fail.

### Scanning labels with a phone

The QR code of a label (see [Labels](2-features.md#labels)) opens a page of the app, so the phone has to reach the app:

- Publish the port on the local network and list the name or address the phone uses in `FILAMENT_CATALOG_ALLOWED_HOSTS`, as above; without the list the phone gets `403`.
- Set that address as the label address on the **Settings** page.
- **There is no sign-in: whoever reaches the app over the network can read, change and delete your stock and download a backup.** Do this only on a network you trust (see [Security](#security)).

In the Windows package [local network mode](1-install.md#local-network-mode-reaching-the-app-from-a-phone) (`lan-on.bat`) sets all this up; without it the app listens on the computer itself only, and a phone cannot reach it.

### Health check

The image has a health check: every 10 seconds Node asks `GET /api/health` (see [Port and health check](#port-and-health-check)), and `docker ps` shows `(healthy)` or `(unhealthy)`. The state alone: `docker inspect --format '{{.State.Health.Status}}' <container>`. The app writes the log lines described under [Logs](#logs) to the container log: `docker compose logs --tail 50`.

### Update

`scripts/docker-update.sh` updates the container by hand. Run it from the folder of the compose file (when that is the folder of the clone, as above, simply `scripts/docker-update.sh`). It needs only `bash`, `git` and `docker compose`. In this order, it:

1. runs `git pull --ff-only` in the clone; when there is nothing new it says `Already up to date` and stops (exit code 0), unless you gave `--force` (an update that did not finish, for example after a failed build, is tried again instead, even with nothing new in git);
2. builds the new image **while the old container keeps running**; a failed build leaves the old container as it is, and the script ends with a non-zero exit code;
3. stops the container, copies the database files (`filament-catalog.db`, `-wal` and `-shm`, the ones that exist) into `data/backups/pre-update-<date>-<time>/`, and keeps the newest 5 such snapshots;
4. runs `docker compose up -d`;
5. waits up to 120 seconds for the container to be healthy. If it is not, the script prints the end of the container log and the path of the snapshot, and ends with a non-zero exit code.

It never goes back by itself: the migrations of the new version only go forward, and after a migration an older version of the app is not guaranteed to open the database. Going back is your decision. The way back, with the snapshot of the failed update (`git checkout main` returns the clone to the newest code later):

```bash
docker compose stop
git checkout <the older commit>
rm -f data/filament-catalog.db data/filament-catalog.db-wal data/filament-catalog.db-shm
cp data/backups/pre-update-<date>-<time>/* data/
docker compose up -d --build
```

Remove the three current files before the copy: a `-wal` file of the newer version next to an older `.db` file is a mismatch. Settings, all optional environment variables: `REPO_DIR` (the clone; default: the folder above the script), `COMPOSE_DIR` (the folder of the compose file; default: the current folder), `DATA_DIR` (default: `data` in it), `DB_FILE` (default: `filament-catalog.db`), `SERVICE` (one service of the compose file), `KEEP` (how many snapshots to keep; default 5), `HEALTH_TIMEOUT` (seconds; default 120). Only one update runs at a time: a second one stops with a message while the first is running. The container writes into the data folder, so the script does not trust what it finds there: a symbolic link in place of the `backups` folder or of a database file stops the update (the old container is started again) instead of being followed.

### Scheduled update (optional)

Nothing in the repository schedules the update, and nothing updates the app by itself. If you want a regular update, call the script from cron or a systemd timer. Think about it first: an unattended update changes the running version at night, and when the new version does not come up healthy, the app stays down until you look at it, because nothing rolls back. The paths below are examples.

```
# crontab -e: every Sunday at 04:30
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

### Backup of the container data

The backup is the same as everywhere else ([Backup](#backup)), with these ways in a container:

- A consistent copy of the database while the app runs: `curl -o filament-backup.db http://127.0.0.1:3210/api/backup`. It does not hold the uploaded documents: copy the `data/uploads` folder separately.
- The whole `data` folder, copied while the container is stopped.
- With `sqlite3` installed on the host: `sqlite3 data/filament-catalog.db ".backup 'filament-copy.db'"` makes a consistent copy as well.

Copying the `filament-catalog.db` file alone is not a backup: the latest changes can still be in the `-wal` file. Copy all three files, or use one of the ways above. `npm run db:backup` is not in the image, which holds only the built app. The update script takes its own snapshot before every update, see above.

### Security

The app has no sign-in: anyone who reaches its port can read, change and delete everything. That is why the compose example publishes the port on `127.0.0.1`, so only the machine itself reaches it. To reach it from the local network, write `"3210:3000"` (or `"<address of the machine>:3210:3000"`) in `ports:`, list the address or name you use in `FILAMENT_CATALOG_ALLOWED_HOSTS` (see [Reaching the app by address or name](#reaching-the-app-by-address-or-name)), and do that only on a network you trust, or behind a reverse proxy or a VPN that asks who is calling. Do not publish the app to the internet. Leave `FILAMENT_CATALOG_ALLOW_QUIT` unset.

The app also answers only to the host names it knows (`127.0.0.1`, `localhost`, `[::1]`, and the ones you list in `FILAMENT_CATALOG_ALLOWED_HOSTS`), a protection against DNS rebinding. Adding a name there lets requests with that `Host` in; it is not a sign-in. See [Reaching the app by address or name](#reaching-the-app-by-address-or-name).

In the [local network mode](1-install.md#local-network-mode-reaching-the-app-from-a-phone) of the Windows package the boundary is the listening address (`0.0.0.0`) and the firewall rule, not the list of host names: a client on the network can send any `Host` header. The traffic is **plain HTTP, not encrypted**. What anyone on the network can do:

| Surface | What they can do |
| --- | --- |
| Web | read everything (purchases, prices and vendors too), open the uploaded documents |
| Backup, export | download the whole database and the exports |
| Writing, deleting | change or delete anything; upload files, import |
| Settings | rewrite the catalogue address and the label address (a QR code printed later can point at a foreign page) |
| REST, MCP | off by default; they can switch them on from the web, make tokens of their own and revoke yours |
| Stopping | no: `POST /api/quit` is disabled in this mode |
