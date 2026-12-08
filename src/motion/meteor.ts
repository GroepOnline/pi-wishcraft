const MAX_METEOR_WIDTH = 1024;

/** Sparse sky sampled by the host's existing paint clock. No terminal cursor or timers. */
export function meteorRow(width: number, row: number, phase: number, sceneHeight = 16, ascii = false): string {
  const columns = Math.min(MAX_METEOR_WIDTH, Math.max(0, Math.floor(width)));
  if (columns === 0) return "";
  const y = phase % sceneHeight;
  const meteorX = (((Math.floor(phase / sceneHeight) * 13 + 19) % columns) - y + columns) % columns;
  const tailX = (meteorX + 1) % columns;
  const starX = (7 + row * 11) % 17;
  const star = ascii ? "." : row % 3 ? "·" : "✧";
  let line = "";
  for (let column = 0; column < columns; column++) {
    let cell = column >= starX && (column - starX) % 23 === 0 ? star : " ";
    if (row === y && column === meteorX) cell = ascii ? "*" : "✦";
    if (row === y - 1 && column === tailX) cell = ascii ? "/" : "╱";
    line += cell;
  }
  return line;
}
