import { describe, expect, it } from "vitest";
import { checkCatalogAddress, isSameOriginRedirect } from "@/lib/catalog-address";

describe("checkCatalogAddress: accepted", () => {
  it.each([
    "https://donkie.github.io/SpoolmanDB/filaments.json",
    " https://example.test/list.json ",
    "http://127.0.0.1:4010/filaments.json",
    "http://localhost:4010/filaments.json",
    "http://[::1]:4010/filaments.json",
    "https://[2001:db8::1]/list.json",
    "https://[fd12:3456::1]/list.json",
    "https://[::ffff:10.0.0.5]/list.json",
    "https://[64:ff9b::0a00:0005]/list.json",
    "https://[fec0::1]/list.json",
    "https://[2002:0808:0808::]/list.json",
    "https://[2001:0:4136:e378:8000:63bf:f7f7:f7f7]/list.json",
  ])("accepts %j", (raw) => {
    expect(checkCatalogAddress(raw).ok).toBe(true);
  });
});

describe("checkCatalogAddress: refused", () => {
  it.each([
    ["", "empty"],
    ["   ", "empty"],
    ["not a url", "unparsable"],
    ["file:///etc/passwd", "scheme"],
    ["ftp://example.test/list.json", "scheme"],
    ["javascript:alert(1)", "scheme"],
    ["https://user:secret@example.test/list.json", "credentials"],
    ["https://user@example.test/list.json", "credentials"],
    ["http://example.test/list.json", "host"],
    ["http://10.0.0.5/list.json", "host"],
    ["https://169.254.169.254/latest/meta-data/", "host"],
    ["http://169.254.169.254/latest/meta-data/", "host"],
    ["https://metadata.google.internal/computeMetadata/v1/", "host"],
    ["http://[fe80::1]/list.json", "host"],
    ["https://0.0.0.0/list.json", "host"],
    ["https://0/list.json", "host"],
    ["https://[::]/list.json", "host"],
    ["https://[::ffff:169.254.169.254]/latest/meta-data/", "host"],
    ["https://[::ffff:a9fe:a9fe]/latest/meta-data/", "host"],
    ["https://[::ffff:0.0.0.0]/list.json", "host"],
    ["https://[::ffff:0:a9fe:a9fe]/latest/meta-data/", "host"],
    ["https://[::169.254.169.254]/latest/meta-data/", "host"],
    ["https://[::a9fe:a9fe]/latest/meta-data/", "host"],
    ["https://[64:ff9b::a9fe:a9fe]/latest/meta-data/", "host"],
    ["https://[64:ff9b::169.254.169.254]/latest/meta-data/", "host"],
    ["https://[fe81::1]/list.json", "host"],
    ["https://[febf::1]/list.json", "host"],
    ["https://[fd00:ec2::254]/latest/meta-data/", "host"],
    ["https://[::ffff:0:0]/list.json", "host"],
    ["https://[2002:a9fe:a9fe::]/latest/meta-data/", "host"],
    ["https://[2001:0:4136:e378:8000:63bf:5601:5601]/latest/meta-data/", "host"],
    ["https://[64:ff9b:1::a9fe:a9fe]/latest/meta-data/", "host"],
    ["https://[64:ff9b:1:2::1]/list.json", "host"],
  ])("refuses %j as %s", (raw, problem) => {
    const result = checkCatalogAddress(raw);
    expect(result).toEqual({ ok: false, problem });
  });
});

describe("isSameOriginRedirect", () => {
  const from = "https://donkie.github.io/SpoolmanDB/filaments.json";

  it("follows a redirect to the same scheme, host and port", () => {
    expect(isSameOriginRedirect(from, "https://donkie.github.io/SpoolmanDB/other.json")).toBe(true);
  });

  it.each([
    "https://other.example.test/filaments.json",
    "http://donkie.github.io/SpoolmanDB/filaments.json",
    "https://donkie.github.io:8443/SpoolmanDB/filaments.json",
    "https://donkie.github.io.evil.example/filaments.json",
    "not a url",
  ])("does not follow a redirect to %j", (to) => {
    expect(isSameOriginRedirect(from, to)).toBe(false);
  });
});
