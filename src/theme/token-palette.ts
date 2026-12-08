/** Resolve semantic token roles to paintable RGB ramps. */

import { DEFAULT_TOKENS } from "../config/tokens.ts";
import type { ColorValue, TokenRole, WishcraftTokens } from "../config/types.ts";
import { mixOklab, paletteRgb } from "./colors.ts";

export type Rgb = [number, number, number];

const NAMED_RGB: Record<string, Rgb> = {
  accent: paletteRgb("accent"),
  muted: paletteRgb("sep"),
  dim: paletteRgb("rule"),
  text: [215, 215, 215],
  background: [15, 23, 42],
  borderMuted: paletteRgb("rule"),
  borderAccent: paletteRgb("accent"),
  success: paletteRgb("gitClean"),
  warning: paletteRgb("accent"),
  error: [255, 95, 95],
};

function hexRgb(value: string): Rgb | null {
  if (!/^#[0-9a-fA-F]{6}$/.test(value)) return null;
  return [
    parseInt(value.slice(1, 3), 16),
    parseInt(value.slice(3, 5), 16),
    parseInt(value.slice(5, 7), 16),
  ];
}

/**
 * Resolve a semantic token role. Non-hex Pi theme names use the host palette
 * when Wishcraft already knows them, otherwise the role's default hex anchor.
 */
export function tokenRgb(
  role: TokenRole,
  tokens: Partial<WishcraftTokens> = {},
): Rgb {
  const value: ColorValue = tokens[role] ?? DEFAULT_TOKENS[role];
  if (typeof value === "string") {
    const hex = hexRgb(value);
    if (hex) return hex;
    const named = NAMED_RGB[value];
    if (named) return named;
  }
  const fallback = hexRgb(DEFAULT_TOKENS[role]);
  return fallback ?? [128, 128, 128];
}

/** Perceptual gradient between two semantic token roles. */
export function tokenGradientRgb(
  from: TokenRole,
  to: TokenRole,
  steps: number,
  tokens: Partial<WishcraftTokens> = {},
): Rgb[] {
  const count = Math.max(1, Math.floor(steps));
  const a = tokenRgb(from, tokens);
  const b = tokenRgb(to, tokens);
  if (count === 1) return [a];
  return Array.from({ length: count }, (_, index) =>
    mixOklab(a, b, index / (count - 1)),
  );
}
