export declare const COVERAGE_MARKER: string;
export interface CoverageMetric {
  pct: number;
}
export declare function coverageMarkdown(
  summary: Record<string, unknown>,
  thresholds: { statements: number; branches: number; functions: number; lines: number },
  tests: { passed: number; failed: number; skipped: number },
  options?: { lowest?: number },
): string;
