import { expect, test, type BrowserContext, type Page } from "@playwright/test";

type Lang = "en" | "hu";
const LANGS: readonly Lang[] = ["en", "hu"];
const WIDTHS = [375, 768] as const;

// Journey 23: the MCP card on the settings page and the endpoint behind it. The endpoint is off by default (a 404 for everything);
// the card makes a token (shown once), the switch opens the endpoint, a call with the token goes through, a wrong or revoked token
// is the same 401, and the revoke needs a confirmation. The journey leaves the switch off and the token revoked.

const card = (page: Page) => page.locator("section").filter({ has: page.locator("#settings-mcp-enabled") });
const NAME = "e2e-agent";
// the longest name a token may have (64 characters, no space to wrap at): it makes the token table wider than a tablet column
const LONG_NAME = "e2e-agent-with-the-longest-name-a-token-may-have-0123456789-abcd";

/** Collects the console errors and the uncaught page errors of the page from now on. */
function watchErrors(page: Page): string[] {
  const seen: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") seen.push(`console.error: ${m.text()}`);
  });
  page.on("pageerror", (e) => seen.push(`pageerror: ${e.message}`));
  return seen;
}

/**
 * The page must not scroll sideways: the token table sits in its own scroll wrapper, so a wide table scrolls inside the card and
 * the document stays as wide as the window. The wrapper must stay a scroll container that really scrolls (the fix must not clip the
 * table), which on a phone-wide window means its content is wider than its box.
 */
async function expectNoSidewaysScroll(page: Page, context: BrowserContext, width: number, lang: Lang): Promise<void> {
  await context.addCookies([{ name: "fc_lang", value: lang, domain: "127.0.0.1", path: "/" }]);
  await page.setViewportSize({ width, height: 800 });
  await page.goto("/settings");
  // both the short and the longest-named token are in the list (and the long one is what makes the table wider than a tablet column)
  await expect(page.getByTestId(`mcp-token-${NAME}`)).toBeVisible();
  const row = page.getByTestId(`mcp-token-${LONG_NAME}`);
  await expect(row).toBeVisible();
  const m = await row.evaluate((tr) => {
    const el = document.documentElement;
    const wrap = tr.closest("div.overflow-x-auto") as HTMLElement | null;
    return {
      scroll: el.scrollWidth,
      client: el.clientWidth,
      wrapOverflowX: wrap ? getComputedStyle(wrap).overflowX : null,
      wrapScroll: wrap?.scrollWidth ?? 0,
      wrapClient: wrap?.clientWidth ?? 0,
    };
  });
  expect(m.scroll, `document scrollWidth ${m.scroll} vs clientWidth ${m.client} at ${width}px`).toBeLessThanOrEqual(m.client);
  // the write warning next to Create token and the scope line are on the card, in the language of the page, and inside the window
  for (const id of ["mcp-write-warning", "mcp-scope"]) {
    const el = page.getByTestId(id);
    await expect(el).toBeVisible();
    await expect(el).toContainText(lang === "en" ? /write/i : /ír/i);
    const box = await el.boundingBox();
    expect(box && box.x >= 0 && box.x + box.width <= m.client, `${id} inside the window at ${width}px`).toBe(true);
  }
  expect(m.wrapOverflowX).toBe("auto");
  if (width <= 400) expect(m.wrapScroll).toBeGreaterThan(m.wrapClient);
}

let token = "";

test.describe.serial("mcp access", () => {
  test("the endpoint is a 404 until it is switched on, and the card starts with the switch off and no token", async ({ page, request }) => {
    const errors = watchErrors(page);
    await page.goto("/settings");
    await expect(card(page).getByRole("heading", { name: "AI agent access" })).toBeVisible();
    await expect(card(page).locator("#settings-mcp-enabled")).not.toBeChecked();
    await expect(page.getByTestId("mcp-no-tokens")).toBeVisible();
    await expect(card(page).getByText("/api/mcp")).toBeVisible();
    for (const method of ["post", "get"] as const) {
      const r = await request[method]("/api/mcp", { data: method === "post" ? { jsonrpc: "2.0", id: 1, method: "ping" } : undefined });
      expect(r.status()).toBe(404);
      expect(await r.json()).toEqual({ error: "not_found" });
    }
    expect(errors).toEqual([]);
  });

  test("a token is made, shown once with its name, and then only its prefix is on the page", async ({ page }) => {
    await page.goto("/settings");
    await card(page).getByLabel("Token name").fill("   ");
    await card(page).getByRole("button", { name: "Create token" }).click();
    await expect(card(page).getByText("The token name is 1 to 64 characters.")).toBeVisible();

    await card(page).getByLabel("Token name").fill(NAME);
    await card(page).getByRole("button", { name: "Create token" }).click();
    const shown = page.getByTestId("mcp-new-token");
    await expect(shown).toBeVisible();
    await expect(shown).toContainText(`Token created: ${NAME}`);
    token = await shown.getByLabel("The new token").inputValue();
    expect(token).toMatch(/^fcm_[A-Za-z0-9_-]{43}$/);
    const row = page.getByTestId(`mcp-token-${NAME}`);
    await expect(row).toContainText("active");
    await expect(row).toContainText("never");
    await expect(row).toContainText(token.slice(0, 12));
    // the prefix column of the list starts with the "fcm_" of the new token, in the browser and not only in the unit test: the
    // cell is "fcm_" and 8 characters and the ellipsis, and the old "fil_" is nowhere in the row
    const prefixCell = row.locator("td").filter({ hasText: /^fcm_/ });
    await expect(prefixCell).toHaveCount(1);
    await expect(prefixCell).toHaveText(`${token.slice(0, 12)}...`);
    await expect(prefixCell).toHaveText(/^fcm_[A-Za-z0-9_-]{8}\.\.\.$/);
    await expect(row).not.toContainText("fil_");
    // only the prefix is on the page, the token itself is not in the list
    await expect(row).not.toContainText(token.slice(12));

    // the token is gone after a reload: it cannot be looked up again
    await page.reload();
    await expect(page.getByTestId("mcp-new-token")).toHaveCount(0);
    await expect(page.locator("body")).not.toContainText(token.slice(12));
  });

  test("a name that is taken is refused with its own message", async ({ page }) => {
    await page.goto("/settings");
    await card(page).getByLabel("Token name").fill(NAME);
    await card(page).getByRole("button", { name: "Create token" }).click();
    await expect(card(page).getByText("A token with this name already exists. Pick another name.")).toBeVisible();
    await expect(card(page).getByLabel("Token name")).toHaveValue(NAME);
    await expect(page.getByTestId("mcp-new-token")).toHaveCount(0);
  });

  test("with the switch off a valid token still gets the 404", async ({ request }) => {
    const r = await request.post("/api/mcp", {
      headers: { authorization: `Bearer ${token}` },
      data: { jsonrpc: "2.0", id: 1, method: "ping" },
    });
    expect(r.status()).toBe(404);
  });

  test("the switch is saved, and the endpoint answers: a call goes through, the rest is refused as designed", async ({ page, request }) => {
    await page.goto("/settings");
    await card(page).locator("#settings-mcp-enabled").check();
    await card(page).getByRole("button", { name: "Save", exact: true }).first().click();
    await expect(card(page).getByRole("status").first()).toHaveText("Saved.");
    await page.goto("/settings");
    await expect(card(page).locator("#settings-mcp-enabled")).toBeChecked();

    const auth = { authorization: `Bearer ${token}` };
    const ok = await request.post("/api/mcp", { headers: auth, data: { jsonrpc: "2.0", id: 1, method: "tools/list" } });
    expect(ok.status()).toBe(200);
    const names = ((await ok.json()) as { result: { tools: { name: string }[] } }).result.tools.map((t) => t.name);
    expect(names).toContain("filament_describe");
    // the writes are exposed, the destructive ones too (each of them asks for confirm: true); the access of the agent itself is not
    for (const w of [
      "print_add",
      "print_update",
      "spool_event_add",
      "spool_event_apply",
      "profile_update",
      "spool_update",
      "spool_dry_batch",
    ])
      expect(names).toContain(`filament_${w}`);
    for (const w of ["profile_create", "spool_add", "backup_create", "spool_delete", "data_import"])
      expect(names).toContain(`filament_${w}`);
    expect(names.filter((n) => /token|quit|mcp_enabled|rest_enabled|access/.test(n))).toEqual([]);
    // a destructive call without confirm: true (absent or false) is refused with confirm_required and removes nothing
    for (const [id, args] of [
      [3, { spool_code: "FC-0001" }],
      [4, { spool_code: "FC-0001", confirm: false }],
    ] as const) {
      const gone = await request.post("/api/mcp", {
        headers: auth,
        data: { jsonrpc: "2.0", id, method: "tools/call", params: { name: "filament_spool_delete", arguments: args } },
      });
      const body = (await gone.json()) as { result: { isError: boolean; content: { text: string }[] } };
      expect(body.result.isError).toBe(true);
      expect(body.result.content[0].text).toContain("confirm_required");
    }

    const read = await request.post("/api/mcp", {
      headers: auth,
      data: { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "filament_equipment_get", arguments: {} } },
    });
    expect(((await read.json()) as { result: { isError: boolean } }).result.isError).toBe(false);

    const none = await request.post("/api/mcp", { data: { jsonrpc: "2.0", id: 1, method: "ping" } });
    const wrong = await request.post("/api/mcp", {
      headers: { authorization: `Bearer fcm_${"A".repeat(43)}` },
      data: { jsonrpc: "2.0", id: 1, method: "ping" },
    });
    expect([none.status(), wrong.status()]).toEqual([401, 401]);
    expect(await none.text()).toBe(await wrong.text());
    expect((await request.get("/api/mcp", { headers: auth })).status()).toBe(405);
    expect(
      (
        await request.post("/api/mcp", {
          headers: { ...auth, origin: "https://evil.example" },
          data: { jsonrpc: "2.0", id: 1, method: "ping" },
        })
      ).status(),
    ).toBe(403);
  });

  test("the list shows the last use after it, and the log has the creation of the token with the interface as its source", async ({
    page,
  }) => {
    await page.goto("/settings");
    await expect(page.getByTestId(`mcp-token-${NAME}`)).not.toContainText("never");
    await page.goto("/data");
    const created = page.locator("tr").filter({ hasText: `API token created: ${NAME}` });
    await expect(created).toContainText("Interface");
    await expect(created).toContainText("token-create");
  });

  test("a token with the longest name is made (it widens the token table for the layout journeys that follow)", async ({ page }) => {
    expect(LONG_NAME).toHaveLength(64);
    await page.goto("/settings");
    await card(page).getByLabel("Token name").fill(LONG_NAME);
    await card(page).getByRole("button", { name: "Create token" }).click();
    await expect(page.getByTestId("mcp-new-token")).toContainText(`Token created: ${LONG_NAME}`);
    await expect(page.getByTestId(`mcp-token-${LONG_NAME}`)).toBeVisible();
  });

  for (const lang of LANGS) {
    for (const width of WIDTHS) {
      test(`with active tokens in the list (one with the longest name) the settings page does not scroll sideways at ${width}px in ${lang}`, async ({
        page,
        context,
      }) => {
        await expectNoSidewaysScroll(page, context, width, lang);
      });
    }
  }

  test("a revoke needs a confirmation; declining keeps the token, accepting stops it at once", async ({ page, request }) => {
    await page.goto("/settings");
    const row = page.getByTestId(`mcp-token-${NAME}`);
    page.once("dialog", (d) => d.dismiss());
    await row.getByRole("button", { name: "Revoke" }).click();
    await expect(row).toContainText("active");
    expect(
      (
        await request.post("/api/mcp", { headers: { authorization: `Bearer ${token}` }, data: { jsonrpc: "2.0", id: 1, method: "ping" } })
      ).status(),
    ).toBe(200);

    page.once("dialog", (d) => d.accept());
    await row.getByRole("button", { name: "Revoke" }).click();
    await expect(row).toContainText("revoked");
    await expect(row.getByRole("button", { name: "Revoke" })).toHaveCount(0);
    expect(
      (
        await request.post("/api/mcp", { headers: { authorization: `Bearer ${token}` }, data: { jsonrpc: "2.0", id: 1, method: "ping" } })
      ).status(),
    ).toBe(401);
  });

  test("the token with the longest name is revoked too, so the layout journeys below see the revoked state of the widest row", async ({
    page,
  }) => {
    await page.goto("/settings");
    const row = page.getByTestId(`mcp-token-${LONG_NAME}`);
    page.once("dialog", (d) => d.accept());
    await row.getByRole("button", { name: "Revoke" }).click();
    await expect(row).toContainText("revoked");
  });

  for (const lang of LANGS) {
    for (const width of WIDTHS) {
      test(`with revoked tokens in the list (one with the longest name) the settings page does not scroll sideways at ${width}px in ${lang}`, async ({
        page,
        context,
      }) => {
        await expectNoSidewaysScroll(page, context, width, lang);
      });
    }
  }

  test("the switch is put back off, and the endpoint is a 404 again", async ({ page, request }) => {
    await page.goto("/settings");
    await card(page).locator("#settings-mcp-enabled").uncheck();
    await card(page).getByRole("button", { name: "Save", exact: true }).first().click();
    await expect(card(page).getByRole("status").first()).toHaveText("Saved.");
    expect((await request.post("/api/mcp", { data: { jsonrpc: "2.0", id: 1, method: "ping" } })).status()).toBe(404);
  });

  for (const { lang, title } of [
    { lang: "en", title: "AI agent access" },
    { lang: "hu", title: "AI-ügynök hozzáférés" },
  ] as const) {
    test(`the settings page with the card, with a token in the list, loads without console errors in ${lang}`, async ({
      page,
      context,
    }) => {
      await context.addCookies([{ name: "fc_lang", value: lang, domain: "127.0.0.1", path: "/" }]);
      const errors = watchErrors(page);
      await page.goto("/settings");
      await page.waitForLoadState("networkidle");
      await expect(page.getByRole("heading", { name: title })).toBeVisible();
      await expect(page.getByTestId(`mcp-token-${NAME}`)).toBeVisible();
      expect(errors).toEqual([]);
    });
  }
});
