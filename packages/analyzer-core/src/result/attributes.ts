import { parseResult } from "./validate.ts";
import type { AnalyzerResult, JsonObject } from "./types.ts";

type Attributed = { attributes?: JsonObject };

/**
 * Remove named extension attributes from dependency views and edges. Attributes never redefine
 * identity, selection or reachability, so topology and queries are unaffected. This is still a
 * lossy reduction: graph IDs keep identifying the full observation they were computed from.
 */
export function omitAttributes(input: AnalyzerResult, keys: Iterable<string>): AnalyzerResult {
  const result = parseResult(input);
  const omitted = new Set(keys);
  const strip = (record: Attributed): void => {
    if (record.attributes === undefined) return;
    const present = Object.keys(record.attributes);
    const kept = present.filter((key) => !omitted.has(key));
    if (kept.length === present.length) return;
    // An attribute object that only held omitted keys would otherwise survive as an empty claim.
    if (kept.length === 0) delete record.attributes;
    else record.attributes = Object.fromEntries(kept.map((key) => [key, record.attributes![key]!]));
  };

  for (const graph of result.graphs) {
    graph.nodes.forEach(strip);
    graph.edges.forEach(strip);
  }

  return result;
}
