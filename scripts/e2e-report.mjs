// CLI for the end-to-end job: prints the end-to-end markdown of the run to stdout, for the job summary of that job. Reads
// e2e-results.json (the json reporter of Playwright, in the working directory). The result of the job comes in E2E_RESULT
// ("success", "failure", ...); the logic is in coverage-markdown.mjs.
import { readFileSync } from "node:fs";
import { E2E_RESULT_FILE, e2eMarkdown } from "./coverage-markdown.mjs";

// the pull request comment reads the file where the artifact was downloaded, this job where the reporter wrote it
const read = (path) => JSON.parse(readFileSync(path === E2E_RESULT_FILE ? "e2e-results.json" : path, "utf8"));

process.stdout.write(e2eMarkdown(read, process.env.E2E_RESULT || "unknown"));
