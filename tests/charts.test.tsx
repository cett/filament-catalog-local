// The chart helpers are server components (Donut and Gauge await the request language) or plain markup (BarList,
// RangeBar). Every cell renders them through the server render helper and reads the markup.
import { describe, expect, it, vi } from "vitest";
import { BarList, Donut, FAMILY_COLORS, Gauge, RangeBar, familyColor } from "@/components/charts";
import { tFor, type Locale } from "@/i18n/core";
import { fmtG, fmtNum } from "@/lib/format";
import { renderPage } from "./render-page";

// The request language comes from the language cookie; the cell sets the value it needs before rendering.
const cookie = vi.hoisted(() => ({ lang: "en" as string }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (name === "fc_lang" ? { name, value: cookie.lang } : undefined),
    set: () => undefined,
  }),
}));

const setLocale = (locale: Locale) => {
  cookie.lang = locale;
};
/** The markup as HTML text: the characters the attributes and text nodes escape are written as entities. */
const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;");
const count = (html: string, needle: string) => html.split(needle).length - 1;

describe("the donut chart", () => {
  it("draws one segment per positive value, and skips the zero", async () => {
    setLocale("en");
    const html = await renderPage(
      <Donut
        data={[
          { label: "DEMO PLA", value: 1500, color: "#111111" },
          { label: "DEMO PETG", value: 0, color: "#222222" },
          { label: "DEMO ABS", value: 500, color: "#333333" },
        ]}
        total={2000}
        centerLabel="g"
      />,
    );
    expect(count(html, 'class="donut-seg"')).toBe(2);
    expect(html).toContain(`stroke="#111111"`);
    expect(html).toContain(`stroke="#333333"`);
    expect(html).not.toContain(`stroke="#222222"`);
  });

  it("the centre shows the total in kilograms and the centre label", async () => {
    setLocale("en");
    const html = await renderPage(
      <Donut data={[{ label: "DEMO PLA", value: 2000, color: "#111111" }]} total={2000} centerLabel="kg stock" />,
    );
    // the whole text node, so that a wrongly scaled total (20.00) cannot pass for 2.00
    expect(html).toContain(`>${escapeHtml(fmtNum(2, 2, "en"))}</text>`);
    expect(html).toContain("kg stock");
  });

  it("each segment has a tooltip with its label and weight", async () => {
    setLocale("en");
    const html = await renderPage(<Donut data={[{ label: "DEMO PLA", value: 1500, color: "#111111" }]} total={1500} centerLabel="g" />);
    expect(html).toContain(escapeHtml(`DEMO PLA: ${fmtG(1500, "en")}`));
  });

  it("the accessible label lists every segment with its weight", async () => {
    setLocale("en");
    const data = [
      { label: "DEMO PLA", value: 1500, color: "#111111" },
      { label: "DEMO ABS", value: 500, color: "#333333" },
    ];
    const html = await renderPage(<Donut data={data} total={2000} centerLabel="g" />);
    const list = data.map((s) => `${s.label} ${fmtG(s.value, "en")}`).join(", ");
    expect(html).toContain(`aria-label="${escapeHtml(tFor("en")("ui.donut.aria", { list }))}"`);
  });

  it("with no stock the donut draws no segment and still shows the zero total", async () => {
    setLocale("en");
    const html = await renderPage(<Donut data={[{ label: "DEMO PLA", value: 0, color: "#111111" }]} total={0} centerLabel="g" />);
    expect(count(html, 'class="donut-seg"')).toBe(0);
    expect(html).toContain(escapeHtml(fmtNum(0, 2, "en")));
  });

  it("the labels follow the language of the request", async () => {
    setLocale("hu");
    const data = [{ label: "DEMO PLA", value: 1500, color: "#111111" }];
    const html = await renderPage(<Donut data={data} total={1500} centerLabel="g" />);
    const list = `DEMO PLA ${fmtG(1500, "hu")}`;
    expect(html).toContain(`aria-label="${escapeHtml(tFor("hu")("ui.donut.aria", { list }))}"`);
    expect(html).toContain(escapeHtml(`DEMO PLA: ${fmtG(1500, "hu")}`));
    setLocale("en");
  });
});

describe("the bar list", () => {
  it("each row shows its label and its right-hand text", async () => {
    const html = await renderPage(
      <BarList
        rows={[
          { label: "DEMO PLA", value: 50, color: "#111111", right: "50 pcs" },
          { label: "DEMO ABS", value: 25, color: "#333333", right: "25 pcs" },
        ]}
      />,
    );
    expect(html).toContain("DEMO PLA");
    expect(html).toContain("50 pcs");
    expect(html).toContain("25 pcs");
  });

  it("the bar width is relative to the largest value", async () => {
    const html = await renderPage(
      <BarList
        rows={[
          { label: "DEMO PLA", value: 50, color: "#111111", right: "a" },
          { label: "DEMO ABS", value: 25, color: "#333333", right: "b" },
        ]}
      />,
    );
    expect(html).toContain("width:100%");
    expect(html).toContain("width:50%");
  });

  it("rows that are all zero keep an empty scale instead of dividing by zero", async () => {
    const html = await renderPage(<BarList rows={[{ label: "DEMO PLA", value: 0, color: "#111111", right: "0" }]} />);
    expect(html).toContain("width:0%");
    expect(html).not.toContain("NaN");
  });
});

describe("the gauge", () => {
  it("the meter reports the remaining share and fills to it", async () => {
    setLocale("en");
    const html = await renderPage(<Gauge value={30} max={100} basis="measured" />);
    expect(html).toContain(`aria-valuenow="30"`);
    expect(html).toContain(`aria-label="${escapeHtml(tFor("en")("ui.gauge.approx", { pct: 30 }))}"`);
    expect(html).toContain("width:30%");
  });

  it.each([
    [10, "var(--color-danger)"],
    [20, "var(--color-danger)"],
    [21, "var(--color-warn)"],
    [45, "var(--color-warn)"],
    [46, "var(--color-ok)"],
  ])("a remaining share of %i percent is coloured with %s", async (value, color) => {
    const html = await renderPage(<Gauge value={value} max={100} basis="measured" />);
    expect(html).toContain(color);
  });

  it("a remaining share above the maximum is capped at full and below zero at empty", async () => {
    const over = await renderPage(<Gauge value={150} max={100} basis="measured" />);
    expect(over).toContain(`aria-valuenow="100"`);
    const under = await renderPage(<Gauge value={-5} max={100} basis="measured" />);
    expect(under).toContain(`aria-valuenow="0"`);
  });

  it("an unknown remaining amount is a striped empty meter with no invented value", async () => {
    setLocale("en");
    const html = await renderPage(<Gauge value={null} max={100} basis="measured" />);
    expect(html).toContain(`aria-label="${escapeHtml(tFor("en")("ui.gauge.unknown"))}"`);
    expect(html).not.toContain("aria-valuenow");
    expect(html).toContain("repeating-linear-gradient");
    expect(html).not.toContain("bar-fill");
  });

  it("a missing or zero maximum is treated as unknown", async () => {
    const html = await renderPage(<Gauge value={30} max={0} basis="measured" />);
    expect(html).not.toContain("aria-valuenow");
    expect(html).not.toContain("bar-fill");
  });

  it("an estimated remaining amount fades the fill", async () => {
    const html = await renderPage(<Gauge value={30} max={100} basis="estimate" />);
    expect(html).toContain("opacity:0.65");
  });

  it("the gauge label follows the language of the request", async () => {
    setLocale("hu");
    const html = await renderPage(<Gauge value={30} max={100} basis="measured" />);
    expect(html).toContain(`aria-label="${escapeHtml(tFor("hu")("ui.gauge.approx", { pct: 30 }))}"`);
    setLocale("en");
  });
});

describe("the range bar", () => {
  it("places the interval on the shared scale", async () => {
    const html = await renderPage(<RangeBar min={20} max={40} lo={0} hi={100} />);
    expect(html).toContain("left:20%;width:20%");
  });

  it("a single value gets a minimum visible width", async () => {
    const html = await renderPage(<RangeBar min={50} max={50} lo={0} hi={100} />);
    expect(html).toContain("left:50%;width:2.5%");
  });

  it("a range with one end missing is drawn as a point at the known end", async () => {
    const onlyMax = await renderPage(<RangeBar min={null} max={60} lo={0} hi={100} />);
    expect(onlyMax).toContain("left:60%;width:2.5%");
    const onlyMin = await renderPage(<RangeBar min={30} max={null} lo={0} hi={100} />);
    expect(onlyMin).toContain("left:30%;width:2.5%");
  });

  it("a range with no data draws an empty track", async () => {
    const html = await renderPage(<RangeBar min={null} max={null} lo={0} hi={100} />);
    expect(html).toContain("bg-line/60");
    expect(html).not.toContain("absolute");
  });

  it("the left edge stops at 97 percent so the bar stays inside the track", async () => {
    const html = await renderPage(<RangeBar min={100} max={100} lo={0} hi={100} />);
    expect(html).toContain("left:97%");
  });

  it("the bar takes the colour it is given", async () => {
    const html = await renderPage(<RangeBar min={10} max={20} lo={0} hi={100} color="#ff0000" />);
    expect(html).toContain("background:#ff0000");
  });
});

describe("the family colours", () => {
  it("a known material family keeps its colour and an unknown one gets the neutral grey", () => {
    expect(familyColor("PLA")).toBe(FAMILY_COLORS.PLA);
    expect(familyColor("PLA")).toBe("#4ade80");
    expect(familyColor("DEMO Unknown Family")).toBe("#64748b");
  });
});
