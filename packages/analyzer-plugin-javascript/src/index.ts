export { extractor as bunlockExtractor } from "./bunlock/index.ts";
export { extractor as denoLockExtractor } from "./denolock/index.ts";
export { extractor as packageJsonExtractor } from "./packagejson/index.ts";
export { extractor as packageLockJsonExtractor } from "./packagelockjson/index.ts";
export { extractor as pnpmLockExtractor } from "./pnpmlock/index.ts";
export { extractor as yarnBerryExtractor } from "./yarnberry/index.ts";
export { extractor as yarnLockExtractor } from "./yarnlock/index.ts";
export type { JavaScriptOptions } from "./options.ts";

/**
 * View attributes holding verbatim copies of lockfile records. They let a reviewer compare a view
 * with its native input; the normalized fields already carry everything the result model uses.
 */
export const nativeRecordAttributes: readonly string[] = [
  "npm:metadata",
  "yarn:record",
  "pnpm:snapshot",
  "bun:tuple",
];
