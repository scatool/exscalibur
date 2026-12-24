import schema from "./analyzer-result.schema.json" with { type: "json" };
import type { JsonObject } from "./types.ts";

// Explicitly typed: declaration emit cannot describe a re-exported JSON module.
export const analyzerResultJsonSchema = schema as unknown as JsonObject;
