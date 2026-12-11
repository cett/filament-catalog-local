import { describe, expect, it } from "vitest";
import nextConfig from "../next.config";
import { ADVANCED_FIELDS } from "@/lib/app-settings";

// The request body limits must sit above the top of the upload range: a file at the top (the limit, plus the multipart overhead)
// must reach the action. Two limits take a body: the server actions read the form, and the Next proxy buffers every request body
// before that (10 MB by default, which cut an upload off above it). Both are written as "<n>mb" in next.config.ts and read as MiB.

const MIB = 1024 * 1024;
const toBytes = (size: string | undefined): number => {
  const m = /^(\d+)mb$/i.exec(size ?? "");
  if (!m) throw new Error(`unexpected body size limit: ${String(size)}`);
  return Number(m[1]) * MIB;
};

describe("the request body limits", () => {
  const top = ADVANCED_FIELDS.find((f) => f.key === "upload_max_mib")!.max;
  const experimental = nextConfig.experimental as {
    serverActions?: { bodySizeLimit?: string };
    proxyClientMaxBodySize?: string;
  };

  it("the server actions limit is at least one MiB above the top of the upload range", () => {
    expect(toBytes(experimental.serverActions?.bodySizeLimit)).toBeGreaterThanOrEqual((top + 1) * MIB);
  });

  it("the proxy limit is at least one MiB above the top of the upload range (the proxy default of 10 MB is too low for it)", () => {
    expect(toBytes(experimental.proxyClientMaxBodySize)).toBeGreaterThanOrEqual((top + 1) * MIB);
  });
});
