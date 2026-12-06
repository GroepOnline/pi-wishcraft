#!/usr/bin/env bun
/**
 * Renderer-output proof for canonical terminal widths. Unlike browser scaling,
 * every row here is produced by the real welcome renderer at 56/72/80/100/120
 * columns. The hero close-up uses the same 26-column art column as production.
 */
import { composeHeroArt } from "../src/render/hero-art.ts";
import { WIDTH_PROOF_COLUMNS } from "../src/render/width-tiers.ts";
import { renderWelcomeBox } from "../src/welcome/renderer.ts";

const data = {
  modelName: "swe-2.1",
  providerName: "devin",
  recentSessions: [
    { name: "enterprise visual rewrite", timeAgo: "2h" },
    { name: "signal polish", timeAgo: "1d" },
  ],
  loadedCounts: { contextFiles: 3, extensions: 2, skills: 12, promptTemplates: 4 },
  initialContextTokens: 18240,
  queueCount: 3,
  hasStash: true,
  whatsNew: ["Semantic visual tokens", "Responsive renderer proof"],
  nextIdeaText: "audit the operator journey",
  art: "lantern",
  animateArt: false,
};

console.log("## 26 cols production hero close-up");
console.log(composeHeroArt(26).lines.join("\n"));

for (const width of WIDTH_PROOF_COLUMNS) {
  console.log(`\n## ${width} cols welcome renderer`);
  console.log(renderWelcomeBox(data, width, " proof ").join("\n"));
}
