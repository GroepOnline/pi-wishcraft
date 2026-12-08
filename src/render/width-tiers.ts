/** Canonical terminal width tiers for responsive renderer proofs. */

export type WidthTier = "minimal" | "compact" | "standard" | "wide" | "cinema";

export const WIDTH_PROOF_COLUMNS = [56, 72, 80, 100, 120] as const;

export function widthTier(width: number): WidthTier {
  const columns = Number.isFinite(width) ? Math.floor(width) : 80;
  if (columns <= 56) return "minimal";
  if (columns <= 72) return "compact";
  if (columns < 100) return "standard";
  if (columns < 120) return "wide";
  return "cinema";
}

export interface WidthBudget {
  tier: WidthTier;
  width: number;
  content: number;
  hero: number;
  gutter: number;
}

export function widthBudget(width: number): WidthBudget {
  const safeWidth = Number.isFinite(width) ? Math.max(1, Math.floor(width)) : 80;
  const gutter = safeWidth >= 100 ? 4 : safeWidth >= 72 ? 3 : 2;
  const tier = widthTier(safeWidth);
  const heroRatio = tier === "minimal" ? 0.44 : 0.36;
  const content = Math.max(1, safeWidth - gutter * 2);
  const preferredHero = Math.max(8, Math.floor(safeWidth * heroRatio));
  return {
    tier,
    width: safeWidth,
    content,
    hero: Math.max(1, Math.min(content, preferredHero)),
    gutter,
  };
}
