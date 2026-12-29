import type { TFn } from "@/i18n/core";

/**
 * The bar of the Windows launcher's local network mode, on every page while the mode is on: the app has no sign-in, so the one
 * who uses it must see that others on the network reach it too, and how to switch that off.
 */
export function LanBanner({ t, address }: { t: TFn; address: string | null }) {
  if (address === null) return null;
  return (
    <p role="status" className="mb-4 rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-warn [overflow-wrap:anywhere]">
      {t("lan.banner", { url: address })}
    </p>
  );
}
