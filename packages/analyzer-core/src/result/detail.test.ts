import { expect, test } from "vite-plus/test";
import {
  createEmptyResult,
  deserializeResult,
  parseResult,
  projectResult,
  queryDependencies,
  serializeResult,
  type AnalyzerResult,
  type DetailLevel,
} from "./index.ts";

const app = { purl: "pkg:npm/app@1.0.0", definitionFile: "package.json" };
const artifact = {
  location: "https://registry.example/widget-1.0.0.tgz",
  evidence: ["yarn.lock"],
  attributes: { "npm:integrity": "sha512-abc" },
};

function sample(): AnalyzerResult {
  return parseResult({
    ...createEmptyResult("example:detail"),
    packages: [
      {
        purl: "pkg:npm/widget@1.0.0",
        evidence: ["yarn.lock"],
        artifacts: [artifact],
        identityObservations: [
          { source: { extractor: "yarnberry", files: ["yarn.lock"] }, synthesizedPurl: false },
        ],
        attributes: { "vendor:note": "catalog" },
      },
    ],
    subprojects: [{ ...app, evidence: ["package.json"] }],
    graphs: [
      {
        id: "yarnberry:a",
        source: { extractor: "yarnberry", files: ["yarn.lock"] },
        interpretation: "locked",
        rootCompleteness: "complete",
        context: { "yarn:version": "4" },
        attributes: { "yarn:peerBindings": "not-recorded-in-lockfile" },
        roots: [{ id: "root", node: "root", project: app, scope: "dependencies" }],
        nodes: [
          { id: "root", purl: app.purl, project: app, dependencyCompleteness: "complete" },
          {
            id: "widget",
            purl: "pkg:npm/widget@1.0.0",
            locator: "widget@npm:1.0.0",
            dependencyCompleteness: "partial",
            evidence: ["yarn.lock"],
            artifacts: [artifact],
            attributes: { "yarn:record": { version: "1.0.0" }, "vendor:promoted": true },
            "vendor:additive": 1,
          },
        ],
        edges: [
          {
            from: "root",
            to: "widget",
            status: "resolved",
            relation: "depends-on",
            selection: "conditional",
            condition: { language: "npm:platform/v1", expression: { os: ["linux"] } },
            kind: "dependencies",
            optional: true,
            evidence: ["yarn.lock"],
            requested: { name: "widget", specifier: "^1" },
            attributes: { "yarn:descriptor": "widget@^1", "yarn:bindingUncertainty": "patch" },
          },
          {
            from: "widget",
            status: "declared",
            relation: "depends-on",
            selection: "unknown",
            kind: "peerDependencies",
            requested: { name: "react", specifier: "*", attributes: { "vendor:raw": "react@*" } },
          },
          {
            from: "widget",
            status: "unresolved",
            relation: "depends-on",
            selection: "selected",
            requested: { attributes: { "vendor:reference": "opaque" } },
          },
        ],
      },
    ],
  });
}

const tiers = { "yarn:descriptor": "redundant", "vendor:promoted": "standard" } as const;
const project = (level: DetailLevel) => projectResult(sample(), { level, attributeTiers: tiers });
const graph = (result: AnalyzerResult) => result.graphs[0]!;

test("full detail returns the result unchanged", () => {
  expect(project("full")).toEqual(sample());
});

test("essential detail keeps identities, topology, selection and unresolved requests only", () => {
  const result = project("essential");
  expect(result).toMatchObject({ detail: "essential" });
  expect(result.packages).toEqual([{ purl: "pkg:npm/widget@1.0.0", evidence: ["yarn.lock"] }]);
  expect(result.subprojects).toEqual([app]);
  expect(graph(result).nodes[1]).toEqual({
    id: "widget",
    purl: "pkg:npm/widget@1.0.0",
    dependencyCompleteness: "partial",
  });
  expect(graph(result).edges[0]).toEqual({
    from: "root",
    to: "widget",
    status: "resolved",
    relation: "depends-on",
    selection: "conditional",
    condition: { language: "npm:platform/v1", expression: { os: ["linux"] } },
    kind: "dependencies",
  });
  // A declaration without a target is only known by its request.
  expect(graph(result).edges[1]!.requested).toEqual({ name: "react", specifier: "*" });
  // A request identified solely by native attributes keeps them at every level.
  expect(graph(result).edges[2]!.requested).toEqual({
    attributes: { "vendor:reference": "opaque" },
  });
  expect(graph(result)).not.toHaveProperty("attributes");
  expect(graph(result)).not.toHaveProperty("context");
});

test("standard detail adds requests, artifacts, evidence and graph-level attributes", () => {
  const result = project("standard");
  expect(result.packages[0]).toEqual({
    purl: "pkg:npm/widget@1.0.0",
    evidence: ["yarn.lock"],
    artifacts: [artifact],
  });
  expect(graph(result).attributes).toEqual({ "yarn:peerBindings": "not-recorded-in-lockfile" });
  expect(graph(result).context).toEqual({ "yarn:version": "4" });
  expect(graph(result).nodes[1]).toEqual({
    id: "widget",
    purl: "pkg:npm/widget@1.0.0",
    dependencyCompleteness: "partial",
    evidence: ["yarn.lock"],
    artifacts: [artifact],
    // Declared standard by its extractor; undeclared view attributes are extended.
    attributes: { "vendor:promoted": true },
  });
  const edge = graph(result).edges[0]!;
  expect(edge).toMatchObject({ optional: true, requested: { name: "widget", specifier: "^1" } });
  expect(edge).not.toHaveProperty("attributes");
});

test("extended detail drops only what its extractor declared redundant", () => {
  const result = project("extended");
  const expected = sample();
  delete (expected.graphs[0]!.edges[0]!.attributes as Record<string, unknown>)["yarn:descriptor"];
  expect(result).toEqual({ ...expected, detail: "extended" });
});

test.each(["essential", "standard", "extended"] as const)(
  "%s detail answers reachability exactly like the full result",
  (level) => {
    const query = (result: AnalyzerResult) => {
      const { definite, conditional, completeness, declarations } = queryDependencies(result, {
        graph: "yarnberry:a",
        root: "root",
      });
      return { definite, conditional, completeness, declarations: declarations.length };
    };
    expect(query(project(level))).toEqual(query(sample()));
    expect(graph(project(level)).id).toBe(graph(sample()).id);
  },
);

test("levels nest and a reduced result is never widened again", () => {
  const standard = project("standard");
  expect(projectResult(project("extended"), { level: "standard", attributeTiers: tiers })).toEqual(
    standard,
  );
  expect(projectResult(standard, { level: "full" })).toEqual(standard);
  expect(projectResult(standard, { level: "essential" })).toEqual(project("essential"));
});

test("a reduced result survives the compact encoding", () => {
  const result = project("standard");
  expect(deserializeResult(serializeResult(result))).toEqual(result);
});

test("projection does not modify its input", () => {
  const input = sample();
  projectResult(input, { level: "essential" });
  expect(input).toEqual(sample());
});
