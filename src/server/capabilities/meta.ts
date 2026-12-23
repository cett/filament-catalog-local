import { z } from "zod";
import { describeCapabilities } from "./describe";
import { defineCapability, type Capability } from "./types";

// The capabilities ABOUT the registry itself. `describe` returns the whole machine description in one call: an agent starts with it.
// It is a read that touches no entity, so it has no server action (`actions` is empty) and the coverage guard does not see it.
// It takes the registry as a function, so the list can contain the entry that reads it (the list is read at call time, not at load).

export const metaCapabilities = (all: () => readonly Capability[], schemaVersion: string): Capability[] => [
  defineCapability({
    name: "describe",
    description:
      "Describe every capability of this endpoint: its name, kind, input schema (JSON Schema), hints and the error codes. Call it first. It writes nothing.",
    kind: "read",
    actions: [],
    input: z.object({}),
    // the exposed set of the call; without one, the reads of the registry (the same set the MCP list gets by default)
    // the prefix is the endpoint's (MCP: "filament_"); REST has none, so the answer says so with an empty string
    run: (_input, ctx) => ({
      ...describeCapabilities(ctx.exposed ?? all().filter((c) => c.kind === "read"), schemaVersion),
      tool_prefix: ctx.toolPrefix ?? "",
    }),
  }),
];
