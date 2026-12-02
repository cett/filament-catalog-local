// Shared set-up for the DOM tests: jsdom + Testing Library. A component test file opts into jsdom with
// `// @vitest-environment jsdom` at its top, mocks the next/* modules it needs (stand-ins in ./next-stubs), and renders
// through renderLocalized so the client components see the same i18n context the root layout gives them.
import { cleanup, render, type RenderResult } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach } from "vitest";
import { I18nProvider } from "@/i18n/client";
import type { Locale } from "@/i18n/core";

afterEach(() => {
  cleanup();
});

/** Renders a client component inside the i18n provider, the way the root layout does. */
export function renderLocalized(ui: ReactElement, locale: Locale = "hu"): RenderResult {
  return render(<I18nProvider locale={locale}>{ui}</I18nProvider>);
}
