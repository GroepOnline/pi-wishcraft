#!/usr/bin/env bun
/**
 * Renderer-output proof for canonical terminal widths. Unlike browser scaling,
 * every row here is produced by the real renderer/composition primitives at
 * 56/72/80/100/120 columns.
 */
import { composeHeroArt } from "../src/render/hero-art.ts";
import { WIDTH_PROOF_COLUMNS } from "../src/render/width-tiers.ts";
import { renderWelcomeArt } from "../src/welcome/welcome-art.ts";

for (const width of WIDTH_PROOF_COLUMNS) {
  console.log(`\n## ${width} cols hero`);
  console.log(composeHeroArt(width).lines.join("\n"));
  console.log(`\n## ${width} cols welcome mark`);
  console.log(renderWelcomeArt("normal", width, { animate: false }).join("\n"));
}
