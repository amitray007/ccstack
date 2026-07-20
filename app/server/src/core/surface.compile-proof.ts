/**
 * R2 COMPILE-ERROR PROOF: "attempting to construct a write path for a RuntimeClaudeWritten
 * surface is a COMPILE ERROR". This file is included in tsconfig's project so `bun run
 * typecheck` actually compiles it. The `@ts-expect-error` directives assert that the marked
 * lines fail to typecheck — if TypeScript ever accepted them (e.g. after a careless refactor
 * of surface.ts widened WritableTier), `@ts-expect-error` itself becomes an error ("Unused
 * '@ts-expect-error' directive"), and `bun run typecheck` fails. That is the proof mechanism:
 * this file only stays green while the R2 guarantee holds.
 */
import { writeSurfaceFile, type Surface } from "./surface";

declare const transcriptSurface: Surface<"RuntimeClaudeWritten">;
declare const agentMemorySurface: Surface<"RuntimeClaudeWritten">;
declare const skillSurface: Surface<"EditableConfig">;

// @ts-expect-error — RuntimeClaudeWritten is not assignable to WritableTier. This is the R2 gate.
writeSurfaceFile(transcriptSurface, "anything");

// @ts-expect-error — same gate, a second runtime kind (agent-memory).
writeSurfaceFile(agentMemorySurface, "anything");

// This one MUST compile — EditableConfig is writable. If this line ever fails, the gate is
// over-broad and blocking legitimate writes, which is its own bug.
void writeSurfaceFile(skillSurface, "---\nname: x\n---\n");
