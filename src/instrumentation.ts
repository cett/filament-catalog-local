// Runs once when the server starts (Next.js calls register() before it answers a request). The host check in src/proxy.ts
// loads lazily, at the first request, so without this an invalid item of FILAMENT_CATALOG_ALLOWED_HOSTS would be reported only
// when someone first opens the app. Importing the module checks the setting and writes the one warning per invalid item.
export async function register(): Promise<void> {
  await import("@/proxy");
}
