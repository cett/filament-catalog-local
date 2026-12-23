import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getDb, resolveUploadDir, schema } from "@/db/client";
import { createProfile } from "@/server/profiles";
import { DOC_KINDS, UPLOAD_MAX_BYTES, type DocKind, deleteDocument, getDocument, saveUpload, sniffType } from "@/server/uploads";
import { profile } from "./helpers";

const JPEG = [0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d];
const WEBP = [...Buffer.from("RIFF"), 0, 0, 0, 0, ...Buffer.from("WEBP"), 0x56, 0x50];
const PDF = [...Buffer.from("%PDF-1.7\n"), 0x25];

function file(bytes: number[] | Uint8Array, name: string): File {
  return new File([Uint8Array.from(bytes)], name);
}

function errorKey(r: { ok: boolean; error?: { key: string } }): string | undefined {
  return r.ok ? undefined : r.error?.key;
}

describe("sniffType: the type comes from the file's bytes, not its name", () => {
  it("recognises JPEG, PNG, WebP and PDF by their leading bytes", () => {
    expect(sniffType(Buffer.from(JPEG))?.mime).toBe("image/jpeg");
    expect(sniffType(Buffer.from(PNG))?.mime).toBe("image/png");
    expect(sniffType(Buffer.from(WEBP))?.mime).toBe("image/webp");
    expect(sniffType(Buffer.from(PDF))?.mime).toBe("application/pdf");
  });

  it("refuses anything else, whatever the name says", () => {
    expect(sniffType(Buffer.from("<html>not a picture</html>"))).toBeNull();
    expect(sniffType(Buffer.alloc(0))).toBeNull();
  });

  it("needs WEBP at bytes 8 to 12, not just RIFF", () => {
    expect(sniffType(Buffer.from([...Buffer.from("RIFF"), 0, 0, 0, 0, ...Buffer.from("WAVE")]))).toBeNull();
  });
});

describe("saveUpload: the checks before anything is written", () => {
  it("refuses an unknown document kind, an empty file, an oversized file, a file of an unknown type and a missing profile", async () => {
    const id = createProfile(profile());
    expect(errorKey(await saveUpload(id, file(PDF, "a.pdf"), "nope" as DocKind))).toBe("upload.error.invalidKind");
    expect(errorKey(await saveUpload(id, file([], "a.pdf"), "tds"))).toBe("upload.error.empty");
    const big = new File([new Uint8Array(UPLOAD_MAX_BYTES + 1)], "big.pdf");
    expect(errorKey(await saveUpload(id, big, "tds"))).toBe("upload.error.tooLarge");
    expect(errorKey(await saveUpload(id, file([...Buffer.from("plain text")], "note.pdf"), "tds"))).toBe("upload.error.badType");
    expect(errorKey(await saveUpload(999999, file(PDF, "a.pdf"), "tds"))).toBe("profile.error.notFound");
  });

  it("takes a file of exactly the size limit and refuses one byte more", async () => {
    const id = createProfile(profile());
    const pdfOfSize = (size: number) => {
      const bytes = new Uint8Array(size);
      bytes.set(Buffer.from("%PDF-1.7\n"));
      return new File([bytes], "limit.pdf");
    };
    const atLimit = await saveUpload(id, pdfOfSize(UPLOAD_MAX_BYTES), "tds");
    expect(atLimit.ok).toBe(true);
    if (atLimit.ok) expect(getDocument(atLimit.id)?.doc.sizeBytes).toBe(UPLOAD_MAX_BYTES);
    expect(errorKey(await saveUpload(id, pdfOfSize(UPLOAD_MAX_BYTES + 1), "tds"))).toBe("upload.error.tooLarge");
    expect(errorKey(await saveUpload(id, pdfOfSize(UPLOAD_MAX_BYTES - 1), "tds"))).toBeUndefined();
  });

  it("accepts every document kind", async () => {
    const id = createProfile(profile());
    for (const kind of DOC_KINDS) {
      const r = await saveUpload(id, file(JPEG, `${kind}.jpg`), kind);
      expect(r.ok).toBe(true);
    }
  });
});

describe("saveUpload, getDocument and deleteDocument: a stored file", () => {
  it("stores the bytes under a random name, keeps a cleaned original name, and reads it back", async () => {
    const id = createProfile(profile());
    const r = await saveUpload(id, file(PDF, "../evil name!.pdf"), "sds");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const got = getDocument(r.id);
    expect(got).not.toBeNull();
    expect(got!.doc.originalName).toBe("evil name_.pdf");
    expect(got!.doc.mime).toBe("application/pdf");
    expect(got!.doc.kind).toBe("sds");
    expect(got!.doc.storedName).toMatch(/^[0-9a-f]{32}\.pdf$/);
    expect(fs.existsSync(path.join(resolveUploadDir(), got!.doc.storedName))).toBe(true);
  });

  it("cuts a long original name to 160 characters, and keeps one of exactly 160 whole", async () => {
    const id = createProfile(profile());
    const name = (length: number) => "a".repeat(length - 4) + ".pdf";
    const kept = await saveUpload(id, file(PDF, name(160)), "tds");
    const cut = await saveUpload(id, file(PDF, name(161)), "tds");
    const long = await saveUpload(id, file(PDF, name(5000)), "tds");
    if (!kept.ok || !cut.ok || !long.ok) throw new Error("uploads should have been stored");
    expect(getDocument(kept.id)!.doc.originalName).toBe(name(160));
    expect(getDocument(cut.id)!.doc.originalName).toBe(name(161).slice(0, 160)); // the last character, the f of ".pdf", is cut
    expect(getDocument(cut.id)!.doc.originalName).toHaveLength(160);
    expect(getDocument(long.id)!.doc.originalName).toHaveLength(160);
  });

  it("gives nothing for an unknown document, and for a document whose file is gone", async () => {
    expect(getDocument(987654)).toBeNull();
    const id = createProfile(profile());
    const r = await saveUpload(id, file(WEBP, "gone.webp"), "photo");
    if (!r.ok) throw new Error("upload should have been stored");
    const stored = getDocument(r.id)!.doc.storedName;
    fs.rmSync(path.join(resolveUploadDir(), stored));
    expect(getDocument(r.id)).toBeNull();
  });

  it("deletes the row and the file, and only for the profile that owns the document", async () => {
    const owner = createProfile(profile());
    const other = createProfile(profile());
    const r = await saveUpload(owner, file(PNG, "pic.png"), "photo");
    if (!r.ok) throw new Error("upload should have been stored");
    const { file: onDisk } = getDocument(r.id)!;

    // another profile's address does not find the document: an error (a document that is not there), and nothing is touched
    expect(() => deleteDocument(other, r.id)).toThrow(/documentNotFound/);
    expect(getDocument(r.id)).not.toBeNull();
    expect(fs.existsSync(onDisk)).toBe(true);

    deleteDocument(owner, r.id);
    expect(getDocument(r.id)).toBeNull();
    expect(fs.existsSync(onDisk)).toBe(false);
  });
});

// The stored name is what the file path is built from, so it is checked against ^[0-9a-f]{32}\.(jpg|png|webp|pdf)$ before the
// path is made. A row is written straight into the table here: the upload path never produces such a name, but a database
// that was edited, imported or restored can hold one, and the file is placed where the unchecked name would point to, so a
// check that lets the name through is seen (the file exists and is read or deleted).
describe("getDocument and deleteDocument: a stored name that is not a generated one is never turned into a path", () => {
  const HEX = "0123456789abcdef0123456789abcdef";
  const uploadsParent = () => path.dirname(resolveUploadDir());

  function rowWithStoredName(profileId: number, storedName: string): number {
    return getDb()
      .insert(schema.documents)
      .values({ profileId, kind: "tds", originalName: "x.pdf", storedName, mime: "application/pdf", sizeBytes: 5 })
      .returning({ id: schema.documents.id })
      .get().id;
  }

  // each hostile name ends in a valid-looking generated name, or starts with one: only a regexp anchored at BOTH ends refuses all
  it.each([
    ["a parent directory in front", `../${HEX}.pdf`],
    ["a subdirectory in front", `sub/${HEX}.pdf`],
    ["text in front", `x${HEX}.pdf`],
    ["text behind", `${HEX}.pdf.exe`],
    ["a path behind", `${HEX}.pdf/../../escape`],
    ["an upper case hex", `${HEX.toUpperCase()}.pdf`],
    ["31 hex characters", `${HEX.slice(1)}.pdf`],
    ["an extension that is not an upload type", `${HEX}.exe`],
    ["a newline in front", `evil\n${HEX}.pdf`],
  ])("refuses a stored name with %s, even when a file of that path exists", (_what, storedName) => {
    const profileId = createProfile(profile());
    const target = path.join(resolveUploadDir(), storedName);
    // Windows allows no newline in a file name: there the file cannot exist, and the refusal is checked without it.
    const canExist = !(process.platform === "win32" && storedName.includes("\n"));
    if (canExist) {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, "outside", { flag: "w" });
    }
    const id = rowWithStoredName(profileId, storedName);
    expect(getDocument(id)).toBeNull();
    // the same name is not removed from the disk by the delete either: the row goes, the file the name points to stays
    deleteDocument(profileId, id);
    if (canExist) {
      expect(fs.existsSync(target)).toBe(true);
      fs.rmSync(target, { force: true });
    }
  });

  it("a traversal name does not reach a file in the parent of the upload directory", () => {
    const profileId = createProfile(profile());
    const outside = path.join(uploadsParent(), `${HEX}.pdf`);
    fs.writeFileSync(outside, "outside");
    const id = rowWithStoredName(profileId, `../${HEX}.pdf`);
    expect(getDocument(id)).toBeNull();
    deleteDocument(profileId, id);
    expect(fs.existsSync(outside)).toBe(true);
    fs.rmSync(outside, { force: true });
  });

  it.each(["jpg", "png", "webp", "pdf"])("accepts a generated name (32 lower case hex and .%s) whose file exists", (ext) => {
    const profileId = createProfile(profile());
    const storedName = `${HEX}.${ext}`;
    fs.mkdirSync(resolveUploadDir(), { recursive: true });
    const target = path.join(resolveUploadDir(), storedName);
    fs.writeFileSync(target, "ok");
    const id = rowWithStoredName(profileId, storedName);
    const got = getDocument(id);
    expect(got?.file).toBe(target);
    deleteDocument(profileId, id);
    expect(fs.existsSync(target)).toBe(false); // a good name is removed with its row
  });
});
