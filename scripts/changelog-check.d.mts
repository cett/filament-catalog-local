export declare const GUARDED_PREFIXES: string[];
export declare const CHANGELOG_FILE: string;
export declare const MIN_REASON_CHARS: number;
export interface ChangelogVerdict {
  ok: boolean;
  guarded: string[];
  reason: string | null;
  message: string;
}
export declare function noneReason(prBody: string | null | undefined): string | null;
export declare function main(
  argv: string[],
  env: { PR_BODY?: string },
  listChangedFiles: (base: string, head: string) => string[],
  log: { log: (line: string) => void; error: (line: string) => void },
): number;
export declare function needsChangelog(changedFiles: string[], prBody?: string | null): ChangelogVerdict;
