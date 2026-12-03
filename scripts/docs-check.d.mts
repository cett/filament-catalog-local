export declare const LANGS: string[];
export declare const CHAPTERS: string[];
export declare const README_MAX_LINES: number;
export interface PendingScript {
  name: string;
  reason: string;
}
export declare const PENDING_D3: PendingScript[];
export interface DocsRepo {
  /** The text of a file (path relative to the repository root, with `/`), or null when there is no such file. */
  read(file: string): string | null;
  /** The entry names of a folder, or null when there is no such folder. */
  readdir(dir: string): string[] | null;
  /** True for an existing file or folder. */
  exists(file: string): boolean;
  envNames: string[];
  scripts: string[];
  /** The dictionary keys (`nav.<name>`) of the menu items, read from the text of src/components/nav.tsx. */
  navKeys: string[];
  /** The parsed dictionary of each language (`hu`, `en`): key to text. */
  dictionaries: Record<string, Record<string, string>>;
}
export interface DocsProblem {
  file: string;
  message: string;
}
export interface DocsResult {
  errors: DocsProblem[];
  info: string[];
}
export declare function headings(text: string): { level: number; text: string }[];
export declare function slugs(text: string): string[];
export declare function extractEnvNames(envSource: string): string[];
export declare function extractNavKeys(navSource: string): string[];
export declare function namesScript(text: string, name: string): boolean;
export declare function lineCount(text: string): number;
export declare function checkDocs(repo: DocsRepo, pending?: PendingScript[]): DocsResult;
export declare function fsRepo(root: string): DocsRepo;
export declare function main(
  argv: string[],
  defaultRoot: string,
  makeRepo: (root: string) => DocsRepo,
  log: { log: (line: string) => void; error: (line: string) => void },
  pending?: PendingScript[],
): number;
