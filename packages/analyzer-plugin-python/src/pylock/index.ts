import {
  type AnalyzerResult,
  type DependencyScope,
  type Extractor,
  type Issue,
  type Subproject,
  filesExtractor,
  addRelationship,
  ensurePackageExists,
  buildResult,
  initializeExtractionMaps,
  readNormalizedTextFile,
  readTextFile,
  scanAndMarkFiles,
} from "@scatool/analyzer-core";
import { basename, dirname, join } from "node:path/posix";
import { parse as parseToml } from "smol-toml";
import {
  PYLOCK_FILE_NAME,
  createPypiPurl,
  parsePythonDependencyName,
  pythonNameKey,
} from "../python-utils.ts";
import type { PythonOptions } from "../options.ts";
import { optionSchema } from "../options.ts";

/**
 * Root of a pylock.toml file.
 * Modeled after the official spec: https://packaging.python.org/en/latest/specifications/pylock-toml
 */
interface PyLock {
  "lock-version": string;
  environments?: string[];
  "requires-python"?: string;
  extras?: string[];
  "dependency-groups"?: string[];
  "default-groups"?: string[];
  "created-by": string;
  packages: PackagesEntry[];
  tool?: Record<string, unknown>;
}

/** One [[packages]] entry. */
interface PackagesEntry {
  name: string;
  version?: string;
  marker?: string;
  "requires-python"?: string;
  dependencies?: PackagesDependency[];
  vcs?: PackagesVCS;
  directory?: PackagesDirectory;
  archive?: PackagesArchive;
  index?: string;
  sdist?: PackagesSdist;
  wheels?: PackagesWheel[];
  "attestation-identities"?: PackagesAttestationIdentity[];
  tool?: Record<string, unknown>;
}

/**
 * One [[packages.dependencies]] entry.
 * Minimally-identifying subset of a [[packages]] entry.
 */
type PackagesDependency = Partial<PackagesEntry>;

interface PackagesVCS {
  type: string;
  url?: string;
  path?: string;
  "requested-revision"?: string;
  "commit-id": string;
  subdirectory?: string;
}

interface PackagesDirectory {
  path: string;
  editable?: boolean;
  subdirectory?: string;
}

/** Fields shared by archive, sdist and wheels entries. */
interface PackagesFile {
  url?: string;
  path?: string;
  size?: number; // integer per spec
  "upload-time"?: Date;
  hashes: Record<string, string>; // algorithm -> digest, e.g. { sha256: "..." }
}

interface PackagesArchive extends PackagesFile {
  subdirectory?: string;
}

interface PackagesSdist extends PackagesFile {
  name?: string;
}

interface PackagesWheel extends PackagesFile {
  name?: string;
}

interface PackagesAttestationIdentity {
  kind: string;
  [key: string]: unknown;
}

/** Root of a pyproject.toml file. */
interface PyProject {
  project?: {
    name?: string;
    version?: string;
    dynamic?: string[];
    "requires-python"?: string;
    dependencies?: string[];
    "optional-dependencies"?: Record<string, string[]>;
  };
  "dependency-groups"?: Record<string, unknown[]>; // PEP 735: specs or { include-group = "..." } tables
  tool?: {
    hatch?: HatchConfig;
    // ... possibly more tools besides Hatch that generate pylock.toml files
  };
}

/** Hatch configuration: [tool.hatch] in pyproject.toml, or the root of hatch.toml. */
interface HatchConfig {
  envs?: Record<string, HatchEnv>; // [tool.hatch.envs.<name>] or [envs.<name>]
}

/** [tool.hatch.envs.<name>] entry in pyproject.toml, or [envs.<name>] entry in hatch.toml. */
interface HatchEnv {
  template?: string;
  detached?: boolean;
  "skip-install"?: boolean;
  dependencies?: string[];
  "extra-dependencies"?: string[];
  features?: string[];
  locked?: boolean;
  locker?: string;
  installer?: string;
  "lock-filename"?: string;
}

/** Per extraction (using the options object reference as session-unique identifier): marked lockfile -> its accepted siblings. */
const siblingLockfiles = new WeakMap<PythonOptions, Map<string, string[]>>();

export const extractor: Extractor<PythonOptions> = filesExtractor<PythonOptions>({
  name: "pylock",
  version: 1,
  optionsSchema: optionSchema,
  markFiles: async function (codebase: string, options: PythonOptions) {
    // Spec file names: pylock.toml or pylock.<name>.toml
    // Mark one lockfile per directory: extractFile processes all sibling lockfiles at once, to avoid duplicate subprojects
    const found: string[] = []; // all files matching the globs below
    const collector = { ...this, markFile: (file: string) => void found.push(file) };
    await scanAndMarkFiles(collector, codebase, "**/pylock.toml", options.ignore);
    await scanAndMarkFiles(collector, codebase, "**/pylock.*.toml", options.ignore);

    const siblingsByFile = new Map<string, string[]>();
    siblingLockfiles.set(options, siblingsByFile);

    const byDir = new Map<string, string[]>(); // all accepted lockfiles per directory
    for (const file of found.sort()) {
      // The globs are broader than the spec, e.g. they also match pylock.a.b.toml
      if (!PYLOCK_FILE_NAME.test(basename(file))) continue;
      const siblings = byDir.get(dirname(file)) ?? [];
      siblings.push(file);
      byDir.set(dirname(file), siblings);
    }
    for (const [first, ...rest] of byDir.values()) {
      // pylock.toml first, matching the order of the default lockfile before named ones
      const siblings = [first!, ...rest].sort(
        (a, b) => Number(basename(b) === "pylock.toml") - Number(basename(a) === "pylock.toml"),
      );
      // extractFile reuses the accepted siblings, so ignore patterns apply exactly as during discovery
      siblingsByFile.set(first!, siblings);
      this.markFile(first!);
    }
  },
  extractFile: async (file: string, options: PythonOptions): Promise<AnalyzerResult> => {
    const dir = dirname(file);
    const { packageMap, relationshipsMap } = initializeExtractionMaps();
    const subprojects: Subproject[] = [];
    const issues: Issue[] = [];

    // Try to read pyproject.toml to get project info
    const pyprojectPath = join(dir, "pyproject.toml");
    const pyproject = await readTomlFile<PyProject>(pyprojectPath);
    const hatchToml = await readTomlFile<HatchConfig>(join(dir, "hatch.toml"));
    // replace fields in pyproject.toml if present in hatch.toml (taking precedence)
    const hatch: HatchConfig = { ...pyproject?.tool?.hatch, ...hatchToml };

    // Fallback to directory name if no project name found
    const projectName = pyproject?.project?.name || basename(dir) || "unknown";
    const projectVersion = pyproject?.project?.version ?? null;
    // The project itself may appear as a [[packages]] entry, it should be skipped as dependency or relationship evidence
    const selfName = pyproject?.project?.name ? pythonNameKey(pyproject.project.name) : undefined;

    // process all sibling lockfiles accepted by this extraction's discovery (including this lockfile)
    const lockfiles = siblingLockfiles.get(options)?.get(file) ?? [file];

    // Scope name -> purls, merged across all lockfiles
    const scopeMap = new Map<string, Set<string>>();
    const addToScope = (scope: string, purls: string[]): void => {
      if (purls.length === 0) return;
      const existing = scopeMap.get(scope) ?? new Set<string>();
      for (const purl of purls) existing.add(purl);
      scopeMap.set(scope, existing);
    };
    // All purls from all lockfiles, for the fallback scope
    const allPurls = new Set<string>();
    // PEP 735 dependency groups with includes expanded, the same for every lockfile
    const dependencyGroups = expandDependencyGroups(
      pyproject?.["dependency-groups"] ?? {},
      (message) =>
        issues.push({
          code: "pylock.invalid_dependency_group",
          severity: "WARNING",
          message,
          file: pyprojectPath,
        }),
    );

    for (const lockfilePath of lockfiles) {
      let content: string;
      let lockfile: PyLock;
      try {
        content = await readNormalizedTextFile(lockfilePath);
        lockfile = parseToml(content) as unknown as PyLock; // "as unknown" needed for tsc to succeed
      } catch (error) {
        // Keep extracting the remaining lockfiles of this project
        issues.push({
          code: "pylock.parse_failed",
          severity: "ERROR",
          message: `Failed to parse lockfile: ${error instanceof Error ? error.message : String(error)}`,
          file: lockfilePath,
        });
        continue;
      }

      // Spec: unsupported major versions must raise an error, unsupported minor versions should warn; supported: 1.0
      const lockVersion = lockfile["lock-version"];
      const [major, minor] = String(lockVersion ?? "")
        .split(".")
        .map(Number);
      if (major !== 1) {
        issues.push({
          code: "pylock.unsupported_lock_version",
          severity: "ERROR",
          message: `Unsupported lock-version ${JSON.stringify(lockVersion)}, expected 1.x`,
          file: lockfilePath,
        });
        continue;
      }
      if (minor! > 0) {
        issues.push({
          code: "pylock.unsupported_lock_version",
          severity: "WARNING",
          message: `lock-version ${JSON.stringify(lockVersion)} is newer than the supported 1.0, extracting anyway`,
          file: lockfilePath,
        });
      }

      const packages = lockfile.packages ?? [];
      // Validate names and dependency shapes before adding anything, so a malformed lockfile neither aborts its siblings nor leaves partial results
      const isValidEntry = (pkg: PackagesEntry): boolean =>
        typeof pkg?.name === "string" &&
        (pkg.dependencies === undefined ||
          (Array.isArray(pkg.dependencies) && pkg.dependencies.every(isTable)));
      if (!Array.isArray(packages) || !packages.every(isValidEntry)) {
        issues.push({
          code: "pylock.invalid_lockfile",
          severity: "ERROR",
          message:
            "Lockfile has no [[packages]] array, a [[packages]] entry without a name, or a dependencies key that is not an array of tables",
          file: lockfilePath,
        });
        continue;
      }
      const headerLines = findPackageLineNumbers(content.split("\n"));
      // Line scanning can miss exotic header forms; drop evidence rather than misattribute it
      const packageLines = headerLines.length === packages.length ? headerLines : [];

      // Set of all purls given by the packages and their versions
      const purls = packages.map((pkg) => createPypiPurl(pkg.name, pkg.version));
      // Marks the entry of the project itself, which is skipped as package and relationship endpoint.
      // A released distribution of the same name (e.g. pinned in a detached env) is not the project itself.
      const isSelf = packages.map(
        (pkg) => pythonNameKey(pkg.name) === selfName && isLocalEntry(pkg, dirname(lockfilePath)),
      );
      // Map of each normalized name to all of its purls in this lockfile (since a name can appear multiple times)
      const purlsByName = new Map<string, string[]>();

      // Process all packages in the lockfile
      packages.forEach((pkg, index) => {
        if (isSelf[index]) return;
        const purl = purls[index]!;
        ensurePackageExists(packageMap, purl);
        allPurls.add(purl);

        // Build purlsByName map
        const nameKey = pythonNameKey(pkg.name);
        const existing = purlsByName.get(nameKey) ?? [];
        if (!existing.includes(purl)) existing.push(purl);
        purlsByName.set(nameKey, existing);

        const lineNumber = packageLines[index];
        if (lineNumber !== undefined) {
          packageMap.get(purl)!.evidence.add(`${lockfilePath}#${lineNumber}`);
        }
      });

      // Add relationships: each dependency entry identifies exactly one other package entry by key-by-key comparison
      packages.forEach((pkg, index) => {
        if (isSelf[index]) return;
        for (const dependency of pkg.dependencies ?? []) {
          // Set of packages that the dependency relates to
          const matches = packages
            .map((candidate, candidateIndex) => ({ candidate, candidateIndex }))
            .filter(({ candidate }) => matchesDependency(candidate, dependency));

          if (matches.length === 1) {
            // Matching runs against all entries, so a dependency on the project resolves without a warning but adds no edge
            if (!isSelf[matches[0]!.candidateIndex]) {
              addRelationship(relationshipsMap, purls[index]!, purls[matches[0]!.candidateIndex]!);
            }
          } else {
            issues.push({
              code: "pylock.unresolved_dependency",
              severity: "WARNING",
              message: `Dependency ${JSON.stringify(dependency)} of ${pkg.name} matches ${matches.length} package entries`,
              file: lockfilePath,
            });
          }
        }
      });

      // Resolve dependency specs against the packages of this lockfile
      const resolveSpecs = (specs: string[]): string[] => {
        const resolved = new Set<string>();
        for (const spec of specs) {
          const name = parsePythonDependencyName(spec);
          if (!name) continue;
          for (const purl of purlsByName.get(pythonNameKey(name)) ?? []) {
            resolved.add(purl);
          }
        }
        return Array.from(resolved);
      };

      const envName = findHatchEnvName(lockfilePath, hatch.envs ?? {});
      // Effective config including inherited options, as Hatch installs it
      const env = envName ? resolveHatchEnv(hatch.envs ?? {}, envName) : undefined;

      // Project dependencies, unless the env doesn't install the project
      if (!env?.["skip-install"] && pyproject?.project?.dependencies) {
        addToScope("dependencies", resolveSpecs(pyproject.project.dependencies));
      }

      // Optional dependencies (extras), unless the env doesn't install the project; scope names match pyprojecttoml
      if (!env?.["skip-install"]) {
        for (const [extra, specs] of Object.entries(
          pyproject?.project?.["optional-dependencies"] ?? {},
        )) {
          addToScope(`optional.${extra}`, resolveSpecs(specs));
        }
      }

      // PEP 735 dependency groups, independent of the project install; scope names match pyprojecttoml
      for (const [group, specs] of dependencyGroups) {
        addToScope(group === "dev" ? "dev-dependencies" : `group.${group}`, resolveSpecs(specs));
      }

      // Dependencies of the Hatch environment this lockfile belongs to
      if (envName && env) {
        addToScope(
          `env.${envName}`,
          resolveSpecs([...(env.dependencies ?? []), ...(env["extra-dependencies"] ?? [])]),
        );
      }
    }

    // Fallback: if nothing could be resolved, put all packages in one scope
    if (scopeMap.size === 0) {
      addToScope("dependencies", Array.from(allPurls));
    }

    const scopes: DependencyScope[] = Array.from(scopeMap, ([scope, purls]) => ({
      scope,
      packages: Array.from(purls),
    }));

    if (scopes.length > 0) {
      subprojects.push({
        purl: createPypiPurl(projectName, projectVersion),
        // Fall back to the lockfile if pyproject.toml is missing
        definitionFile: pyproject ? pyprojectPath : (lockfiles[0] ?? file),
        scopes,
      });
    }

    return buildResult(packageMap, relationshipsMap, subprojects, issues);
  },
});

/** Parsed TOML file, or null if it doesn't exist or is unreadable. */
async function readTomlFile<T>(path: string): Promise<T | null> {
  try {
    return parseToml(await readTextFile(path)) as T;
  } catch {
    return null;
  }
}

/**
 * Map a lock file to its Hatch environment.
 * Either an explicit `lock-filename` is given in the Hatch config and returned,
 * otherwise filenames pylock.toml return "default" and pylock.<env>.toml return <env>.
 */
function findHatchEnvName(file: string, envs: Record<string, HatchEnv>): string | undefined {
  const fileName = basename(file);

  for (const [name, env] of Object.entries(envs)) {
    if (env["lock-filename"] && basename(env["lock-filename"]) === fileName) {
      return name;
    }
  }

  if (fileName === "pylock.toml") return "default";
  return fileName.match(PYLOCK_FILE_NAME)?.[1]?.slice(0, -1); // strip the trailing dot of "<name>."
}

/**
 * Effective configuration of a Hatch environment.
 * Environments inherit all options from their `template` (default: "default"), recursively; own options replace
 * inherited ones. A template naming the environment itself disables inheritance.
 * https://hatch.pypa.io/latest/config/environment/overview/#inheritance
 */
function resolveHatchEnv(
  envs: Record<string, HatchEnv>,
  name: string,
  seen = new Set<string>(),
): HatchEnv | undefined {
  if (!envs[name]) return undefined;
  const { detached, ...own } = envs[name];
  const env: HatchEnv = detached ? { ...own, template: name, "skip-install": true } : own;
  const template = env.template ?? "default";
  if (template === name || seen.has(name)) return env; // no inheritance, or a template cycle
  seen.add(name);
  return { ...resolveHatchEnv(envs, template, seen), ...env };
}

/**
 * Requirement strings of each PEP 735 dependency group, keyed by its name in pyproject.toml. Every
 * `{ include-group = "..." }` entry is replaced by the contents of the referenced group, recursively.
 * Included group names are looked up normalized. Includes of unknown groups and include cycles are reported and skipped.
 */
function expandDependencyGroups(
  groups: Record<string, unknown>,
  report: (message: string) => void,
): Map<string, string[]> {
  const entriesOf = (entries: unknown): unknown[] => (Array.isArray(entries) ? entries : []);
  // Normalized name -> group, for resolving includes
  const byKey = new Map<string, { name: string; entries: unknown[] }>(
    Object.entries(groups).map(([name, entries]) => [
      pythonNameKey(name),
      { name, entries: entriesOf(entries) },
    ]),
  );
  // Every group reaching an unknown include or a cycle finds it again, report it once
  const reported = new Set<string>();
  const warn = (message: string): void => {
    if (reported.has(message)) return;
    reported.add(message);
    report(message);
  };

  const expanded = new Map<string, string[]>();
  for (const [name, entries] of Object.entries(groups)) {
    const specs: string[] = [];
    // Inserts each group once, e.g. when two included groups include the same group
    const visited = new Set<string>();
    const visit = (groupName: string, groupEntries: unknown[], path: string[]): void => {
      visited.add(path.at(-1)!);
      for (const entry of groupEntries) {
        if (typeof entry === "string") {
          specs.push(entry);
          continue;
        }
        const include = (entry as Record<string, unknown> | null)?.["include-group"];
        if (typeof include !== "string") continue; // neither a requirement nor an include
        const includeKey = pythonNameKey(include);
        const included = byKey.get(includeKey);
        if (!included) {
          warn(`Dependency group "${groupName}" includes unknown group "${include}"`);
        } else if (path.includes(includeKey)) {
          // Start the cycle at its smallest group, so it reads the same from every group that reaches it
          const cycle = path.slice(path.indexOf(includeKey));
          const start = cycle.indexOf(cycle.reduce((min, key) => (key < min ? key : min)));
          const names = [...cycle.slice(start), ...cycle.slice(0, start)].map(
            (key) => byKey.get(key)!.name,
          );
          warn(`Dependency group includes form a cycle: ${[...names, names[0]!].join(" -> ")}`);
        } else if (!visited.has(includeKey)) {
          visit(included.name, included.entries, [...path, includeKey]);
        }
      }
    };
    visit(name, entriesOf(entries), [pythonNameKey(name)]);
    expanded.set(name, specs);
  }
  return expanded;
}

/**
 * Whether a [[packages]] entry can be the local project: it has no released distribution (sdist, wheels, archive)
 * and no VCS source. Covers generators writing the project without any source (e.g. pipenv), and `directory` entries
 * whose relative path resolves to the project root; absolute paths can't be checked against the scanned tree.
 */
function isLocalEntry(pkg: PackagesEntry, lockfileDir: string): boolean {
  if (pkg.sdist || pkg.wheels || pkg.archive || pkg.vcs) return false;
  const path = pkg.directory?.path;
  if (typeof path !== "string" || path.startsWith("/") || /^[A-Za-z]:[\\/]/.test(path)) return true;
  // Spec: relative paths are relative to the lockfile and use POSIX separators
  const subdirectory = pkg.directory?.subdirectory;
  return (
    join(lockfileDir, path, typeof subdirectory === "string" ? subdirectory : "") ===
    join(lockfileDir)
  );
}

/** A TOML table: an object that is not an array or a date. */
function isTable(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" && value !== null && !Array.isArray(value) && !(value instanceof Date)
  );
}

/** A [[packages]] header (bare, "basic" or 'literal' key), allowing whitespace inside the brackets and a trailing comment. */
const PACKAGES_HEADER = /^\[\[\s*(?:packages|"packages"|'packages')\s*\]\]\s*(#.*)?$/;

/**
 * Line number of each [[packages]] entry's `name` key, by package index.
 * Skips `name` keys of sub-tables like [[packages.dependencies]].
 * Avoids using the first `name = "package-name"` match, since this pattern can occur several times for the same name
 * in different tables.
 */
function findPackageLineNumbers(lines: string[]): (number | undefined)[] {
  const result: (number | undefined)[] = [];
  let inPackageTable = false;

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i]!.trim();

    if (trimmed.startsWith("[")) {
      inPackageTable = PACKAGES_HEADER.test(trimmed);
      if (inPackageTable) result.push(undefined);
      continue;
    }

    if (inPackageTable && result[result.length - 1] === undefined && /^name\s*=/.test(trimmed)) {
      result[result.length - 1] = i + 1;
    }
  }

  return result;
}

/**
 * Checks whether a dependency can be mapped to exactly one candidate (package entry).
 * True if every key set in `dependency` equals the same key in `candidate`.
 */
function matchesDependency(candidate: PackagesEntry, dependency: PackagesDependency): boolean {
  return Object.entries(dependency).every(([key, value]) => {
    const candidateValue = candidate[key as keyof PackagesEntry];
    if (key === "name" && typeof value === "string" && typeof candidateValue === "string") {
      return pythonNameKey(value) === pythonNameKey(candidateValue);
    }
    return isSubset(value, candidateValue);
  });
}

/** Deep comparison where `expected` may set fewer object keys than `actual`. */
function isSubset(expected: unknown, actual: unknown): boolean {
  if (expected instanceof Date && actual instanceof Date) {
    return expected.getTime() === actual.getTime();
  }
  if (Array.isArray(expected)) {
    return (
      Array.isArray(actual) &&
      expected.length === actual.length &&
      expected.every((item, i) => isSubset(item, actual[i]))
    );
  }
  if (typeof expected === "object" && expected !== null) {
    if (typeof actual !== "object" || actual === null) return false;
    return Object.entries(expected).every(([key, value]) =>
      isSubset(value, (actual as Record<string, unknown>)[key]),
    );
  }
  return expected === actual;
}
