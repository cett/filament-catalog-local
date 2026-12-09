import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

// src/instrumentation.ts runs when the server starts. It exists so an invalid item of FILAMENT_CATALOG_ALLOWED_HOSTS is reported
// then, and not at the first request (the proxy module loads lazily). Next.js bundles src/proxy.ts for the instrumentation hook and
// for the proxy separately, so the "once per item" rule must hold across two copies of the module: that is what the second test fakes.

describe("src/instrumentation.ts", () => {
  let warn: MockInstance<typeof console.warn>;

  beforeEach(() => {
    vi.resetModules();
    warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    warn.mockRestore();
  });

  const entries = () => warn.mock.calls.map((c: unknown[]) => (JSON.parse(String(c[0])) as { entry: string }).entry);

  it("reports an invalid item at start-up, before any request, and starts without throwing", async () => {
    vi.stubEnv("FILAMENT_CATALOG_ALLOWED_HOSTS", "ok.example,start-up/bad");
    const { register } = await import("@/instrumentation");
    await expect(register()).resolves.toBeUndefined();
    expect(entries()).toEqual(["start-up/bad"]);
  });

  it("says nothing when the setting is absent, empty or valid", async () => {
    for (const v of [undefined, "", "ok.example,[fd00::1]"]) {
      vi.resetModules(); // the check runs when src/proxy.ts loads, so each value needs a fresh load
      vi.stubEnv("FILAMENT_CATALOG_ALLOWED_HOSTS", v as unknown as string);
      const { register } = await import("@/instrumentation");
      await register();
    }
    expect(warn).not.toHaveBeenCalled();
  });

  it("a second copy of the proxy module (the proxy bundle next to the instrumentation bundle) does not repeat the warning", async () => {
    vi.stubEnv("FILAMENT_CATALOG_ALLOWED_HOSTS", "twice/bad");
    const { register } = await import("@/instrumentation");
    await register();
    vi.resetModules(); // a fresh copy of src/proxy.ts, as the proxy's own bundle is
    const { proxy } = await import("@/proxy");
    proxy({ headers: new Headers({ host: "127.0.0.1" }) } as never);
    expect(entries()).toEqual(["twice/bad"]);
  });
});
