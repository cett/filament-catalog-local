import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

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
  // the data boundary: pages, components and route handlers do not import the database layer or the driver. They call the
  // read functions in src/server (which are the only importers, together with src/db itself and the scripts).
  {
    files: ["src/app/**/*.{ts,tsx}", "src/components/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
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
