// CLI for the CI steps: prints the coverage and test markdown to stdout. The job summary and the pull request comment both
// take this output. Reads coverage/coverage-summary.json (json-summary reporter), coverage/tests.json (vitest json reporter)
// and coverage-thresholds.json (the floors the vitest config also reads). A missing file is reported, not thrown. The result
// of the checks job comes in CHECKS_RESULT ("success", "failure", ...); the logic is in coverage-markdown.mjs.
import { readFileSync } from "node:fs";
import { reportMarkdown } from "./coverage-markdown.mjs";

const read = (path) => JSON.parse(readFileSync(path, "utf8"));

process.stdout.write(reportMarkdown(read, { checks: process.env.CHECKS_RESULT, root: process.cwd() }));
