// @vitest-environment jsdom
// Gap pin of FitWhy (src/components/tuttirial/fit.tsx). A mutation run of the fit step left one hole: dropping the `fit === null` part of
// the first condition survived, because no cell renders FitWhy with empty reasons and a fit that is NOT null. computeFit returns that
// shape when the entry has no requirement at all (fit "ideal", reasons []), and then FitWhy must render nothing, while the same empty
// reasons with no fit (no equipment saved) render the hint to enter the printer. NEW cells, no golden file; the existing goldens are untouched.
import { describe, expect, it } from "vitest";
import { FitWhy } from "@/components/tuttirial/fit";
import { tFor } from "@/i18n/core";
import type { FitResult } from "@/lib/fit";
import { renderLocalized } from "../ui-helpers";

const tEn = tFor("en");

const result = (fit: FitResult["fit"]): FitResult => ({ fit, reasons: [], dryerWarnings: [] });

describe("FitWhy with no reasons", () => {
  it("a known fit and no reasons renders nothing", () => {
    const { container } = renderLocalized(<FitWhy fit={result("ideal")} />, "en");
    expect(container.innerHTML).toBe("");
  });
  it("every known fit with no reasons renders nothing", () => {
    for (const fit of ["ideal", "ok", "limit", "no"] as const) {
      const { container, unmount } = renderLocalized(<FitWhy fit={result(fit)} />, "en");
      expect(container.innerHTML, fit).toBe("");
      unmount();
    }
  });
  it("no fit and no reasons renders the hint to enter the printer", () => {
    const { container } = renderLocalized(<FitWhy fit={result(null)} />, "en");
    expect(container.textContent).toBe(tEn("tut.fit.noPrinter"));
    expect(container.querySelectorAll("p")).toHaveLength(1);
  });
});
