import { expect, test } from "vite-plus/test";
import {
  createEmptyResult,
  listScopePackages,
  parseResult,
  queryDependencies,
  type AnalyzerResult,
  type DependencyEdge,
} from "./index.ts";

const app = { purl: "pkg:npm/app@1.0.0", definitionFile: "package.json" };
const lib = { purl: "pkg:npm/lib@1.0.0", definitionFile: "lib/package.json" };

const edge = (from: string, to: string, extra: Partial<DependencyEdge> = {}): DependencyEdge =>
  ({
    from,
    to,
    status: "resolved",
    relation: "depends-on",
    selection: "selected",
    ...extra,
  }) as DependencyEdge;

/** Two scopes use the same widget package in different peer contexts. */
function sample(): AnalyzerResult {
  const view = (id: string, purl: string) => ({
    id,
    purl,
    dependencyCompleteness: "complete" as const,
  });
  const scope = (id: string) => ({
    id,
    purl: app.purl,
    project: app,
    dependencyCompleteness: "complete" as const,
  });
  return parseResult({
    ...createEmptyResult("example:scopes"),
    packages: ["widget@1.0.0", "react@18.0.0", "react@19.0.0", "fsevents@2.0.0", "left@1.0.0"].map(
      (name) => ({ purl: `pkg:npm/${name}`, evidence: ["lock"] }),
    ),
    subprojects: [app, lib],
    graphs: [
      {
        id: "locked",
        source: { extractor: "pnpmlock", files: ["lock"] },
        interpretation: "locked",
        rootCompleteness: "complete",
        roots: [
          { id: "prod", node: "prod", project: app, scope: "dependencies" },
          { id: "dev", node: "dev", project: app, scope: "devDependencies" },
        ],
        nodes: [
          scope("prod"),
          scope("dev"),
          view("widget(react18)", "pkg:npm/widget@1.0.0"),
          view("widget(react19)", "pkg:npm/widget@1.0.0"),
          view("react18", "pkg:npm/react@18.0.0"),
          view("react19", "pkg:npm/react@19.0.0"),
          view("fsevents", "pkg:npm/fsevents@2.0.0"),
          view("left", "pkg:npm/left@1.0.0"),
          { id: "lib", purl: lib.purl, project: lib, dependencyCompleteness: "complete" },
        ],
        edges: [
          edge("prod", "widget(react18)"),
          edge("widget(react18)", "react18"),
          edge("prod", "lib"),
          edge("lib", "prod"),
          edge("prod", "fsevents", {
            selection: "conditional",
            condition: { language: "npm:platform/v1", expression: { os: ["darwin"] } },
          }),
          edge("prod", "left", { selection: "excluded" }),
          edge("dev", "widget(react19)"),
          edge("widget(react19)", "react19"),
          // The same package is also reachable on an unproven path.
          edge("dev", "react19", { selection: "unknown" }),
          {
            from: "dev",
            status: "declared",
            relation: "depends-on",
            selection: "unknown",
            requested: { name: "missing", specifier: "^2" },
          },
        ],
      },
      {
        id: "declared",
        source: { extractor: "packagejson", files: ["package.json"] },
        interpretation: "declared",
        rootCompleteness: "complete",
        roots: [{ id: "prod", node: "prod", project: app, scope: "dependencies" }],
        nodes: [scope("prod")],
        edges: [
          {
            from: "prod",
            status: "declared",
            relation: "depends-on",
            selection: "selected",
            requested: { name: "widget", specifier: "^1" },
          },
        ],
      },
    ],
  });
}

const find = (result: AnalyzerResult, graph: string, root: string) =>
  listScopePackages(result).find((item) => item.graph === graph && item.root === root)!;

test("each scope lists only the packages of its own dependency context", () => {
  const result = sample();
  expect(find(result, "locked", "prod")).toEqual({
    graph: "locked",
    root: "prod",
    project: app,
    scope: "dependencies",
    extractor: "pnpmlock",
    interpretation: "locked",
    completeness: "partial",
    // A consumed workspace project is a dependency; the project itself and excluded edges are not.
    packages: ["pkg:npm/lib@1.0.0", "pkg:npm/react@18.0.0", "pkg:npm/widget@1.0.0"],
    conditionalPackages: ["pkg:npm/fsevents@2.0.0"],
    direct: ["pkg:npm/fsevents@2.0.0", "pkg:npm/lib@1.0.0", "pkg:npm/widget@1.0.0"],
    unresolved: [],
  });
  const dev = find(result, "locked", "dev");
  // Both scopes contain widget, but react 18 is never reachable from devDependencies.
  expect(dev.packages).toEqual(["pkg:npm/react@19.0.0", "pkg:npm/widget@1.0.0"]);
  expect(dev.conditionalPackages).toEqual([]);
  expect(dev.direct).toEqual(["pkg:npm/react@19.0.0", "pkg:npm/widget@1.0.0"]);
  expect(dev.unresolved).toEqual([{ name: "missing", specifier: "^2" }]);
  expect(dev.completeness).toBe("unknown");
});

test("observations of the same scope stay separate entries", () => {
  const scopes = listScopePackages(sample());
  expect(scopes.map((item) => [item.graph, item.root, item.interpretation])).toEqual([
    ["locked", "prod", "locked"],
    ["locked", "dev", "locked"],
    ["declared", "prod", "declared"],
  ]);
  expect(find(sample(), "declared", "prod")).toMatchObject({
    packages: [],
    unresolved: [{ name: "widget", specifier: "^1" }],
    completeness: "unknown",
  });
  expect(listScopePackages(sample(), { graphs: ["declared"] })).toHaveLength(1);
  expect(() => listScopePackages(sample(), { graphs: ["absent"] })).toThrow(/Unknown/);
});

test("every entry agrees with the view-level query for its root", () => {
  const result = sample();
  for (const item of listScopePackages(result)) {
    const closure = queryDependencies(result, { graph: item.graph, root: item.root });
    expect(item.completeness).toBe(closure.completeness);
    expect(item.unresolved).toHaveLength(closure.declarations.length);
  }
});

test("a condition evaluator decides conditional packages for one environment", () => {
  const on = (os: string) =>
    listScopePackages(sample(), {
      graphs: ["locked"],
      context: { os },
      evaluateCondition: ({ conditions, context }) =>
        conditions.every(({ condition }) =>
          (condition.expression as { os: string[] }).os.includes(context.os as string),
        )
          ? "true"
          : "false",
    })[0]!;
  expect(on("darwin").packages).toContain("pkg:npm/fsevents@2.0.0");
  expect(on("darwin").completeness).toBe("complete");
  expect(on("linux").packages).not.toContain("pkg:npm/fsevents@2.0.0");
  expect(on("linux").conditionalPackages).toEqual([]);
  expect(on("linux").direct).not.toContain("pkg:npm/fsevents@2.0.0");
});

test("the state budget applies to every root and never truncates silently", () => {
  expect(() => listScopePackages(sample(), { maxStates: 2 })).toThrow(/maxStates/);
  expect(() => listScopePackages(sample(), { maxStates: 0 })).toThrow(/positive safe integer/);
});
