// A structural cell over the source of the app: every `catch` clause and every `.catch(` handler under src must either log (a call of
// the logging helper), rethrow, READ the error variable it binds (the error goes somewhere: into a message, a form state, a call), or
// carry a comment that says why swallowing is right. A `return` alone is not enough: a designed value needs its comment, and a variable
// that is bound but never read does not count. A clause with no variable needs a log, a throw or a comment. No file is exempt. The expected list below names every such site by file, kind and count, so a NEW silent catch fails the cell and
// so does a removed one (then the list has to be updated on purpose, in the same change). The scan reads the TypeScript syntax tree,
// not the text, so a "catch" inside a string or a comment is never counted and a handler's body is read as a body.
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "..");

type Site = { file: string; kind: "catch" | ".catch("; line: number; ok: boolean; why: string };

/** Every catch clause and every `.catch(<handler>)` of one source text, with whether it logs, rethrows or says why. */
function scanText(file: string, text: string): Site[] {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const sites: Site[] = [];

  const hasCommentAround = (pos: number) =>
    (ts.getLeadingCommentRanges(text, pos)?.length ?? 0) + (ts.getTrailingCommentRanges(text, pos)?.length ?? 0) > 0;
  /** A comment inside a block: before any statement, after the last one, or alone in an empty block. */
  const blockHasComment = (block: ts.Block) => {
    const last = block.statements[block.statements.length - 1];
    const starts = [...block.statements.map((s) => s.getFullStart()), last ? last.end : block.getStart() + 1];
    return starts.some(hasCommentAround);
  };
  /** Whether a body logs (a `log.<name>(...)` call) or rethrows. */
  const logsOrThrows = (node: ts.Node) => {
    let found = false;
    const visit = (n: ts.Node) => {
      if (ts.isThrowStatement(n)) found = true;
      if (
        ts.isCallExpression(n) &&
        ts.isPropertyAccessExpression(n.expression) &&
        ts.isIdentifier(n.expression.expression) &&
        n.expression.expression.text === "log"
      )
        found = true;
      ts.forEachChild(n, visit);
    };
    visit(node);
    return found;
  };
  /** Whether a body reads the variable the clause (or handler) binds: the error is used, not dropped. */
  const readsBound = (node: ts.Node, bound: string | undefined) => {
    let found = false;
    const visit = (n: ts.Node) => {
      // a property name (x.e, { e: 1 }) is not a read of the variable
      const isName = (ts.isPropertyAccessExpression(n.parent) || ts.isPropertyAssignment(n.parent)) && n.parent.name === n;
      if (ts.isIdentifier(n) && n.text === bound && !isName) found = true;
      ts.forEachChild(n, visit);
    };
    visit(node);
    return found;
  };
  const judge = (kind: Site["kind"], at: ts.Node, body: ts.Node | undefined, caught?: string): Site => {
    const line = sf.getLineAndCharacterOfPosition(at.getStart()).line + 1;
    if (!body) return { file, kind, line, ok: false, why: "the handler is not written inline, so its body cannot be checked" };
    if (logsOrThrows(body)) return { file, kind, line, ok: true, why: "logs or rethrows" };
    if (readsBound(body, caught)) return { file, kind, line, ok: true, why: "reads its error variable" };
    const commented = ts.isBlock(body) ? blockHasComment(body) : hasCommentAround(body.getFullStart());
    return { file, kind, line, ok: commented, why: commented ? "says why" : "silent: no log, no throw and no comment" };
  };

  const visit = (n: ts.Node) => {
    if (ts.isCatchClause(n)) {
      const v = n.variableDeclaration?.name;
      sites.push(judge("catch", n, n.block, v && ts.isIdentifier(v) ? v.text : undefined));
    }
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === "catch") {
      const arg = n.arguments[0];
      const inline = arg && (ts.isArrowFunction(arg) || ts.isFunctionExpression(arg));
      const p = inline ? arg.parameters[0]?.name : undefined;
      sites.push(judge(".catch(", n.expression.name, inline ? arg.body : undefined, p && ts.isIdentifier(p) ? p.text : undefined));
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return sites;
}

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) sourceFiles(rel, out);
    else if (/\.tsx?$/.test(e.name) && !e.name.endsWith(".d.ts")) out.push(rel);
  }
  return out.sort();
}

/** Every site in src, found once for the cells below. */
const SITES = sourceFiles("src").flatMap((f) => scanText(f, fs.readFileSync(path.join(ROOT, f), "utf8")));

/**
 * The sites that exist today, by file and kind, with how many. The four that log, the ones that carry their reason in a comment, and
 * the two in src/server/action.ts, which read their error variable: it becomes the message of a form or a redirect.
 */
const EXPECTED: Record<string, number> = {
  "src/app/api/backup/route.ts|catch": 1,
  "src/app/api/health/route.ts|catch": 1,
  "src/app/equipment-actions.ts|catch": 1,
  // the ticked codes of a bulk action: a field that is not JSON is refused as "no spool picked", said in a comment in the catch
  "src/app/spool-bulk-actions.ts|catch": 1,
  // the browser storage of the label page can be switched off or full: one catch reads, one writes, both say why in a comment
  "src/components/label-printer.tsx|catch": 2,
  "src/components/mcp-settings-forms.tsx|catch": 1,
  "src/components/quit-button.tsx|.catch(": 1,
  "src/components/quit-button.tsx|catch": 1,
  "src/components/tuttirial-view.tsx|catch": 2,
  "src/db/client.ts|catch": 1,
  "src/i18n/errors.ts|catch": 1,
  "src/lib/catalog-address.ts|catch": 2,
  "src/lib/format.ts|catch": 1,
  // the address of the labels: a text the parser refuses after the shape check is not an address (said in a comment in the catch)
  "src/lib/label-base-url.ts|catch": 1,
  // the stored print choices of the labels: a text that is not JSON gives the defaults (said in a comment in the catch)
  "src/lib/label-layout.ts|catch": 1,
  "src/lib/normalize.ts|catch": 1,
  "src/server/catalogdb/cache.ts|catch": 3,
  "src/server/catalogdb/fetch.ts|catch": 3,
  "src/server/catalogdb/state.ts|catch": 1,
  "src/server/action.ts|catch": 2,
  "src/server/capabilities/execute.ts|catch": 1,
  "src/server/capabilities/confirm-text.ts|catch": 1,
  "src/server/backup.ts|catch": 1,
  "src/server/export/import-file.ts|catch": 1,
  "src/server/export/import-json.ts|catch": 1,
  // a storage place of a file that breaks a rule: named in the report, the file goes on; anything but an AppError is rethrown
  "src/server/export/import-locations.ts|catch": 1,
  // the origin check moved to the shared http-guard (its one catch: an Origin that is not a URL is refused, said in a comment)
  "src/server/http-guard.ts|catch": 1,
  "src/server/mcp/endpoint.ts|catch": 4,
  "src/server/mcp/protocol.ts|catch": 1,
  // the REST endpoint: the token lookup and the last net log, a body that is not JSON says why in a comment
  "src/server/rest/endpoint.ts|catch": 4,
  "src/server/spool-event-form.ts|catch": 1,
  "src/server/stock/print-entry.ts|catch": 1,
  // the answer that says what opening a bag would do: a reader that fails falls back to the general text (said in a comment)
  "src/server/stock/spool-bags.ts|catch": 1,
  // a batch refused for one back-dated spool is rethrown with the code of that spool; anything else is rethrown as it is
  "src/server/stock/spool-event-add.ts|catch": 1,
};
describe("every catch in src logs, rethrows, or says why", () => {
  it("the sites in src are exactly the expected list: a new one fails, and so does a removed one", () => {
    const found: Record<string, number> = {};
    for (const s of SITES) found[`${s.file}|${s.kind}`] = (found[`${s.file}|${s.kind}`] ?? 0) + 1;
    expect(found).toEqual(EXPECTED);
  });

  it("none of them is silent", () => {
    const silent = SITES.filter((s) => !s.ok).map((s) => `${s.file}:${s.line} ${s.kind} ${s.why}`);
    expect(silent).toEqual([]);
  });

  it("the two catches of src/server/action.ts pass by reading their error variable, not by their file, and no other site does", () => {
    const viaRead = SITES.filter((s) => s.why === "reads its error variable");
    expect(viaRead.map((s) => `${s.file}|${s.kind}`)).toEqual(["src/server/action.ts|catch", "src/server/action.ts|catch"]);
  });
});

describe("the scan itself", () => {
  const judgeAll = (code: string) => scanText("src/x.ts", code).map((s) => s.ok);

  it("flags an empty catch and an empty .catch handler", () => {
    expect(judgeAll("try { a(); } catch {}")).toEqual([false]);
    expect(judgeAll("p.catch(() => {});")).toEqual([false]);
    expect(judgeAll("p.catch(function () {});")).toEqual([false]);
  });

  it("a return alone is not enough, a value needs its comment", () => {
    expect(judgeAll("function f() { try { a(); } catch { return false; } }")).toEqual([false]);
    expect(judgeAll("function f() { try { a(); } catch { /* not a URL */ return false; } }")).toEqual([true]);
  });

  it("accepts a comment in an empty block, before a statement, after the last one, and on the same line", () => {
    expect(judgeAll("try { a(); } catch {\n  // why\n}")).toEqual([true]);
    expect(judgeAll("try { a(); } catch { /* why */ }")).toEqual([true]);
    expect(judgeAll("try { a(); } catch {\n  // why\n  b();\n}")).toEqual([true]);
    expect(judgeAll("try { a(); } catch {\n  b();\n  // why\n}")).toEqual([true]);
    expect(judgeAll("p.catch(() => {\n  // why\n});")).toEqual([true]);
  });

  it("a catch that reads the variable it binds is not silent, in a call, an assignment, an await, a return or a property read", () => {
    expect(judgeAll("try { a(); } catch (e) { use(e); }")).toEqual([true]);
    expect(judgeAll("try { a(); } catch (e) { err = await zmsg(e); }")).toEqual([true]);
    expect(judgeAll("try { a(); } catch (error) { return { errors: await zmsg(error) }; }")).toEqual([true]);
    expect(judgeAll("try { a(); } catch (e) { return e.message; }")).toEqual([true]);
    expect(judgeAll("p.catch((e) => handle(e));")).toEqual([true]);
    expect(judgeAll("p.catch(function (e) { handle(e); });")).toEqual([true]);
  });

  it("a variable that is bound but not read does not make a catch safe", () => {
    expect(judgeAll("try { a(); } catch (e) { }")).toEqual([false]);
    expect(judgeAll("try { a(); } catch (e) { return 1; }")).toEqual([false]);
    expect(judgeAll("try { a(); } catch (e) { return fallback; }")).toEqual([false]);
    expect(judgeAll("p.catch((e) => {});")).toEqual([false]);
    expect(judgeAll("p.catch(() => {});")).toEqual([false]);
  });

  it("reading another name, or a name that only contains the variable, is not reading the variable", () => {
    expect(judgeAll("try { a(); } catch (e) { use(other); }")).toEqual([false]);
    expect(judgeAll("try { a(); } catch (e) { use(err); }")).toEqual([false]);
    expect(judgeAll('try { a(); } catch (e) { use("e"); }')).toEqual([false]);
    expect(judgeAll("try { a(); } catch (e) { use(x.e); }")).toEqual([false]);
    expect(judgeAll("try { a(); } catch (e) { use({ e: 1 }); }")).toEqual([false]);
    expect(judgeAll("try { a(); } catch (e) { use({ e }); }")).toEqual([true]);
  });

  it("a catch with no variable needs a log, a throw or a comment, whatever its body reads", () => {
    expect(judgeAll("try { a(); } catch { use(e); }")).toEqual([false]);
    expect(judgeAll("try { a(); } catch { return 1; }")).toEqual([false]);
    expect(judgeAll("try { a(); } catch { /* reason */ }")).toEqual([true]);
  });

  it("a comment is still enough with an unread variable", () => {
    expect(judgeAll("try { a(); } catch (e) { /* reason */ }")).toEqual([true]);
  });

  it("accepts a log call and a rethrow", () => {
    expect(judgeAll('try { a(); } catch (e) { log.warn("x.y", { err: String(e) }); }')).toEqual([true]);
    expect(judgeAll("try { a(); } catch (e) { throw e; }")).toEqual([true]);
    expect(judgeAll('p.catch((e) => { log.error("x.y"); });')).toEqual([true]);
  });

  it("does not take another object's method for the logging helper", () => {
    expect(judgeAll('try { a(); } catch (e) { other.warn("x"); }')).toEqual([false]);
    expect(judgeAll('try { a(); } catch (e) { console.warn("x"); }')).toEqual([false]);
  });

  it("flags a .catch whose handler is not written inline, and one with an expression body and no comment", () => {
    expect(judgeAll("p.catch(handler);")).toEqual([false]);
    expect(judgeAll("p.catch(() => null);")).toEqual([false]);
    expect(judgeAll("p.catch(() => /* gone */ null);")).toEqual([true]);
  });

  it("does not count the word catch in a string, a comment or a name", () => {
    expect(scanText("src/x.ts", 'const a = "catch {}"; // a catch (e) {}\n/* try { } catch { } */\nconst catchAll = 1;')).toEqual([]);
  });

  it("reads TSX too, and every clause of nested handlers", () => {
    const code = "export const C = () => { try { a(); } catch { try { b(); } catch {} } return <div />; };";
    expect(scanText("src/x.tsx", code).map((s) => s.ok)).toEqual([false, false]);
  });
});
