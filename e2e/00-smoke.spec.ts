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
