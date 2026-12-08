import type { WishcraftTokens } from "../config/types.ts";
import { fgRgbCode, mixOklab } from "./colors.ts";
import { tokenRgb } from "./token-palette.ts";

export type WeaveTokens = Partial<Pick<WishcraftTokens, "motionDim" | "motionTrail" | "motionHot">>;

function threadAt(at: number, center: number, radius: number): number {
  const distance = Math.min(1, Math.abs(at - center) / radius);
  return ((1 + Math.cos(Math.PI * distance)) / 2) ** 1.6;
}

/** Two phase-offset threads cross on a fixed track. Their light trades strength at each crossing. */
export function weaveInk(phase: number, tokens?: WeaveTokens): (at: number) => string {
  const angle = 2 * Math.PI * phase;
  const balance = (1 + Math.cos(angle)) / 2;
  const lead = 1 - balance;
  const returning = (1 + Math.cos(angle - 0.62)) / 2;
  // A thread drags a short tail behind wherever it is heading; at the turn the
  // tail collapses to nothing, so a reversal never reads as a jump.
  const tail = (at: number, center: number, heading: number): number =>
    threadAt(at, center, 0.24) + 0.5 * threadAt(at, center + Math.sign(heading) * 0.13, 0.3);
  // The unlit track sinks into the room but stays a line, so the light has a path.
  const dim = mixOklab(tokenRgb("motionDim", tokens), [0, 0, 0], 0.15);
  const trail = tokenRgb("motionTrail", tokens);
  const hot = tokenRgb("motionHot", tokens);

  return (at) => {
    const shuttle = tail(at, lead, Math.sin(angle)) * (0.7 + 0.3 * balance);
    const weft = tail(at, returning, -Math.sin(angle - 0.62)) * (1 - 0.4 * balance);
    const body = mixOklab(dim, trail, Math.min(1, shuttle + weft - shuttle * weft));
    const glint = shuttle + 0.34 * weft * (1 - shuttle);
    return fgRgbCode(mixOklab(body, hot, glint));
  };
}
