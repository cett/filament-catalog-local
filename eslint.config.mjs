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

// Forms and tables are built from the templates: Field (a label around one control), Select (the <select> with its options)
// and DataTable (the scrolling table). A hand-built text/number/date input, select, textarea or table in src/app or
// src/components is an error. Exempt by shape: an input that is a direct child of a Field (also through one `{...}`
// expression: a conditional or a `&&`), and the control types that carry no text label of their own (hidden, checkbox,
// radio, file, submit, button).
const FIELD = "JSXElement[openingElement.name.name='Field']";
const HAND_BUILT_CONTROLS = [
  {
    selector: "JSXOpeningElement[name.name='select']",
    message: "Build a select with the Select template (src/components/select.tsx) inside a Field, not by hand.",
  },
  {
    selector: "JSXOpeningElement[name.name='table']",
    message: "Build a table with the DataTable template (src/components/data-table.tsx), not by hand.",
  },
  {
    selector:
      "JSXElement[openingElement.name.name=/^(input|textarea)$/]" +
      `:not(${FIELD} > JSXElement, ${FIELD} > JSXExpressionContainer > JSXElement, ${FIELD} > JSXExpressionContainer > ConditionalExpression > JSXElement, ${FIELD} > JSXExpressionContainer > LogicalExpression > JSXElement)` +
      ":not(:has(JSXAttribute[name.name='type'][value.value=/^(hidden|checkbox|radio|file|submit|button)$/]))",
    message: "Wrap an input or a textarea as the direct child of a Field (src/components/field.tsx), not by hand.",
  },
];

// The documented exceptions: the files that keep hand-built controls (21 sites in 9 files), one line of reason each. Every
// entry starts with "stays:" (tests/lint-rules.test.ts reads this block and checks it). The list only shrinks: tests/lint-rules.test.ts
// pins this list AND the number of findings per file, so a new hand-built control in an allowed file fails the test; there
// are no per-line disables. The reasons that come back are: "named by aria-label only" (no visible label element: Field would
// add one and change the markup) and "shares a flex row or one label with another control" (a Field wraps ONE control).
const HAND_BUILT_ALLOWED = {
  "src/components/filament-page/spool-event-fields.tsx":
    "stays: the drying temperature and hours share ONE label in a flex span, named by aria-label only",
  "src/components/filament-page/sources.tsx": "stays: named by aria-label only; the select and the date share a flex row",
  "src/components/profile-form.tsx":
    "stays: FieldInput (documented), label in a div next to the origin picker; the colour picker and its hex box share a flex row",
  "src/components/compare-view.tsx": "stays: filter boxes named by aria-label only (no visible label)",
  "src/components/filament-page/notes.tsx": "stays: named by aria-label only (no label element); the date shares a flex row with a button",
  "src/components/nav.tsx":
    "stays: the sr-only label shape (a documented Field exception); the mobile search box is named by aria-label only",
  "src/components/filament-page/documents.tsx": "stays: named by aria-label only; the select shares a flex row with another control",
  "src/components/purchase-form.tsx": "stays: a filter box named by aria-label only",
  "src/components/tuttirial/filter-panel.tsx": "stays: the sr-only label shape (a documented Field exception)",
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
  // no console in src: a message goes through the logging helper (src/lib/log.ts), which is the one file allowed to call it.
  // Scripts, tests and the config files are outside src and are not covered. `no-console` is a rule of its own, so it composes
  // with the blocks below instead of replacing them (tests/lint-no-console.test.ts checks that both still fire).
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/lib/log.ts"],
    rules: { "no-console": "error" },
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
  // forms and tables come from the templates (see HAND_BUILT_CONTROLS). The two template files hold the raw elements, and the
  // allowed files are the shrinking list above. This is the only block that sets `no-restricted-syntax`: a later block that
  // sets it for these files would REPLACE this one (tests/lint-rules.test.ts catches that).
  {
    files: ["src/app/**/*.{ts,tsx}", "src/components/**/*.{ts,tsx}"],
    ignores: ["src/components/select.tsx", "src/components/data-table.tsx", ...Object.keys(HAND_BUILT_ALLOWED)],
    rules: { "no-restricted-syntax": ["error", ...HAND_BUILT_CONTROLS] },
  },
]);
