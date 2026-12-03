// translateError turns an error message that carries an encoded key (`@@app:` + JSON) into the translated text. A message that
// does not start with the prefix passes through, and a message that does start with it but whose payload cannot be decoded also
// passes through unchanged: the catch in decode is a designed fallback, not an error path. No other cell reaches that catch, so
// these cells pin its result: the raw message comes back, nothing throws, and the translated path next to it is unchanged.
import { describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { appMsg, translateError } from "@/i18n/errors";
import { tFor } from "@/i18n/core";

const t = tFor("en");

describe("translateError: a message with the app prefix", () => {
  it("decodes a well-formed payload into the translated text", () => {
    expect(translateError(new Error(appMsg("common.noFile")), t)).toEqual([t("common.noFile")]);
  });

  it("returns the raw message when the payload after the prefix is not JSON", () => {
    expect(translateError(new Error("@@app:{not json"), t)).toEqual(["@@app:{not json"]);
  });

  it("returns the raw message when the payload is empty", () => {
    expect(translateError(new Error("@@app:"), t)).toEqual(["@@app:"]);
  });

  it("returns the raw message when the payload is JSON null (the destructuring throws inside the same try)", () => {
    expect(translateError(new Error("@@app:null"), t)).toEqual(["@@app:null"]);
  });

  it("does not swallow a message without the prefix, even when the rest looks like JSON", () => {
    expect(translateError(new Error('{"k":"common.noFile"}'), t)).toEqual(['{"k":"common.noFile"}']);
  });

  it("does not decode a message that has no prefix, even when six arbitrary characters are followed by a valid payload", () => {
    // the prefix is six characters long: without the prefix check, slice(6) would turn this into a valid payload and translate it
    const raw = 'abcdef{"k":"common.noFile"}';
    expect(translateError(new Error(raw), t)).toEqual([raw]);
  });

  it("does not decode a message that holds only a part of the prefix before a valid payload", () => {
    for (const raw of ['@@app{"k":"common.noFile"}', '@@app;{"k":"common.noFile"}', "@@app"]) {
      expect(translateError(new Error(raw), t)).toEqual([raw]);
    }
  });

  it("applies the same fallback to every issue of a Zod error, each issue on its own", () => {
    const e = new ZodError([
      { code: "custom", path: ["a"], message: appMsg("common.noFile") },
      { code: "custom", path: ["b"], message: "@@app:{broken" },
      { code: "custom", path: ["c"], message: "plain" },
    ]);
    expect(translateError(e, t)).toEqual([t("common.noFile"), "@@app:{broken", "plain"]);
  });
});
