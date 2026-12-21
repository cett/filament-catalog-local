import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

// Journey 24: the REST switch on the agent access card and the endpoint behind it. The REST endpoint is off by default (a 404 under
// /api/v1/ for everything); the card makes a token, the REST switch opens the endpoint, a GET with the token goes through, a call
// without a token or with a wrong one is the same 401, a foreign Origin is refused, and the MCP switch stays its own. The journey
// leaves the REST switch off and its token revoked.

const card = (page: Page) => page.locator("section").filter({ has: page.locator("#settings-rest-enabled") });
const restForm = (page: Page) =>
  card(page)
    .locator("form")
    .filter({ has: page.locator("#settings-rest-enabled") });
const NAME = "e2e-rest-agent";

let token = "";

// The framework layer, in front of the handler (the docs say it in the sentence on the switch off): a trailing slash is redirected to the
// address without it, and a path that is not `/api/v1/<name>` gets the framework's own 404, not the JSON error shape of the endpoint.
// Only the status and the Location target are pinned, not the exact headers or page of the framework. The redirect is NOT followed.
// The same in both switch states and with or without a token: it is the framework that answers, not the handler.
const frameworkLayer = async (request: APIRequestContext, headers: Record<string, string>) => {
  const slash = await request.get("/api/v1/spool_list/", { headers, maxRedirects: 0 });
  expect(slash.status(), "trailing slash").toBe(308);
  expect(new URL(slash.headers().location ?? "", "http://app.invalid").pathname).toBe("/api/v1/spool_list");
  for (const path of ["/api/v1/a/b", "/api/v1"]) {
    const r = await request.get(path, { headers, maxRedirects: 0 });
    expect(r.status(), path).toBe(404);
    // not the endpoint's answer: its body would carry the error code `not_found` in the one JSON error shape
    expect(await r.text(), path).not.toContain('"not_found"');
  }
};

test.describe.serial("rest access", () => {
  test("the endpoint is a 404 until it is switched on, and the card shows the REST switch off with its address", async ({
    page,
    request,
  }) => {
    await page.goto("/settings");
    await expect(card(page).getByRole("heading", { name: "AI agent access" })).toBeVisible();
    await expect(card(page).locator("#settings-rest-enabled")).not.toBeChecked();
    await expect(card(page).getByText("/api/v1/<name>")).toBeVisible();
    for (const path of ["/api/v1/spool_list", "/api/v1/openapi.json", "/api/v1/no_such_thing"]) {
      const r = await request.get(path);
      expect(r.status(), path).toBe(404);
      expect(((await r.json()) as { error: { code: string } }).error.code).toBe("not_found");
    }
    await frameworkLayer(request, {});
  });

  test("a token is made on the card, and with the switch off it still gets the 404", async ({ page, request }) => {
    await page.goto("/settings");
    await card(page).getByLabel("Token name").fill(NAME);
    await card(page).getByRole("button", { name: "Create token" }).click();
    const shown = page.getByTestId("mcp-new-token");
    await expect(shown).toBeVisible();
    token = await shown.getByLabel("The new token").inputValue();
    expect(token).toMatch(/^fcm_[A-Za-z0-9_-]{43}$/);
    expect((await request.get("/api/v1/spool_list", { headers: { authorization: `Bearer ${token}` } })).status()).toBe(404);
    await frameworkLayer(request, { authorization: `Bearer ${token}` });
  });

  test("the REST switch is saved, and a read goes through with the token, the rest is refused as designed", async ({ page, request }) => {
    await page.goto("/settings");
    await card(page).locator("#settings-rest-enabled").check();
    await restForm(page).getByRole("button", { name: "Save", exact: true }).click();
    await expect(restForm(page).getByRole("status")).toHaveText("Saved.");
    await page.goto("/settings");
    await expect(card(page).locator("#settings-rest-enabled")).toBeChecked();

    const auth = { authorization: `Bearer ${token}` };
    const ok = await request.get("/api/v1/spool_list", { headers: auth });
    expect(ok.status()).toBe(200);
    expect(ok.headers()["cache-control"]).toBe("no-store");
    expect(Array.isArray(((await ok.json()) as { items: unknown[] }).items)).toBe(true);

    const describe = await request.get("/api/v1/describe", { headers: auth });
    const names = ((await describe.json()) as { capabilities: { name: string }[] }).capabilities.map((c) => c.name);
    expect(names).toContain("spool_list");
    expect(names).toContain("print_add");
    // a destructive capability is exposed and asks for confirm: true: without it (absent or false) a 400 confirm_required, no write
    expect(names).toContain("spool_delete");
    expect(names.filter((n) => /token|quit|mcp_enabled|rest_enabled|access/.test(n))).toEqual([]);
    for (const data of [{ spool_code: "FC-0001" }, { spool_code: "FC-0001", confirm: false }]) {
      const gone = await request.post("/api/v1/spool_delete", { headers: auth, data });
      expect(gone.status()).toBe(400);
      expect(await gone.text()).toContain("confirm_required");
    }
    // the access of the agent itself is no capability: the quit route is a 404
    expect((await request.post("/api/v1/quit", { headers: auth, data: {} })).status()).toBe(404);

    const spec = await request.get("/api/v1/openapi.json", { headers: auth });
    expect(spec.status()).toBe(200);
    expect(((await spec.json()) as { openapi: string }).openapi).toBe("3.1.0");

    // no token, a wrong token and the token in the query: refused, and the 401 is the same text
    const none = await request.get("/api/v1/spool_list");
    const wrong = await request.get("/api/v1/spool_list", { headers: { authorization: `Bearer fcm_${"A".repeat(43)}` } });
    expect([none.status(), wrong.status()]).toEqual([401, 401]);
    expect(await none.text()).toBe(await wrong.text());
    expect((await request.get(`/api/v1/spool_list?access_token=${token}`, { headers: auth })).status()).toBe(400);
    // a foreign Origin, a wrong method
    expect((await request.get("/api/v1/spool_list", { headers: { ...auth, origin: "https://other.example" } })).status()).toBe(403);
    const wrongMethod = await request.delete("/api/v1/spool_list", { headers: auth });
    expect(wrongMethod.status()).toBe(405);
    expect(wrongMethod.headers().allow).toBe("GET");

    // the framework layer is the same with the switch on, with the token and without
    await frameworkLayer(request, auth);
    await frameworkLayer(request, {});
  });

  test("the REST switch is its own: MCP stays a 404 while REST is on", async ({ request }) => {
    const r = await request.post("/api/mcp", {
      headers: { authorization: `Bearer ${token}` },
      data: { jsonrpc: "2.0", id: 1, method: "ping" },
    });
    expect(r.status()).toBe(404);
  });

  test("the token is revoked, then the switch is put back off, and the endpoint is a 404 again", async ({ page, request }) => {
    await page.goto("/settings");
    const row = page.getByTestId(`mcp-token-${NAME}`);
    page.once("dialog", (d) => d.accept());
    await row.getByRole("button", { name: "Revoke" }).click();
    await expect(row).toContainText("revoked");
    expect((await request.get("/api/v1/spool_list", { headers: { authorization: `Bearer ${token}` } })).status()).toBe(401);

    await card(page).locator("#settings-rest-enabled").uncheck();
    await restForm(page).getByRole("button", { name: "Save", exact: true }).click();
    await expect(restForm(page).getByRole("status")).toHaveText("Saved.");
    expect((await request.get("/api/v1/spool_list")).status()).toBe(404);
  });
});
