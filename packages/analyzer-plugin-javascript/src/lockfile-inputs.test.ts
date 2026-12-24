import { join } from "node:path/posix";
import { expect, test } from "vite-plus/test";
import { listScopePackages, validateResult, type AnalyzerResult } from "@scatool/analyzer-core";
import { extractor as pnpmLockExtractor } from "./pnpmlock/index.ts";
import { extractor as yarnBerryExtractor } from "./yarnberry/index.ts";

const fixture = (kind: string, name: string) =>
  join(import.meta.dirname.replaceAll("\\", "/"), kind, "__fixtures__", name);
const npm = (...items: string[]) => items.map((item) => `pkg:npm/${item}`);
const purls = (result: AnalyzerResult) => result.packages.map((pkg) => pkg.purl);
const locked = (result: AnalyzerResult, scope: string) =>
  listScopePackages(result).find(
    (item) => item.interpretation === "locked" && item.scope === scope,
  )!;

test("pnpm's env document locks the package manager, not project dependencies", async () => {
  // The file starts with a document for pnpm itself, followed by the lockfile of the project.
  const both = await pnpmLockExtractor.extract(fixture("pnpmlock", "multi-document"));
  validateResult(both);
  expect(both.issues).toEqual([]);
  expect(purls(both)).toEqual(npm("js-tokens@4.0.0", "loose-envify@1.4.0", "typescript@5.9.3"));
  expect(locked(both, "dependencies").packages).toEqual(
    npm("js-tokens@4.0.0", "loose-envify@1.4.0"),
  );
  expect(locked(both, "devDependencies").packages).toEqual(npm("typescript@5.9.3"));

  // Only the package manager is locked: the project exists and has no dependencies.
  const environment = await pnpmLockExtractor.extract(fixture("pnpmlock", "env-only"));
  validateResult(environment);
  expect(environment.issues).toEqual([]);
  expect(environment.packages).toEqual([]);
  expect(environment.subprojects.map((item) => item.purl)).toEqual(npm("env-only@1.0.0"));
});

test("pnpm lockfile v6 identifies a local directory by its recorded name", async () => {
  const result = await pnpmLockExtractor.extract(fixture("pnpmlock", "lockfile-v6-file-deps"));
  validateResult(result);
  expect(result.issues).toEqual([]);
  const graph = result.graphs.find((item) => item.source.extractor === "pnpmlock")!;
  // The key is the bare reference `file:local`; only the entry names the package.
  expect(graph.nodes.find((node) => node.locator === "file:local")?.purl).toBe("pkg:npm/local-dep");
  expect(locked(result, "dependencies").packages).toEqual(
    npm("js-tokens@4.0.0", "local-dep", "loose-envify@1.4.0", "ms@2.1.3"),
  );
});

test("pnpm importers outside the scanned codebase are not read", async () => {
  // One importer is `../file-deps/packages/inj`, whose manifest names "@x/inj".
  const result = await pnpmLockExtractor.extract(fixture("pnpmlock", "outside-paths"));
  validateResult(result);
  expect(result.issues.map((issue) => issue.code)).toEqual(["npm.manifest_outside_codebase"]);
  expect(JSON.stringify(result)).not.toContain("@x/inj");
  expect(result.subprojects.map((item) => item.definitionFile).sort()).toEqual([
    "package.json",
    "pnpm-lock.yaml#importers/..%2Ffile-deps%2Fpackages%2Finj",
  ]);
});

test("Yarn lockfile metadata version 10 is read like version 8", async () => {
  const result = await yarnBerryExtractor.extract(fixture("yarnberry", "workspace-name-collision"));
  validateResult(result);
  expect(result.issues.filter((issue) => issue.severity !== "HINT")).toEqual([]);
  // A workspace named "ms" does not capture the registry package of the same name.
  expect(purls(result)).toEqual(npm("ms@2.1.2", "ms@2.1.3"));
  expect(
    listScopePackages(result)
      .filter((item) => item.scope === "dependencies" && item.interpretation !== "declared")
      .map((item) => [item.project.definitionFile, item.packages]),
  ).toEqual([
    ["package.json", []],
    ["packages/a/package.json", npm("ms@2.1.3")],
    ["packages/c/package.json", npm("ms@2.1.2")],
    ["packages/ms/package.json", []],
  ]);
});
