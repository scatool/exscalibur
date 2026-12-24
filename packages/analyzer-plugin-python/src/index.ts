export {
  pipfileLockExtractor,
  poetryLockExtractor,
  pdmLockExtractor,
  pyprojectTomlExtractor,
  requirementsTxtExtractor,
} from "./extraction.ts";
export type { PythonOptions } from "./options.ts";

/** View attributes holding verbatim copies of Python lockfile records. */
export const nativeRecordAttributes: readonly string[] = ["pipenv:record", "python:lockRecord"];
