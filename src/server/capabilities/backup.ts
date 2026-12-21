import { z } from "zod";
import { BACKUP_KEEP, BACKUP_MIN_INTERVAL_S, createBackup } from "../backup";
import { defineCapability } from "./types";

// The backup of the database, kept on the server (the `backups` folder next to the database file). There is no form action behind it:
// the interface downloads a copy through /api/backup, which keeps nothing. The rules (the rotation, the interval, the modes) live in
// server/backup.ts; this entry only names it.

export const backupCapabilities = [
  defineCapability({
    name: "backup_create",
    description:
      "Make a consistent copy of the database in the backups folder of the data folder, for example before a delete or an import. " +
      `At most ${BACKUP_KEEP} copies stay (a new one removes the oldest) and two calls must be ${BACKUP_MIN_INTERVAL_S / 60} minutes apart: ` +
      "a call that comes sooner is refused with rate_limited and the seconds to wait. The uploaded documents are NOT in the copy, " +
      "and restoring one is done by hand. The copy also holds the hashes of the access tokens, so restoring an old one brings back the tokens revoked since. The answer is the file name, the size, the time and the number of copies kept, never a path.",
    kind: "write",
    actions: [],
    input: z.object({}),
    run: () => createBackup(),
  }),
];
