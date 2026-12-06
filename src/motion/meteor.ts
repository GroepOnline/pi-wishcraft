/** Sparse sky sampled by the host's existing paint clock. No terminal cursor or timers. */
export function meteorRow(width: number, row: number, phase: number, sceneHeight = 16): string {
  const cells = Array<string>(Math.max(0, width)).fill(" ");
  for (let x = (7 + row * 11) % 17; x < cells.length; x += 23) cells[x] = row % 3 ? "·" : "✧";
  const y = phase % sceneHeight;
  const x = (((Math.floor(phase / sceneHeight) * 13 + 19) % Math.max(1, width)) - y + width) % width;
  if (row === y && x >= 0 && x < width) cells[x] = "✦";
  const tail = (x + 1) % width;
  if (row === y - 1 && width > 0) cells[tail] = "╱";
  return cells.join("");
}
