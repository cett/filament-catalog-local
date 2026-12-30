// The copy of the build output into the Windows package (scripts/win/copy-standalone.cjs). The build puts links to packages
// under .next/node_modules; the ZIP is written from a list in which anything that is not a directory is read as a file, so
// a link left in the copy ends the packaging with EISDIR.
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const { copyStandalone } = createRequire(import.meta.url)("../scripts/win/copy-standalone.cjs") as {
  copyStandalone(root: string, to: string): void;
};

let work: string;
let root: string;
let out: string;

beforeEach(() => {
  work = fs.mkdtempSync(path.join(os.tmpdir(), "fc-copy-"));
  root = path.join(work, "project");
  out = path.join(work, "app");
});
afterEach(() => fs.rmSync(work, { recursive: true, force: true }));

const write = (file: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(work, file)), { recursive: true });
  fs.writeFileSync(path.join(work, file), text);
};
/** "junction" is read on Windows only, where it needs no privilege; elsewhere the type is ignored. */
const link = (target: string, at: string) => {
  fs.mkdirSync(path.dirname(path.join(work, at)), { recursive: true });
  fs.symlinkSync(target, path.join(work, at), "junction");
};

/** The list and the read of the packager: what is not a directory is a file. */
const packed = (dir: string, base = dir): Record<string, string> =>
  Object.assign(
    {},
    ...fs.readdirSync(dir, { withFileTypes: true }).map((e) => {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) return packed(full, base);
      return { [path.relative(base, full).split(path.sep).join("/")]: fs.readFileSync(full, "utf8") };
    }),
  ) as Record<string, string>;

/** A build output with one traced package; the source package beside it has more than what was traced. */
function build() {
  write("project/.next/standalone/server.js", "server");
  write("project/.next/standalone/node_modules/pkg/index.js", "traced");
  write("project/node_modules/pkg/index.js", "source");
  write("project/node_modules/pkg/deps/huge.c", "not traced");
}
const TRACED = { "server.js": "server", "node_modules/pkg/index.js": "traced" };
const HASHED = ".next/node_modules/pkg-0123abcd";

describe("the copy of the build output has files where the build has links", () => {
  it("follows a relative link to a directory of the output", () => {
    build();
    link(path.join("..", "..", "node_modules", "pkg"), `project/.next/standalone/${HASHED}`);
    copyStandalone(root, out);
    expect(packed(out)).toEqual({ ...TRACED, [`${HASHED}/index.js`]: "traced" });
    expect(fs.lstatSync(path.join(out, HASHED)).isSymbolicLink()).toBe(false);
  });

  it("takes the traced copy for an absolute link to the source package, as a junction is made", () => {
    build();
    link(path.join(root, "node_modules", "pkg"), `project/.next/standalone/${HASHED}`);
    copyStandalone(root, out);
    expect(packed(out)).toEqual({ ...TRACED, [`${HASHED}/index.js`]: "traced" });
  });

  it("copies what the link points to when the output has no copy of its own", () => {
    build();
    write("project/node_modules/other/index.js", "only in the source");
    write("elsewhere/lib/index.js", "outside the project");
    link(path.join(root, "node_modules", "other"), "project/.next/standalone/.next/node_modules/other-1");
    link(path.join(work, "elsewhere", "lib"), "project/.next/standalone/.next/node_modules/lib-2");
    copyStandalone(root, out);
    expect(packed(out)).toEqual({
      ...TRACED,
      ".next/node_modules/other-1/index.js": "only in the source",
      ".next/node_modules/lib-2/index.js": "outside the project",
    });
  });

  it("follows a link inside the directory a link points to", () => {
    build();
    write("elsewhere/inner/deep.js", "deep");
    link(path.join(work, "elsewhere", "inner"), "project/.next/standalone/node_modules/pkg/inner");
    link(path.join(root, ".next", "standalone", "node_modules", "pkg"), `project/.next/standalone/${HASHED}`);
    copyStandalone(root, out);
    expect(packed(out)[`${HASHED}/inner/deep.js`]).toBe("deep");
    expect(packed(out)["node_modules/pkg/inner/deep.js"]).toBe("deep");
  });

  it("leaves the build output as it was", () => {
    build();
    link(path.join(root, "node_modules", "pkg"), `project/.next/standalone/${HASHED}`);
    copyStandalone(root, out);
    fs.rmSync(path.join(out, HASHED), { recursive: true });
    expect(fs.lstatSync(path.join(root, ".next", "standalone", HASHED)).isSymbolicLink()).toBe(true);
    expect(fs.existsSync(path.join(root, "node_modules", "pkg", "index.js"))).toBe(true);
  });

  it("fails on a link that points nowhere", () => {
    build();
    link(path.join(work, "gone"), `project/.next/standalone/${HASHED}`);
    expect(() => copyStandalone(root, out)).toThrow(/ENOENT/);
  });
});
