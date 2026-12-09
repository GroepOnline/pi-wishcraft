// xterm 16-color palette: indices 0-7 normal, 8-15 bright.
const ANSI16 = [
  [0, 0, 0],
  [205, 0, 0],
  [0, 205, 0],
  [205, 205, 0],
  [0, 0, 238],
  [205, 0, 205],
  [0, 205, 205],
  [229, 229, 229],
  [127, 127, 127],
  [255, 0, 0],
  [0, 255, 0],
  [255, 255, 0],
  [92, 92, 255],
  [255, 0, 255],
  [0, 255, 255],
  [255, 255, 255],
];

function ansi256(code) {
  if (!Number.isInteger(code) || code < 0 || code > 255) return [200, 200, 200];
  if (code < 16) return ANSI16[code];
  if (code >= 232) {
    const v = 8 + (code - 232) * 10;
    return [v, v, v];
  }
  const c = code - 16;
  const step = [0, 95, 135, 175, 215, 255];
  return [step[Math.floor(c / 36)], step[Math.floor((c % 36) / 6)], step[c % 6]];
}

/** ANSI SGR → spans, so the browser shows what the terminal shows. */
export function ansiToHtml(text) {
  const escape = (s) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  let html = "";
  let activeStyle = "";
  let fg = null;
  let bg = null;
  let bold = false;
  let inverse = false;
  const syncStyle = () => {
    const cssColor = (channels) => channels ? `rgb(${channels.join(",")})` : null;
    const foreground = inverse ? cssColor(bg) ?? "var(--screen-bg)" : cssColor(fg);
    const background = inverse ? cssColor(fg) ?? "var(--screen-fg)" : cssColor(bg);
    const next = [
      foreground ? `color:${foreground}` : "",
      background ? `background:${background}` : "",
      bold ? "font-weight:600" : "",
    ].filter(Boolean).join(";");
    if (next === activeStyle) return;
    if (activeStyle) html += "</span>";
    if (next) html += `<span style="${next}">`;
    activeStyle = next;
  };
  for (const part of text.split(/(\x1b\[[0-9;]*m)/)) {
    if (!part) continue;
    if (!part.startsWith("\x1b[")) {
      html += escape(part);
      continue;
    }
    const raw = part.slice(2, -1);
    const codes = raw === "" ? [0] : raw.split(";").map((value) => value === "" ? 0 : Number(value));
    for (let index = 0; index < codes.length; index++) {
      const code = codes[index];
      if (code === 0) {
        fg = null;
        bg = null;
        bold = false;
        inverse = false;
      } else if (code === 1) bold = true;
      else if (code === 22) bold = false;
      else if (code === 7) inverse = true;
      else if (code === 27) inverse = false;
      else if (code === 39) fg = null;
      else if (code === 49) bg = null;
      else if (code >= 30 && code <= 37) fg = ANSI16[code - 30];
      else if (code >= 40 && code <= 47) bg = ANSI16[code - 40];
      else if (code >= 90 && code <= 97) fg = ANSI16[code - 90 + 8];
      else if (code >= 100 && code <= 107) bg = ANSI16[code - 100 + 8];
      else if ((code === 38 || code === 48) && codes[index + 1] === 2) {
        if (index + 4 >= codes.length) break;
        const rgb = [codes[index + 2], codes[index + 3], codes[index + 4]];
        if (code === 38) fg = rgb;
        else bg = rgb;
        index += 4;
      } else if ((code === 38 || code === 48) && codes[index + 1] === 5) {
        if (index + 2 >= codes.length) break;
        const rgb = ansi256(codes[index + 2]);
        if (code === 38) fg = rgb;
        else bg = rgb;
        index += 2;
      }
    }
    syncStyle();
  }
  if (activeStyle) html += "</span>";
  return html;
}
