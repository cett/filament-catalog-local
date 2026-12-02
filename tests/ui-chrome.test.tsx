// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QuitButton } from "@/components/quit-button";
import { LanguageSwitcher } from "@/components/language-switcher";
import { LanguagePicker } from "@/components/language-picker";
import { tFor } from "@/i18n/core";
import { renderLocalized } from "./ui-helpers";

const router = vi.hoisted(() => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/catalog",
  useSearchParams: () => new URLSearchParams(),
}));
const actions = vi.hoisted(() => ({ setLanguageAction: vi.fn(async () => undefined) }));
vi.mock("@/i18n/actions", () => actions);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  router.refresh.mockClear();
  actions.setLanguageAction.mockClear();
});

/** A fetch stand-in: GET /api/quit answers with `enabled`; any other call is recorded and answered with ok. */
function stubFetch(enabled: boolean | "bad-status" | "network" | { body: unknown }) {
  const posts: Array<{ url: string; init?: RequestInit }> = [];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      posts.push({ url, init });
      return new Response(null, { status: 200 });
    }
    if (enabled === "network") throw new TypeError("network down");
    if (enabled === "bad-status") return new Response("nope", { status: 500 });
    const body = typeof enabled === "object" ? enabled.body : { enabled };
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  });
  vi.stubGlobal("fetch", fetchMock);
  return { posts, fetchMock };
}

describe("the quit button: only shown when the app runs under the Windows launcher", () => {
  it("is hidden when the quit switch is off", async () => {
    stubFetch(false);
    renderLocalized(<QuitButton />, "en");
    await waitFor(() => expect(screen.queryByRole("button")).toBeNull());
  });

  it("is hidden when the status request fails with an HTTP error", async () => {
    stubFetch("bad-status");
    renderLocalized(<QuitButton />, "en");
    await waitFor(() => expect(screen.queryByRole("button")).toBeNull());
  });

  it("is hidden when the status request cannot reach the server", async () => {
    stubFetch("network");
    renderLocalized(<QuitButton />, "en");
    await waitFor(() => expect(screen.queryByRole("button")).toBeNull());
  });

  it.each([
    ["an answer without the switch", {}],
    ["a null answer", null],
    ["a switch that is a string", { enabled: "yes" }],
    ["a switch that is a number", { enabled: 1 }],
  ])("is hidden for %s: only a real true turns it on", async (_label, body) => {
    const { fetchMock } = stubFetch({ body });
    renderLocalized(<QuitButton />, "en");
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    // let the answer be read and applied before the absence is asserted
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("is shown when the switch is on, and a cancelled confirmation sends nothing", async () => {
    const { posts } = stubFetch(true);
    vi.spyOn(window, "confirm").mockReturnValue(false);
    renderLocalized(<QuitButton />, "en");
    fireEvent.click(await screen.findByRole("button", { name: tFor("en")("nav.quit") }));
    expect(window.confirm).toHaveBeenCalledWith(tFor("en")("nav.quit.confirm"));
    expect(posts).toHaveLength(0);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a confirmed quit sends the POST with the custom header and shows the goodbye", async () => {
    const { posts } = stubFetch(true);
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderLocalized(<QuitButton />, "en");
    fireEvent.click(await screen.findByRole("button", { name: tFor("en")("nav.quit") }));
    expect(posts).toHaveLength(1);
    expect(posts[0].url).toBe("/api/quit");
    expect((posts[0].init?.headers as Record<string, string>)["x-fc-quit"]).toBe("1");
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByText(tFor("en")("nav.quit.done.title"))).toBeTruthy();
  });

  it("the goodbye still shows when the server stops before it can answer the quit request", async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") throw new TypeError("connection reset");
      return new Response(JSON.stringify({ enabled: true }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderLocalized(<QuitButton />, "en");
    fireEvent.click(await screen.findByRole("button", { name: tFor("en")("nav.quit") }));
    expect(await screen.findByRole("alert")).toBeTruthy();
  });
});

describe("the language switcher: HU | EN, the choice is saved and the page reloads its data", () => {
  it("marks the current language as pressed and labels the group", () => {
    renderLocalized(<LanguageSwitcher />, "hu");
    expect(screen.getByRole("group", { name: tFor("hu")("lang.switcher.aria") })).toBeTruthy();
    expect(screen.getByRole("button", { name: "hu" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "en" }).getAttribute("aria-pressed")).toBe("false");
  });

  it("choosing the other language saves it and refreshes the route", async () => {
    renderLocalized(<LanguageSwitcher />, "hu");
    fireEvent.click(screen.getByRole("button", { name: "en" }));
    await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(1));
    expect(actions.setLanguageAction).toHaveBeenCalledWith("en");
  });

  it("choosing the language already in use does nothing", () => {
    renderLocalized(<LanguageSwitcher />, "en");
    fireEvent.click(screen.getByRole("button", { name: "en" }));
    expect(actions.setLanguageAction).not.toHaveBeenCalled();
    expect(router.refresh).not.toHaveBeenCalled();
  });
});

describe("the first-run language picker", () => {
  it("offers both languages, each with its own name, and shows the title in both", () => {
    renderLocalized(<LanguagePicker />, "hu");
    const hu = tFor("hu")("lang.name.hu");
    const en = tFor("en")("lang.name.en");
    expect(screen.getByRole("button", { name: new RegExp(hu) })).toBeTruthy();
    expect(screen.getByRole("button", { name: new RegExp(en) })).toBeTruthy();
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByRole("heading").textContent).toContain(" / ");
  });

  it("each language button is a form submit with its own language code", () => {
    const { container } = renderLocalized(<LanguagePicker />, "hu");
    const buttons = container.querySelectorAll('form button[type="submit"]');
    expect(Array.from(buttons).map((b) => b.getAttribute("lang"))).toEqual(["hu", "en"]);
  });
});
