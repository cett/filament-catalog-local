import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// The one contract of the server actions towards the user: the `?ok=` / `?err=` flash redirect is built in ONE place,
// src/server/action.ts (`back`, `guard`). Nothing else in src imports `redirect`. `notFound` and the client router hooks
// (useRouter, usePathname, ...) stay allowed, and so does `revalidatePath`: five actions legitimately pick their own target.
// ESLint does NOT merge the options of two blocks that set the same rule for the same file: the later one replaces the
// earlier, so every block that sets `no-restricted-imports` below spreads this entry itself.
const REDIRECT_ONLY_IN_ACTION_HELPER = {
  name: "next/navigation",
  importNames: ["redirect"],
  message: "Redirect through back() / guard() in src/server/action.ts: it is the one place that builds the ?ok= / ?err= flash URL.",
};

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([".next/**", "data/**", "dist/**", "runtime/**", "drizzle/**", "coverage/**", "next-env.d.ts", "node_modules/**"]),
  // a csomagolt indító sima CommonJS: a mellékelt node.exe közvetlenül futtatja
  { files: ["**/*.cjs"], rules: { "@typescript-eslint/no-require-imports": "off" } },
  // the environment is read in ONE place: src/config/env.ts (the list of variables, their defaults and `.env.example`).
  // Next.js's own config (next.config.ts) and the scripts are outside src and keep reading it themselves.
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/config/env.ts"],
    rules: {
      "no-restricted-properties": [
        "error",
        {
          object: "process",
          property: "env",
          message: "Read the environment through src/config/env.ts, and add the variable to its list and to .env.example.",
        },
      ],
    },
  },
  // the flash redirect contract (see REDIRECT_ONLY_IN_ACTION_HELPER): every file in src except the helper module itself.
  // src/app and src/components get the same entry again in the data-boundary block below, which replaces this one for them.
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/server/action.ts"],
    rules: { "no-restricted-imports": ["error", { paths: [REDIRECT_ONLY_IN_ACTION_HELPER] }] },
  },
  // the data boundary: pages, components and route handlers do not import the database layer or the driver. They call the
  // read functions in src/server (which are the only importers, together with src/db itself and the scripts).
  {
    files: ["src/app/**/*.{ts,tsx}", "src/components/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [REDIRECT_ONLY_IN_ACTION_HELPER],
          patterns: [
            {
              group: ["drizzle-orm", "better-sqlite3", "**/db/*"],
              message: "Pages, components and routes do not touch the database layer: add a read function in src/server and call it.",
            },
          ],
        },
      ],
    },
  },
]);
