// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { StatusIcon } from "@/components/status-icon";

describe("StatusIcon: a print's result is a named image, not a colour", () => {
  afterEach(cleanup);

  it("a successful print is a labelled tick in the ok colour", () => {
    render(<StatusIcon ok label="Neutral success" />);
    const icon = screen.getByRole("img", { name: "Neutral success" });
    expect(icon.getAttribute("class")).toContain("text-ok");
    expect(icon.getAttribute("class")).not.toContain("text-danger");
    expect(icon.querySelector("path")?.getAttribute("d")).toBe("M3 8.5l3 3 7-7");
  });

  it("a failed print is a labelled cross in the danger colour", () => {
    render(<StatusIcon ok={false} label="Neutral failure" />);
    const icon = screen.getByRole("img", { name: "Neutral failure" });
    expect(icon.getAttribute("class")).toContain("text-danger");
    expect(icon.getAttribute("class")).not.toContain("text-ok");
    expect(icon.querySelector("path")?.getAttribute("d")).toBe("M4 4l8 8M12 4l-8 8");
  });

  it("the label is also the title, so the hover text matches the name", () => {
    render(<StatusIcon ok={false} label="Neutral failure" />);
    expect(screen.getByRole("img", { name: "Neutral failure" }).querySelector("title")?.textContent).toBe("Neutral failure");
  });
});
