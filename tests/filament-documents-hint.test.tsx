// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { FilamentDocuments } from "@/components/filament-page/documents";
import { tFor } from "@/i18n/core";
import { renderLocalized } from "./ui-helpers";

vi.mock("@/app/actions", () => ({ deleteDocumentAction: async () => undefined, uploadAction: async () => undefined }));
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));

// The upload hint names the limit in effect (the advanced setting, passed in by the server page), not a fixed 10 MB.
const t = tFor("en");
const render = (maxMb: number) =>
  renderLocalized(
    <FilamentDocuments documents={[]} datasheetUrl={null} tdsUrl={null} sdsUrl={null} hidden={null} maxMb={maxMb} t={t} />,
    "en",
  );

describe("the upload hint of the filament page", () => {
  it("shows the limit it is given, and not a fixed 10 MB", () => {
    const { unmount } = render(5);
    expect(screen.getByText(/max\. 5 MB/)).toBeTruthy();
    expect(screen.queryByText(/10 MB/)).toBeNull();
    unmount();
  });
});
