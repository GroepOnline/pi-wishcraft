import assert from "node:assert/strict";
import { test } from "node:test";
import { MOTION_CATALOG, getMotion } from "../src/motion/catalog.ts";
import { frameAt } from "../src/motion/frames.ts";
import {
  filterMotions,
  groupMotions,
  motionFrameCount,
  previewStrip,
} from "../src/motion/gallery.ts";
import { visibleWidth } from "@earendil-works/pi-tui";
import {
  composerPreview,
  draftFromMotion,
  motionFromDraft,
  nudgeComposer,
} from "../src/motion/composer.ts";

test("catalog ships fifty-plus gallery motions across the named families", () => {
  assert.ok(MOTION_CATALOG.length >= 50, `catalog size ${MOTION_CATALOG.length}`);
  const groups = groupMotions(MOTION_CATALOG);
  assert.ok(groups.wishcraft.length >= 8);
  assert.ok(groups.matrix.length >= 4);
  assert.ok(groups.procedural.length >= 4);
  assert.ok(groups.classic.length >= 4);
});

test("filterMotions is fuzzy over id, name, and category", () => {
  const lunar = filterMotions("lunar");
  assert.ok(lunar.some((motion) => motion.id.includes("lunar")));
  assert.equal(filterMotions("no-such-motion-xyz").length, 0);
  assert.equal(filterMotions("").length, MOTION_CATALOG.length);
});

test("clock motion uses ASCII-safe frames", () => {
  const clock = getMotion("clock");
  assert.ok(clock);
  assert.deepEqual(clock.frames, ["o", "O", "0", "O"]);
  assert.ok(!(clock.frames ?? []).some((frame) => /[\u{1F300}-\u{1FAFF}]/u.test(frame)));
});

test("previewStrip paints a travelling head", () => {
  const ember = getMotion("ember-relay");
  assert.ok(ember);
  const strip = previewStrip(ember, 3, 16);
  assert.equal(strip.length >= 8, true);
  assert.notEqual(strip, "-".repeat(16));
});

test("composer draft round-trips and nudges interval", () => {
  const ember = getMotion("ember-relay");
  assert.ok(ember);
  const draft = draftFromMotion(ember, "thinking");
  assert.equal(draft.assignEvent, "thinking");
  assert.notEqual(draft.id, ember.id, "a composer draft must not reuse the builtin id");
  assert.equal(draft.id, "ember-relay-custom");
  const nudged = nudgeComposer(draft, "intervalMs", 1);
  assert.ok(nudged.intervalMs > draft.intervalMs);
  const def = motionFromDraft(nudged);
  assert.equal(def.id, draft.id);
  assert.equal(def.category, "custom");
  assert.equal(def.generator?.intervalMs, nudged.intervalMs);
  assert.ok(composerPreview(nudged, 0, 12).length >= 8);
  assert.ok(motionFrameCount(ember) > 0);
});

test("preview trail stays behind the head on both ping-pong legs", () => {
  const def = getMotion("braille-wave")!;
  const head = (tick: number) => frameAt(def, tick);
  // Outbound (tick 3 of 8 cells): the head moves right, its wake trails left.
  const outbound = previewStrip(def, 3, 8);
  const outHead = outbound.indexOf(head(3));
  const outTrail = outbound.indexOf("━");
  assert.notEqual(outHead, -1, `head glyph missing: ${outbound}`);
  assert.notEqual(outTrail, -1, `trail glyph missing: ${outbound}`);
  assert.ok(outHead > outTrail, `outbound wake must sit left of the head: ${outbound}`);
  // Return leg (tick 8 > span 7): the head moves left, its wake trails right.
  const returning = previewStrip(def, 8, 8);
  const retHead = returning.indexOf(head(8));
  const retTrail = returning.indexOf("━");
  assert.notEqual(retHead, -1, `head glyph missing: ${returning}`);
  assert.notEqual(retTrail, -1, `trail glyph missing: ${returning}`);
  assert.ok(retTrail > retHead, `return wake must sit right of the head: ${returning}`);
});

test("every gallery strip keeps the width it was asked for", () => {
  // Multi-column frames (writing-reveal, dots, arrows, hash-fill) used to be
  // inserted whole as the head, so those rows ran two or three columns past
  // the track rows and the gallery jittered from motion to motion.
  for (const def of MOTION_CATALOG) {
    for (const width of [16, 30]) {
      for (const tick of [0, 1, 3, 7]) {
        assert.equal(
          visibleWidth(previewStrip(def, tick, width)),
          width,
          `${def.name} at tick ${tick} width ${width}`,
        );
      }
    }
  }
});
