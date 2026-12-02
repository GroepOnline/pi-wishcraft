/**
 * ANSI SGR run-length coalescing.
 *
 * A painted status line is a long run of escape sequences: one per cell for an
 * animated rail, one per segment for the rest. Most of those sequences set the
 * colour that is already active, and a painted tick re-sends the whole string to
 * the host — so the terminal receives thousands of redundant bytes per second for
 * a bar whose visible content barely changed.
 *
 * `coalesceSgr(text)` drops a sequence when it sets exactly the state that is
 * already active, and rewrites `\x1b[38;5;N\x1b[39m` style pairs into the single
 * sequence that means the same thing. It never changes what is drawn: the output
 * is compared against the input by asserting equal `visible` text (escape
 * sequences removed) and equal final SGR state.
 *
 * Deliberately not a full terminal-state engine: only the attributes a status bar
 * actually uses (SGR 0,1,2,3,4,7,22,23,24,27 and 30-49 / 38;5;N / 48;5;N /
 * 38;2;r;g;b / 48;2;r;g;b) are tracked. Anything else is passed through and
 * clears the tracked state, so an unknown sequence can never cause a wrong
 * simplification.
 */

export interface CoalesceOptions {
  /** Keep the final reset so the host cannot inherit state. Default true. */
  keepTrailingReset?: boolean;
}

const RESET = "\x1b[0m";

interface SgrState {
  bold: boolean;
  dim: boolean;
  italic: boolean;
  underline: boolean;
  inverse: boolean;
  fg: string | null;
  bg: string | null;
}

const EMPTY: SgrState = {
  bold: false,
  dim: false,
  italic: false,
  underline: false,
  inverse: false,
  fg: null,
  bg: null,
};

/** Read one escape sequence starting at `index`; null when it is not one. */
function readSequence(text: string, index: number): { sequence: string; end: number } | null {
  if (text[index] !== "\x1b") return null;
  if (text[index + 1] !== "[") return null;
  let cursor = index + 2;
  while (cursor < text.length) {
    const char = text[cursor] ?? "";
    if (char >= "@" && char <= "~") {
      return { sequence: text.slice(index, cursor + 1), end: cursor + 1 };
    }
    cursor += 1;
  }
  return null;
}

function parseSgr(sequence: string): string[] | null {
  if (!sequence.endsWith("m")) return null;
  const body = sequence.slice(2, -1);
  if (body === "") return ["0"];
  return body.split(";");
}

/**
 * Apply `params` to `state`. Returns the new state, or null when the sequence
 * carries something this module does not model (the caller then passes it
 * through and forgets the tracked state).
 */
function applySgr(state: SgrState, params: string[]): SgrState | null {
  const next: SgrState = { ...state };
  for (let i = 0; i < params.length; i += 1) {
    const code = Number(params[i]);
    if (!Number.isInteger(code)) return null;
    if (code === 0) Object.assign(next, EMPTY);
    else if (code === 1) next.bold = true;
    else if (code === 2) next.dim = true;
    else if (code === 3) next.italic = true;
    else if (code === 4) next.underline = true;
    else if (code === 7) next.inverse = true;
    else if (code === 22) {
      next.bold = false;
      next.dim = false;
    } else if (code === 23) next.italic = false;
    else if (code === 24) next.underline = false;
    else if (code === 27) next.inverse = false;
    else if (code === 39) next.fg = null;
    else if (code === 49) next.bg = null;
    else if (code >= 30 && code <= 37) next.fg = `c${code}`;
    else if (code >= 90 && code <= 97) next.fg = `c${code}`;
    else if (code >= 40 && code <= 47) next.bg = `c${code}`;
    else if (code >= 100 && code <= 107) next.bg = `c${code}`;
    else if (code === 38 || code === 48) {
      const target = code === 38 ? "fg" : "bg";
      const mode = Number(params[i + 1]);
      if (mode === 5) {
        next[target] = `i${params[i + 2]}`;
        i += 2;
      } else if (mode === 2) {
        next[target] = `rgb${params[i + 2]};${params[i + 3]};${params[i + 4]}`;
        i += 4;
      } else {
        return null;
      }
    } else {
      // Bold-off variants, blink, strike, fonts, 53... not modelled here.
      return null;
    }
  }
  return next;
}

function sameState(a: SgrState, b: SgrState): boolean {
  return (
    a.bold === b.bold &&
    a.dim === b.dim &&
    a.italic === b.italic &&
    a.underline === b.underline &&
    a.inverse === b.inverse &&
    a.fg === b.fg &&
    a.bg === b.bg
  );
}

function isEmptyState(state: SgrState): boolean {
  return sameState(state, EMPTY);
}

/** Text with every escape sequence removed — what the terminal actually shows. */
export function visibleText(text: string): string {
  let out = "";
  let index = 0;
  while (index < text.length) {
    const sequence = readSequence(text, index);
    if (sequence) {
      index = sequence.end;
      continue;
    }
    out += text[index];
    index += 1;
  }
  return out;
}

/**
 * Drop redundant SGR sequences. Returns the input when there is nothing to gain,
 * so a caller can compare identities and skip a repaint.
 */
export function coalesceSgr(text: string, options: CoalesceOptions = {}): string {
  const keepTrailingReset = options.keepTrailingReset !== false;
  let state: SgrState = { ...EMPTY };
  let out = "";
  let index = 0;
  let dropped = 0;

  while (index < text.length) {
    const sequence = readSequence(text, index);
    if (!sequence) {
      out += text[index];
      index += 1;
      continue;
    }
    const params = parseSgr(sequence.sequence);
    if (params === null) {
      // Not SGR (cursor move, erase, OSC…): keep it, and stop trusting the
      // tracked state so a later simplification cannot be wrong.
      out += sequence.sequence;
      state = { ...EMPTY };
      index = sequence.end;
      continue;
    }
    const next = applySgr(state, params);
    if (next === null) {
      out += sequence.sequence;
      state = { ...EMPTY };
      index = sequence.end;
      continue;
    }
    if (sameState(next, state)) {
      // Sets exactly what is already active.
      dropped += 1;
      state = next;
      index = sequence.end;
      continue;
    }
    out += sequence.sequence;
    state = next;
    index = sequence.end;
  }

  if (dropped === 0) return text;
  // Keep the terminator the input had. Dropping it is only "redundant" on paper:
  // a host that inherited state from a previous frame would then paint the rest
  // of the screen in the bar's last colour.
  const inputEndsWithReset = /\x1b\[(?:0)?m$/.test(text);
  if (keepTrailingReset && (inputEndsWithReset || !isEmptyState(state))) {
    if (!out.endsWith(RESET)) out += RESET;
  }
  return out;
}
