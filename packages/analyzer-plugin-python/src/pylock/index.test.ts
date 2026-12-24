import { readdir } from "node:fs/promises";
import { join } from "node:path/posix";
import { expect, test } from "vite-plus/test";
import {
  listScopePackages,
  validateResult,
  type AnalyzerResult,
  type DependencyGraph,
} from "@scatool/analyzer-core";
import { pylockResult } from "../extraction.ts";
import { extractor } from "./index.ts";

// Forward slashes, so result paths are made relative to the codebase on Windows too
const fixturesDir = join(import.meta.dirname, "__fixtures__").replaceAll("\\", "/");
const context = {
  codebaseId: "example:pylock",
  codebasePath: "/example",
  relativeFile: "pylock.toml",
};
const pypi = (...items: string[]) => items.map((item) => `pkg:pypi/${item}`);
const purls = (result: AnalyzerResult) => result.packages.map((pkg) => pkg.purl);
const graphOf = (result: AnalyzerResult, file: string) =>
  result.graphs.find((graph) => graph.source.files.includes(file))!;
const views = (graph: DependencyGraph) => graph.nodes.filter((node) => !node.project);
const dependencies = (graph: DependencyGraph, purl: string) => {
  const from = graph.nodes.find((node) => node.purl === purl)!.id;
  return graph.edges
    .filter((edge) => edge.from === from)
    .map((edge) => graph.nodes.find((node) => node.id === edge.to)?.purl);
};

test("every fixture is a valid locked observation of each lock file", async () => {
  for (const fixture of await readdir(fixturesDir)) {
    const result = await extractor.extract(join(fixturesDir, fixture));
    validateResult(result);
    expect(result.issues, fixture).toEqual([]);
    expect(result.graphs.length, fixture).toBeGreaterThan(0);
    for (const graph of result.graphs) {
      expect(graph.source.extractor).toBe("pylock");
      expect(graph.interpretation).toBe("locked");
      expect(graph.roots.map((root) => root.scope)).toEqual(["locked-packages"]);
      // The lock does not say which entries a declaration selects: all hang off the root.
      const root = graph.roots[0]!.node;
      expect(graph.edges.filter((edge) => edge.from === root).map((edge) => edge.to)).toEqual(
        expect.arrayContaining(views(graph).map((node) => node.id)),
      );
    }
  }
});

test("lock entries keep their versions, records and unknown adjacency", async () => {
  const result = await extractor.extract(join(fixturesDir, "basic"));
  expect(purls(result)).toEqual(pypi("numpy@2.5.4", "python-dateutil@2.9.0.post0", "six@1.17.0"));
  const graph = result.graphs[0]!;
  expect(views(graph).every((node) => node.attributes?.["python:lockRecord"])).toBe(true);
  // uv writes no dependencies: their absence is not evidence that there are none.
  expect(views(graph).every((node) => node.dependencyCompleteness === "unknown")).toBe(true);
  expect(graph.attributes?.["python:lockMetadata"]).toMatchObject({ "lock-version": "1.0" });
});

test("recorded dependencies bind to the one entry they identify", async () => {
  // The example of the specification, which has no pyproject.toml.
  const result = await extractor.extract(join(fixturesDir, "pylock-only-with-dependencies"));
  expect(purls(result)).toEqual(pypi("attrs@25.1.0", "cattrs@24.1.2", "numpy@2.2.3"));
  expect(result.subprojects).toHaveLength(1);
  const graph = result.graphs[0]!;
  expect(dependencies(graph, "pkg:pypi/cattrs@24.1.2")).toEqual(["pkg:pypi/attrs@25.1.0"]);
  expect(dependencies(graph, "pkg:pypi/attrs@25.1.0")).toEqual([]);
  const cattrs = graph.nodes.find((node) => node.purl === "pkg:pypi/cattrs@24.1.2")!;
  expect(cattrs.dependencyCompleteness).toBe("complete");
  // The target is only installed where its requires-python holds.
  expect(graph.edges.find((edge) => edge.from === cattrs.id)).toMatchObject({
    status: "resolved",
    selection: "conditional",
    requested: { name: "attrs" },
    condition: {
      language: "pylock:binding",
      expression: { target: { "requires-python": ">= 3.8" } },
    },
  });
  const [scope] = listScopePackages(result);
  expect(scope!.conditionalPackages).toEqual(purls(result));
});

test("dependency names are compared normalized, and ambiguous ones stay unresolved", () => {
  const result = pylockResult(
    [
      'lock-version = "1.1"',
      'created-by = "test"',
      '[[packages]]\nname = "app-lib"\nversion = "1"',
      'dependencies = [{ name = "Zope.Interface" }, { name = "six" }, { name = "absent" }]',
      '[[packages]]\nname = "zope-interface"\nversion = "8.7"',
      '[[packages]]\nname = "six"\nversion = "1.16.0"',
      '[[packages]]\nname = "six"\nversion = "1.17.0"\nmarker = "python_version >= \'3.12\'"',
    ].join("\n"),
    context,
  );
  validateResult(result);
  const graph = result.graphs[0]!;
  // Normalized results sort edges, so compare by request rather than by position.
  const bindings = Object.fromEntries(
    graph.edges
      .filter((edge) => edge.requested)
      .map((edge) => [
        edge.requested!.name,
        edge.to ?? [edge.status, edge.attributes?.["python:candidateViews"]],
      ]),
  );
  expect(bindings).toEqual({
    "Zope.Interface": "package:1",
    six: ["unresolved", ["package:2", "package:3"]],
    absent: ["unresolved", []],
  });
  expect(result.issues.map((issue) => `${issue.severity} ${issue.code}`).sort()).toEqual([
    "WARNING pylock.unresolved_dependency",
    "WARNING pylock.unresolved_dependency",
    "WARNING pylock.unsupported_lock_version",
  ]);
  // A marker makes membership of the lock conditional.
  const six = graph.nodes.find((node) => node.purl === "pkg:pypi/six@1.17.0")!;
  expect(graph.edges.find((edge) => edge.to === six.id)).toMatchObject({
    selection: "conditional",
    condition: { language: "pylock:package" },
  });
});

test("the entry of the project itself is the subject, not one of its packages", async () => {
  // pyproject.toml names "My_Project", the lock lists it as the local "my-project".
  const result = await extractor.extract(join(fixturesDir, "self-entry"));
  expect(purls(result)).toEqual(
    pypi(
      "certifi@2026.11.20",
      "charset-normalizer@3.5.3",
      "idna@3.20",
      "requests@2.34.2",
      "urllib3@2.8.0",
    ),
  );
  expect(views(result.graphs[0]!)).toHaveLength(5);
});

test("a released distribution named like the project is one of its packages", async () => {
  const result = await extractor.extract(join(fixturesDir, "self-name-released"));
  expect(purls(result)).toEqual(pypi("six@1.17.0"));
});

test("a dependency on the project resolves without an edge or a warning", () => {
  const result = pylockResult(
    'lock-version = "1.0"\ncreated-by = "test"\n[[packages]]\nname = "app"\n[packages.directory]\npath = "."\n[[packages]]\nname = "plugin"\nversion = "2"\ndependencies = [{ name = "app" }]\n',
    context,
    '[project]\nname = "App"\n',
  );
  validateResult(result);
  expect(purls(result)).toEqual(pypi("plugin@2"));
  expect(result.graphs[0]!.edges).toHaveLength(1);
  expect(result.issues).toEqual([]);
});

test("every lock file of a directory is its own observation", async () => {
  const result = await extractor.extract(join(fixturesDir, "multiple-envs"));
  expect(result.graphs.map((graph) => graph.source.files)).toEqual(
    expect.arrayContaining([["pylock.toml"], ["pylock.dev.toml"]]),
  );
  expect(views(graphOf(result, "pylock.toml"))).toHaveLength(3);
  expect(views(graphOf(result, "pylock.dev.toml"))).toHaveLength(13);
  // Each lock is an exact subject of its own; the manifest has its own extractor.
  expect(result.subprojects.map((subproject) => subproject.definitionFile).sort()).toEqual([
    "pylock.dev.toml",
    "pylock.toml",
  ]);
});

test.each([
  ["runtime", "multiple-envs", undefined, { ignore: ["**/pylock.dev.toml"] }, ""],
  [
    "codebase-relative",
    "",
    { ignore: ["multiple-envs/pylock.dev.toml"] },
    undefined,
    "multiple-envs/",
  ],
] as const)(
  "lock files excluded by %s ignore patterns are not read",
  async (_kind, codebase, options, runtimeOptions, prefix) => {
    const result = await extractor.extract(
      join(fixturesDir, codebase),
      options && { ignore: [...options.ignore] },
      runtimeOptions && { ignore: [...runtimeOptions.ignore] },
    );
    const files = result.graphs.flatMap((graph) => graph.source.files);
    expect(files).toContain(`${prefix}pylock.toml`);
    expect(files).not.toContain(`${prefix}pylock.dev.toml`);
  },
);

test("file names outside the specification are not lock files", async () => {
  expect("pylock.a.b.toml").not.toMatch(/^pylock\.([^.]+\.)?toml$/);
  const result = await extractor.extract(join(fixturesDir, "hatch-inheritance"));
  expect(result.graphs.map((graph) => graph.source.files[0]).sort()).toEqual([
    "pylock.dev.toml",
    "pylock.docs.toml",
    "pylock.docsext.toml",
    "pylock.toml",
  ]);
});

test("unsupported or malformed locks are errors rather than empty successes", () => {
  expect(() => pylockResult('lock-version = "2.0"\npackages = []\n', context)).toThrow(
    "Unsupported pylock lock-version",
  );
  expect(() => pylockResult('lock-version = "1.0"\n', context)).toThrow("[[packages]]");
  expect(() =>
    pylockResult('lock-version = "1.0"\n[[packages]]\nversion = "1"\n', context),
  ).toThrow("requires a name");
  expect(() =>
    pylockResult('lock-version = "1.0"\n[[packages]]\nname = "a"\ndependencies = ["b"]\n', context),
  ).toThrow("metadata table");
});
