"use strict";
// A .next/standalone átmásolása a csomag app mappájába úgy, hogy a másolatban nincs link, csak valódi mappa és fájl.
//
// A Turbopack a külső csomagokat (better-sqlite3-<hash>) linkként teszi a .next/node_modules alá, Windowson symlinkként
// vagy junctionként. A fs.cpSync `dereference: true` mellett sem oldja fel a mappán belüli linkeket: linkként másolja
// őket, a forrásfára mutatva. A ZIP-be ilyenből nem kerülhet semmi (a könyvtárra mutató link olvasása EISDIR).

const fs = require("node:fs");
const path = require("node:path");

/** A `dir` alatti (vagy maga a `dir`) útvonal `dir`-hez képest; null, ha kívül van. */
function inside(dir, target) {
  const rel = path.relative(dir, target);
  return rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel) ? null : rel;
}

/**
 * `root` a projekt mappája, `to` az üres vagy még nem létező cél. A forrás node_modules-ára mutató link helyett a
 * standalone saját (nyomkövetett) példánya kerül be, ha van: a link célja különben a teljes forráscsomagot hozná.
 * A törött link hiba, nem marad ki csendben.
 */
function copyStandalone(root, to) {
  const project = fs.realpathSync(root);
  const standalone = fs.realpathSync(path.join(project, ".next", "standalone"));

  const resolve = (link) => {
    const real = fs.realpathSync(link);
    if (inside(standalone, real) !== null) return real;
    const rel = inside(project, real);
    const traced = rel === null ? null : path.join(standalone, rel);
    return traced !== null && fs.existsSync(traced) ? traced : real;
  };

  const copy = (from, dest) => {
    const source = fs.lstatSync(from).isSymbolicLink() ? resolve(from) : from;
    if (!fs.statSync(source).isDirectory()) {
      fs.copyFileSync(source, dest);
      return;
    }
    fs.mkdirSync(dest, { recursive: true });
    for (const name of fs.readdirSync(source)) copy(path.join(source, name), path.join(dest, name));
  };

  copy(standalone, to);
}

module.exports = { copyStandalone };
