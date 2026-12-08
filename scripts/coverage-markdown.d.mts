export declare const COVERAGE_MARKER: string;
export interface CoverageMetric {
  pct: number;
}
export interface TestCounts {
  passed: number;
  failed: number;
  skipped: number;
}
export declare function repoRelative(name: string, root?: string): string;
export declare function coverageMarkdown(
  summary: Record<string, unknown>,
  thresholds: { statements: number; branches: number; functions: number; lines: number },
  tests: TestCounts,
  options?: { lowest?: number; root?: string; checks?: string },
): string;
export declare function unavailableMarkdown(reason: string, checks?: string, tests?: TestCounts | null): string;
export declare const E2E_RESULT_FILE: string;
export declare function e2eMarkdown(read: (path: string) => unknown, result?: string): string;
export declare function reportMarkdown(read: (path: string) => unknown, options?: { checks?: string; root?: string; e2e?: string }): string;
