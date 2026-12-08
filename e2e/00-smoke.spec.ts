import { expect, test } from "@playwright/test";

// The set-up itself: the built app answers on the loopback address, with its own database, and an empty one shows the
// language picker. It only LOOKS at the picker: choosing a language is the first journey, which needs the app untouched.

test("the app is up and its database answers", async ({ request }) => {
  const res = await request.get("/api/health");
  expect(res.status()).toBe(200);
  expect(await res.json()).toEqual({ status: "ok", db: "ok" });
});

test("an empty app opens on the language picker, in both languages", async ({ page }) => {
  await page.goto("/");
  const picker = page.getByRole("dialog");
  await expect(picker).toBeVisible();
  await expect(picker.getByRole("button", { name: /English/ })).toBeVisible();
  await expect(picker.getByRole("button", { name: /Magyar/ })).toBeVisible();
});

// The favicon: the three icon files answer with the right content type, and the head of a page links the vector icon and
// the touch icon. A request only reads, so it does not touch the untouched first-start state.
test("the favicon routes answer and the head links the icons", async ({ request }) => {
  const svg = await request.get("/icon.svg");
  expect(svg.status()).toBe(200);
  expect(svg.headers()["content-type"]).toContain("image/svg+xml");
  expect((await svg.text()).startsWith("<svg")).toBe(true);

  const touch = await request.get("/apple-icon.png");
  expect(touch.status()).toBe(200);
  expect(touch.headers()["content-type"]).toContain("image/png");
  const png = await touch.body();
  expect([...png.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);

  const ico = await request.get("/favicon.ico");
  expect(ico.status()).toBe(200);
  expect(ico.headers()["content-type"]).toMatch(/image\/(x-icon|vnd\.microsoft\.icon)/);
  const icoBytes = await ico.body();
  expect([...icoBytes.subarray(0, 4)]).toEqual([0, 0, 1, 0]);

  const html = await (await request.get("/")).text();
  expect(html).toMatch(/<link rel="icon" href="\/icon\.svg[^"]*"[^>]*type="image\/svg\+xml"/);
  expect(html).toMatch(/<link rel="apple-touch-icon" href="\/apple-icon\.png[^"]*"/);
});
