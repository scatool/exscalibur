import { parseResult } from "./validate.ts";
import type { AnalyzerResult, JsonObject, JsonValue } from "./types.ts";

/**
 * How much a recorded fact is worth storing. See README.md, "Detail tiers".
 * - essential: without it a consumer gets a wrong or missing dependency answer.
 * - standard: most consumers use it and it cannot be derived from the rest.
 * - extended: needed for audit, debugging or one ecosystem's special cases.
 * - redundant: derivable from other recorded fields.
 */
export type DetailTier = "essential" | "standard" | "extended" | "redundant";

/** A level keeps its own tier and every more valuable one; `full` keeps everything. */
export type DetailLevel = "essential" | "standard" | "extended" | "full";

export type AttributeTiers = Readonly<Record<string, DetailTier>>;

type Tiers = Readonly<Record<string, DetailTier>>;

/**
 * Tier of every model field. A field that is not listed, including additive fields of newer
 * producers, is `extended`. `attributes` are classified per key, see `projectResult`.
 */
export const FIELD_TIERS = {
  result: {
    formatVersion: "essential",
    codebase: "essential",
    packages: "essential",
    subprojects: "essential",
    graphs: "essential",
    issues: "essential",
    detail: "essential",
  },
  package: {
    purl: "essential",
    // Required by the format; it also tells which input introduced the identity.
    evidence: "essential",
    artifacts: "standard",
    externalReferences: "standard",
    identityObservations: "extended",
  },
  subproject: {
    purl: "essential",
    definitionFile: "essential",
    evidence: "standard",
    identityObservations: "extended",
  },
  graph: {
    id: "essential",
    source: "essential",
    interpretation: "essential",
    rootCompleteness: "essential",
    roots: "essential",
    nodes: "essential",
    edges: "essential",
    context: "standard",
  },
  root: {
    id: "essential",
    project: "essential",
    scope: "essential",
    node: "essential",
    context: "standard",
    evidence: "standard",
  },
  view: {
    id: "essential",
    purl: "essential",
    project: "essential",
    dependencyCompleteness: "essential",
    variant: "essential",
    artifacts: "standard",
    evidence: "standard",
    locator: "extended",
  },
  edge: {
    from: "essential",
    to: "essential",
    status: "essential",
    relation: "essential",
    selection: "essential",
    condition: "essential",
    kind: "essential",
    optional: "standard",
    // Essential on a declaration without a target: the request is then all that is known.
    requested: "standard",
    evidence: "standard",
  },
  // An artifact is kept or dropped as a whole with the `artifacts` field that lists it.
  artifact: {
    purl: "essential",
    location: "essential",
    hashes: "essential",
    evidence: "essential",
  },
  // A request is kept or dropped as a whole with the dependency's `requested` field.
  request: {
    id: "essential",
    name: "essential",
    specifier: "essential",
    purl: "essential",
    features: "essential",
    condition: "essential",
  },
} as const satisfies Record<string, Tiers>;

/** Attributes describe their record, so a key without a declared tier follows this default. */
const ATTRIBUTE_DEFAULTS = {
  graph: "standard",
  artifact: "standard",
  package: "extended",
  subproject: "extended",
  view: "extended",
  edge: "extended",
  request: "extended",
} as const satisfies Record<string, DetailTier>;

const TIER_RANK: Record<DetailTier, number> = {
  essential: 0,
  standard: 1,
  extended: 2,
  redundant: 3,
};
const LEVEL_RANK: Record<DetailLevel, number> = { essential: 0, standard: 1, extended: 2, full: 3 };
const LEVELS = Object.keys(LEVEL_RANK) as DetailLevel[];

function isObject(value: unknown): value is JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Reduce a result to one detail level. Dependency views, edges, roots, selection and conditions
 * are essential and never removed, so reachability queries answer the same at every level. The
 * reduction is lossy below `full`: graph IDs keep identifying the full observation, and the
 * result records its level in `detail` so absent fields are not mistaken for unobserved ones.
 */
export function projectResult(
  input: AnalyzerResult,
  options: { level: DetailLevel; attributeTiers?: AttributeTiers },
): AnalyzerResult {
  const result = parseResult(input) as unknown as JsonObject;
  const previous = LEVELS.find((level) => level === result.detail) ?? "full";
  // A result already reduced to this level or below cannot be widened; leave it as it is.
  if (LEVEL_RANK[options.level] >= LEVEL_RANK[previous]) return result as unknown as AnalyzerResult;
  const level = options.level;

  const declared = options.attributeTiers ?? {};
  const kept = (tier: DetailTier): boolean => TIER_RANK[tier] <= LEVEL_RANK[level];

  const reduceAttributes = (
    attributes: JsonValue | undefined,
    kind: keyof typeof ATTRIBUTE_DEFAULTS,
  ): JsonObject | undefined => {
    if (!isObject(attributes)) return undefined;
    const entries = Object.entries(attributes);
    const remaining = entries.filter(([key]) =>
      kept(Object.hasOwn(declared, key) ? declared[key]! : ATTRIBUTE_DEFAULTS[kind]),
    );
    // An object emptied by the reduction would read as an explicit claim of no attributes.
    if (remaining.length === 0 && entries.length > 0) return undefined;
    return Object.fromEntries(remaining);
  };

  const reduce = (
    record: JsonObject,
    kind: keyof typeof ATTRIBUTE_DEFAULTS | "root",
    essential: readonly string[] = [],
  ): JsonObject => {
    const tiers: Tiers = FIELD_TIERS[kind];
    const reduced: JsonObject = {};
    for (const [key, value] of Object.entries(record)) {
      if (key === "attributes" && kind !== "root") {
        const attributes = reduceAttributes(value, kind);
        if (attributes !== undefined) reduced.attributes = attributes;
      } else if (essential.includes(key) || kept(tiers[key] ?? "extended")) {
        reduced[key] = value;
      }
    }
    return reduced;
  };

  const reduceArtifacts = (record: JsonObject): void => {
    if (Array.isArray(record.artifacts))
      record.artifacts = record.artifacts.map((artifact) =>
        isObject(artifact) ? reduce(artifact, "artifact") : artifact,
      );
  };

  const reduceRequest = (request: JsonObject): JsonObject => {
    const reduced = reduce(request, "request");
    const identified =
      reduced.name !== undefined ||
      (typeof reduced.specifier === "string" && reduced.specifier.length > 0) ||
      reduced.purl !== undefined ||
      Object.keys(reduced.attributes ?? {}).length > 0;
    // A request known only by native attributes keeps them: the format requires an identity.
    return identified || request.attributes === undefined
      ? reduced
      : { ...reduced, attributes: request.attributes };
  };

  const records = (value: JsonValue | undefined): JsonObject[] => value as JsonObject[];

  const reduced: JsonObject = {};
  for (const [key, value] of Object.entries(result))
    if (kept((FIELD_TIERS.result as Tiers)[key] ?? "extended")) reduced[key] = value;

  reduced.packages = records(result.packages).map((pkg) => {
    const record = reduce(pkg, "package");
    reduceArtifacts(record);
    return record;
  });
  reduced.subprojects = records(result.subprojects).map((project) => reduce(project, "subproject"));
  reduced.graphs = records(result.graphs).map((graph) => ({
    ...reduce(graph, "graph"),
    roots: records(graph.roots).map((root) => reduce(root, "root")),
    nodes: records(graph.nodes).map((node) => {
      const record = reduce(node, "view");
      reduceArtifacts(record);
      return record;
    }),
    edges: records(graph.edges).map((edge) => {
      const record = reduce(edge, "edge", edge.status === "resolved" ? [] : ["requested"]);
      if (isObject(record.requested)) record.requested = reduceRequest(record.requested);
      return record;
    }),
  }));
  reduced.detail = level;

  return parseResult(reduced);
}
