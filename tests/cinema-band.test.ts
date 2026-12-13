import assert from "node:assert/strict";
import test from "node:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import {
  CINEMA_BAND_ROWS,
  cinemaPlayheadColumn,
  cinemaTimeColumn,
  renderCinemaBandCells,
  renderCinemaBandLines,
} from "../src/render/cinema-band.ts";
import { createCinemaBuffer, type CinemaBeat } from "../src/session/cinema.ts";
import { recordMotionBeat } from "../src/signal/cinema.ts";

const BLANK = 0x2800;
const FULL = 0x2800 + 0xff;

function beat(at: number, intensity = 0.5, kind: CinemaBeat["kind"] = "tool"): CinemaBeat {
  return { at, kind, label: `beat ${at}`, intensity };
}

function codeAt(rows: string[], col: number, row: number): number {
  return rows[row]!.codePointAt(col) ?? 0;
}

test("the band is exact width at every deck size", () => {
  const beats = [beat(0, 0.3), beat(1_000, 0.9), beat(2_000, 0.6)];
  for (const width of [12, 25, 56, 80, 100, 140]) {
    const lines = renderCinemaBandLines({
      width,
      beats,
      from: 0,
      to: 2_000,
      playhead: 1_000,
    });
    assert.equal(lines.length, CINEMA_BAND_ROWS);
    for (const line of lines) {
      assert.equal(visibleWidth(line), width, `band line is ${visibleWidth(line)} wide at ${width}`);
    }
  }
});

test("dot density follows activity intensity", () => {
  // One bucket at the far right, the playhead parked on the left column so it
  // cannot confuse the density read.
  const cold = renderCinemaBandLines({
    width: 10,
    beats: [beat(9_000, 0)],
    from: 0,
    to: 10_000,
    playhead: 0,
  });
  assert.equal(codeAt(cold, 9, 2), BLANK, "zero intensity lights no dots");

  const half = renderCinemaBandLines({
    width: 10,
    beats: [beat(9_000, 0.5)],
    from: 0,
    to: 10_000,
    playhead: 0,
  });
  assert.equal(codeAt(half, 9, 2), FULL, "half drive fills the bottom cell row");
  const halfCode = codeAt(half, 9, 1);
  assert.ok(halfCode > BLANK && halfCode < FULL, `half drive climbs into the middle row (${halfCode})`);
  assert.equal(codeAt(half, 9, 0), BLANK, "and stops below the top row");

  const full = renderCinemaBandLines({
    width: 10,
    beats: [beat(9_000, 1)],
    from: 0,
    to: 10_000,
    playhead: 0,
  });
  assert.equal(codeAt(full, 9, 2), FULL, "full drive fills the bottom cell row");
  assert.equal(codeAt(full, 9, 1), FULL, "and the middle row");
  assert.equal(codeAt(full, 9, 0), FULL, "and the top row: density uses the whole band height");
});

test("an idle beat lights one bottom dot without boosting its heat", () => {
  const { beats } = recordMotionBeat(createCinemaBuffer(), "idle", undefined, 1_000);
  const cells = renderCinemaBandCells({ width: 3, beats, from: 0, to: 3_000, playhead: 0 });

  assert.deepEqual(cells.map((row) => row[1]!.glyph.codePointAt(0)), [BLANK, BLANK, BLANK + 0x40]);
  assert.ok(Math.abs(cells[2]![1]!.heat - 0.05) < 1e-6);
  assert.equal(cells[2]![2]!.glyph.codePointAt(0), BLANK);
});

test("beats in one bucket add up instead of taking the maximum", () => {
  const single = renderCinemaBandLines({
    width: 10,
    beats: [beat(9_000, 0.2)],
    from: 0,
    to: 10_000,
    playhead: 0,
  });
  const stacked = renderCinemaBandLines({
    width: 10,
    beats: [beat(9_000, 0.2), beat(9_100, 0.2), beat(9_200, 0.2)],
    from: 0,
    to: 10_000,
    playhead: 0,
  });
  assert.ok(
    codeAt(stacked, 9, 2) > codeAt(single, 9, 2),
    "three sparks in one bucket are busier than one",
  );
});

test("the shared time projection matches the semantic marker columns", () => {
  assert.deepEqual(
    [0, 500, 1_000, 1_500, 2_000].map((at) => cinemaTimeColumn(at, 0, 2_000, 50)),
    [0, 12, 25, 37, 49],
  );
});

test("the playhead column tracks the scrub position", () => {
  const options = { width: 20, from: 1_000, to: 3_000 };
  assert.equal(cinemaPlayheadColumn({ ...options, playhead: 1_000 }), 0);
  assert.equal(cinemaPlayheadColumn({ ...options, playhead: 2_000 }), 10);
  assert.equal(cinemaPlayheadColumn({ ...options, playhead: 9_999 }), 19, "past the edge clamps");
  assert.equal(cinemaPlayheadColumn({ ...options, playhead: 0 }), 0, "before the window clamps");
  assert.equal(
    cinemaPlayheadColumn({ width: 20, from: 2_000, to: 2_000, playhead: 2_000 }),
    19,
    "a collapsed window parks on the newest column",
  );

  const cells = renderCinemaBandCells({
    width: 20,
    beats: [beat(1_500, 0.4)],
    from: 1_000,
    to: 3_000,
    playhead: 2_000,
  });
  for (let row = 0; row < CINEMA_BAND_ROWS; row++) {
    assert.equal(cells[row]![10]?.playhead, true, "the playhead marks one whole column");
    assert.equal(cells[row]![10]?.heat, 1);
    assert.equal(cells[row]![10]?.glyph.codePointAt(0), FULL);
  }
  assert.equal(cells[0]![9]?.playhead, false);
});

test("an empty reel draws no density but still marks the playhead", () => {
  const cells = renderCinemaBandCells({ width: 14, beats: [], from: 0, to: 1_000, playhead: 1_000 });
  for (const row of cells) {
    for (const [col, cell] of row.entries()) {
      if (cell.playhead) {
        assert.equal(cell.glyph.codePointAt(0), FULL, "the playhead survives an empty tape");
        continue;
      }
      assert.equal(cell.heat, 0);
      assert.equal(cell.glyph.codePointAt(0), BLANK, `column ${col} stays blank`);
    }
  }
});

test("the band is deterministic: the same window renders the same pixels", () => {
  const options = {
    width: 33,
    beats: [beat(0, 0.2), beat(400, 0.7, "stream"), beat(900, 0.9, "turn")],
    from: 0,
    to: 1_000,
    playhead: 400,
  };
  assert.deepEqual(renderCinemaBandCells(options), renderCinemaBandCells(options));
});
