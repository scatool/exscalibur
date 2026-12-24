import { readFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import {
  createDependencyGraph,
  filesExtractor,
  mergeResults,
  normalizeResult,
  readNormalizedTextFile,
  scanAndMarkFiles,
  type AnalyzerResult,
  type FileExtractionContext,
} from "@scatool/analyzer-core";
import { optionSchema, type PythonOptions } from "./options.ts";
import { pyprojectResult, requirementsResult } from "./python/declarations.ts";
import { lockResult, pipfileResult } from "./python/locks.ts";
import { pylockResult } from "./python/pylock.ts";
import { PYLOCK_FILE_NAME } from "./python-utils.ts";

// Keep the established conversion entry points alongside the extractor exports.
export { pyprojectResult, requirementsResult } from "./python/declarations.ts";
export { lockResult, pipfileResult } from "./python/locks.ts";
export { pylockResult } from "./python/pylock.ts";

/** The pyproject.toml beside a lock, when there is one. */
async function manifestAlongside(file: string): Promise<string | undefined> {
  try {
    return await readFile(join(dirname(file), "pyproject.toml"), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

function extractor(
  name: string,
  glob: string | string[],
  convert: (content: string, context: FileExtractionContext, manifest?: string) => AnalyzerResult,
  // "identity" only names the project; "declarations" also reports the manifest's own graph.
  manifest: false | "identity" | "declarations" = false,
  accepts: (file: string) => boolean = () => true,
) {
  return filesExtractor<PythonOptions>({
    name,
    version: 1,
    optionsSchema: optionSchema,
    markFiles: async function (codebase, options) {
      // Globs can be broader than the native file name grammar.
      const marker = { ...this, markFile: (file: string) => accepts(file) && this.markFile(file) };
      for (const pattern of [glob].flat())
        await scanAndMarkFiles(marker, codebase, pattern, options.ignore);
    },
    extractFile: async (file, _options, context) => {
      const content = await readNormalizedTextFile(file);
      if (!manifest) return convert(content, context);

      // Current declarations are independent: their failure must not erase a valid lock.
      const definitionFile = join(dirname(context.relativeFile), "pyproject.toml");
      let declarations: string | undefined;
      let failure: unknown;
      try {
        declarations = await manifestAlongside(file);
      } catch (error) {
        failure = error;
      }

      const result = convert(content, context, declarations);
      // Several locks can share one manifest, which has its own extractor.
      if (manifest === "identity") return result;
      try {
        if (failure !== undefined) throw failure;
        return declarations === undefined
          ? result
          : mergeResults([
              result,
              pyprojectResult(declarations, { ...context, relativeFile: definitionFile }),
            ]);
      } catch (error) {
        result.issues.push({
          code: `${name}.manifest_failed`,
          severity: "ERROR",
          file: definitionFile,
          message: `Unable to read current declarations: ${error instanceof Error ? error.message : String(error)}`,
        });
        result.graphs.push(
          createDependencyGraph({
            source: { extractor: "pyprojecttoml", files: [definitionFile] },
            interpretation: "unknown",
            rootCompleteness: "unknown",
            roots: [],
            nodes: [],
            edges: [],
          }),
        );
        return normalizeResult(result);
      }
    },
  });
}

export const requirementsTxtExtractor = extractor(
  "requirementstxt",
  "**/requirements*.txt",
  requirementsResult,
);

export const pyprojectTomlExtractor = extractor(
  "pyprojecttoml",
  "**/pyproject.toml",
  pyprojectResult,
);

export const pipfileLockExtractor = extractor("pipfilelock", "**/Pipfile.lock", pipfileResult);

export const poetryLockExtractor = extractor(
  "poetrylock",
  "**/poetry.lock",
  (content, context) => lockResult(content, context, "poetrylock"),
  "declarations",
);

export const pdmLockExtractor = extractor(
  "pdmlock",
  "**/pdm.lock",
  (content, context) => lockResult(content, context, "pdmlock"),
  "declarations",
);

export const pyLockExtractor = extractor(
  "pylock",
  // Spec file names: pylock.toml or pylock.<name>.toml, where <name> contains no dot.
  ["**/pylock.toml", "**/pylock.*.toml"],
  pylockResult,
  "identity",
  (file) => PYLOCK_FILE_NAME.test(basename(file)),
);
