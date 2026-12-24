import { posix } from "node:path";
import { parse as parseToml } from "smol-toml";
import type { AnalyzerResult, FileExtractionContext, JsonObject } from "@scatool/analyzer-core";
import { createPypiPurl } from "../python-utils.ts";
import { PythonObservation } from "./observation.ts";
import {
  normalizePackageName,
  optionalText,
  readMetadataList,
  readMetadataTable,
  toNativeJson,
} from "./native-metadata.ts";

type Table = Record<string, unknown>;

/**
 * One pylock.toml observation: https://packaging.python.org/en/latest/specifications/pylock-toml
 * Every [[packages]] entry is a view of the lock. The lock does not say which entries a project
 * declaration selects, so all of them hang off one `locked-packages` root; current declarations
 * are a separate observation of pyproject.toml.
 */
export function pylockResult(
  content: string,
  context: FileExtractionContext,
  manifest?: string,
): AnalyzerResult {
  const native = readMetadataTable(parseToml(content));

  // Spec: an unsupported major version is an error, a newer minor version a warning.
  const lockVersion = native["lock-version"];
  const [major, minor] = (typeof lockVersion === "string" ? lockVersion : "")
    .split(".")
    .map(Number);
  if (major !== 1)
    throw new Error(`Unsupported pylock lock-version ${JSON.stringify(lockVersion)}, expected 1.x`);

  if (!Array.isArray(native.packages)) throw new Error("pylock requires a [[packages]] array");
  const records = native.packages.map((entry) => {
    const record = readMetadataTable(entry);
    if (!optionalText(record.name)) throw new Error("pylock package requires a name");
    readMetadataList(record.dependencies).forEach(readMetadataTable);
    return record;
  });

  const observation = new PythonObservation(context, "pylock", "locked");
  const root = observation.addRoot(observation.addProject(), "locked-packages");
  if (minor! > 0)
    observation.addIssue(
      "unsupported_lock_version",
      `lock-version ${JSON.stringify(lockVersion)} is newer than the supported 1.0`,
    );

  // The project can be one of its own lock entries. It is the subject, not one of its packages;
  // a released distribution of the same name (e.g. pinned in a detached environment) is not it.
  const projectName = manifestProjectName(manifest);
  const isProject = records.map(
    (record) =>
      projectName !== undefined &&
      normalizePackageName(String(record.name)) === projectName &&
      isLocalEntry(record),
  );

  const applicability = (record: Table): JsonObject =>
    toNativeJson(
      Object.fromEntries(
        ["marker", "requires-python"]
          .filter((key) => record[key] !== undefined)
          .map((key) => [key, record[key]]),
      ),
    ) as JsonObject;

  const viewIds = records.map((record, index) => {
    if (isProject[index]) return undefined;

    const id = `package:${index}`;
    const purl = createPypiPurl(
      normalizePackageName(String(record.name)),
      optionalText(record.version),
    );
    if (!observation.result.packages.some((pkg) => pkg.purl === purl))
      observation.result.packages.push({ purl, evidence: [context.relativeFile] });
    observation.nodes.push({
      id,
      purl,
      locator: id,
      // Recording dependencies is optional: their absence does not show that there are none.
      dependencyCompleteness: record.dependencies === undefined ? "unknown" : "complete",
      attributes: { "python:lockRecord": toNativeJson(record) },
    });

    const expression = applicability(record);
    observation.edges.push({
      from: root,
      to: id,
      status: "resolved",
      relation: "depends-on",
      ...(Object.keys(expression).length
        ? { selection: "conditional", condition: { language: "pylock:package", expression } }
        : { selection: "selected" }),
    });

    return id;
  });

  // Each dependency names exactly one other entry by the keys that tell it apart.
  records.forEach((record, index) => {
    const from = viewIds[index];
    if (from === undefined) return;

    for (const entry of readMetadataList(record.dependencies)) {
      const dependency = readMetadataTable(entry);
      const requested = {
        ...(optionalText(dependency.name) && { name: String(dependency.name) }),
        attributes: { "python:declaration": toNativeJson(dependency) },
      };
      const matches = records.flatMap((candidate, candidateIndex) =>
        matchesDependency(candidate, dependency) ? [candidateIndex] : [],
      );

      if (matches.length !== 1) {
        observation.addIssue(
          "unresolved_dependency",
          `Dependency ${JSON.stringify(dependency)} of ${String(record.name)} matches ${matches.length} package entries`,
        );
        observation.edges.push({
          from,
          status: "unresolved",
          relation: "depends-on",
          selection: "unknown",
          requested,
          attributes: {
            "python:candidateViews": matches.flatMap((match) => viewIds[match] ?? []),
          },
        });
        continue;
      }

      // A dependency on the project itself resolves, but it is not a package of the lock.
      const to = viewIds[matches[0]!];
      if (to === undefined) continue;

      const target = applicability(records[matches[0]!]!);
      observation.edges.push({
        from,
        to,
        status: "resolved",
        relation: "depends-on",
        requested,
        ...(Object.keys(target).length
          ? {
              selection: "conditional",
              condition: { language: "pylock:binding", expression: { target } },
            }
          : { selection: "selected" }),
      });
    }
  });

  const { packages: _packages, ...metadata } = native;
  return observation.finish("unknown", { "python:lockMetadata": toNativeJson(metadata) });
}

/** The normalized project name of the pyproject.toml beside the lock, when it states one. */
function manifestProjectName(manifest: string | undefined): string | undefined {
  if (manifest === undefined) return undefined;
  try {
    const name = optionalText(
      readMetadataTable(readMetadataTable(parseToml(manifest)).project).name,
    );
    return name && normalizePackageName(name);
  } catch {
    // An unreadable manifest is reported by its own observation.
    return undefined;
  }
}

/**
 * Whether an entry can be the local project: it has no released distribution or VCS source, and
 * a relative `directory` resolves to the directory of the lock. Absolute paths cannot be checked
 * against the scanned tree.
 */
function isLocalEntry(record: Table): boolean {
  if (record.sdist || record.wheels || record.archive || record.vcs) return false;
  const directory = record.directory === undefined ? {} : readMetadataTable(record.directory);
  const path = directory.path;
  if (typeof path !== "string" || path.startsWith("/") || /^[A-Za-z]:[\\/]/.test(path)) return true;
  // Spec: relative paths are relative to the lock and use POSIX separators.
  return posix.join(path, optionalText(directory.subdirectory) ?? "") === ".";
}

/** Every key the dependency sets equals the same key of the candidate entry. */
function matchesDependency(candidate: Table, dependency: Table): boolean {
  return Object.entries(dependency).every(([key, value]) => {
    const actual = candidate[key];
    return key === "name" && typeof value === "string" && typeof actual === "string"
      ? normalizePackageName(value) === normalizePackageName(actual)
      : isSubset(value, actual);
  });
}

/** Deep comparison where `expected` may set fewer table keys than `actual`. */
function isSubset(expected: unknown, actual: unknown): boolean {
  if (expected instanceof Date && actual instanceof Date)
    return expected.getTime() === actual.getTime();
  if (Array.isArray(expected))
    return (
      Array.isArray(actual) &&
      expected.length === actual.length &&
      expected.every((item, index) => isSubset(item, actual[index]))
    );
  if (typeof expected === "object" && expected !== null) {
    if (typeof actual !== "object" || actual === null) return false;
    return Object.entries(expected).every(([key, value]) =>
      isSubset(value, (actual as Table)[key]),
    );
  }
  return expected === actual;
}
