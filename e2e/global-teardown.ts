import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Removes the temporary database and upload directory of the run. Only a directory this config created (named filament-e2e-* in the
// temp directory) is ever removed.
export default function globalTeardown() {
  const dir = process.env.E2E_DATA_DIR;
  if (!dir) return;
  const real = fs.existsSync(dir) ? fs.realpathSync(dir) : dir;
  const inTemp = real.startsWith(fs.realpathSync(os.tmpdir()) + path.sep) && path.basename(real).startsWith("filament-e2e-");
  if (inTemp) fs.rmSync(real, { recursive: true, force: true });
}
