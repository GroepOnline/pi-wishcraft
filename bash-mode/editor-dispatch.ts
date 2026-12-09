import type { KeybindingsManager } from "@earendil-works/pi-coding-agent";
import { isKeyRelease, matchesKey } from "@earendil-works/pi-tui";
import { getOneOffBashCommandContext } from "./completion.ts";
import {
  DEFAULT_EDITOR_BOUNDARY_SHORTCUTS,
  isCommandUndoShortcut,
  isPrintableInput,
  resetShellHistoryBrowse,
} from "./editor-input.ts";
import { matchesConfiguredShortcut } from "./matching.ts";
import type { BashModeEditorOptions } from "./types.ts";

export const BRACKETED_PASTE_START = "\x1b[200~";
export const BRACKETED_PASTE_END = "\x1b[201~";

export interface ForwardPasteState {
  /** A bracketed paste was split across input chunks while forwarding. */
  open: boolean;
  /** Trailing prefix of a bracketed-paste delimiter awaiting the next input chunk. */
  markerTail: string;
}

export interface PromptHistoryState {
  draft: string | null;
}

export interface EditorDispatchContext {
  editor: any;
  keybindings: KeybindingsManager;
  options: BashModeEditorOptions;
  promptHistoryState: PromptHistoryState;
  isShellCompletionContext: () => boolean;
  isOneOffBashCommandContext: () => boolean;
  isPromptHistoryRecallPosition: () => boolean;
  navigateShellHistory: (direction: -1 | 1) => void;
  moveCursorToEditorBoundary: (position: "start" | "end") => void;
  completeGhostSuggestionOneToken: () => boolean;
  acceptGhostSuggestion: () => boolean;
  scheduleGhostUpdate: () => void;
  superHandleInput: (input: string) => void;
}

export function splitTrailingPasteMarkerPrefix(value: string): [string, string] {
  let tail = "";
  for (const marker of [BRACKETED_PASTE_START, BRACKETED_PASTE_END]) {
    const max = Math.min(marker.length - 1, value.length);
    for (let length = max; length > tail.length; length -= 1) {
      const candidate = value.slice(-length);
      if (marker.startsWith(candidate)) {
        tail = candidate;
        break;
      }
    }
  }
  return tail ? [value.slice(0, -tail.length), tail] : [value, ""];
}

export function prepareForwardInput(
  state: ForwardPasteState,
  forwardActive: boolean,
  data: string,
): string | null {
  if (!forwardActive) {
    state.open = false;
    state.markerTail = "";
    return data;
  }

  const combined = state.markerTail + data;
  const [complete, tail] = splitTrailingPasteMarkerPrefix(combined);
  state.markerTail = tail;
  return complete || null;
}

export function forwardBracketedPaste(
  state: ForwardPasteState,
  data: string,
  onForwardInput: ((payload: string) => void) | undefined,
): void {
  const startIndex = data.lastIndexOf(BRACKETED_PASTE_START);
  const endIndex = data.lastIndexOf(BRACKETED_PASTE_END);
  if (startIndex !== -1 || endIndex !== -1) {
    state.open = startIndex > endIndex;
  }
  const payload = data
    .replaceAll(BRACKETED_PASTE_START, "")
    .replaceAll(BRACKETED_PASTE_END, "");
  if (payload) onForwardInput?.(payload);
}

function tryHandlePromptHistoryKey(
  editor: any,
  data: string,
  state: PromptHistoryState,
  isPromptHistoryRecallPosition: () => boolean,
): boolean {
  if (matchesKey(data, "up") && isPromptHistoryRecallPosition()) {
    const navigateHistory = Reflect.get(editor, "navigateHistory");
    if (typeof navigateHistory === "function") {
      if (Reflect.get(editor, "historyIndex") === -1) {
        state.draft = editor.getText();
      }
      navigateHistory.call(editor, -1);
      return true;
    }
  }

  if (matchesKey(data, "down") && Reflect.get(editor, "historyIndex") > -1) {
    const isOnLastVisualLine = Reflect.get(editor, "isOnLastVisualLine");
    if (
      typeof isOnLastVisualLine !== "function" ||
      isOnLastVisualLine.call(editor)
    ) {
      const navigateHistory = Reflect.get(editor, "navigateHistory");
      if (typeof navigateHistory === "function") {
        navigateHistory.call(editor, 1);
        if (
          Reflect.get(editor, "historyIndex") === -1 &&
          state.draft !== null
        ) {
          const draft = state.draft;
          state.draft = null;
          const setTextInternal = Reflect.get(editor, "setTextInternal");
          if (typeof setTextInternal === "function") {
            setTextInternal.call(editor, draft);
          } else {
            editor.setText(draft);
          }
        }
        return true;
      }
    }
  }

  return false;
}

function handleBashModeSubmit(
  editor: any,
  options: BashModeEditorOptions,
  bashMode: boolean,
  data: string,
  superHandleInput: (input: string) => void,
): void {
  // One-off bang prompts run the text after the prefix (mirrors pi's
  // own !/!! handling in interactive-mode.js); anything else submits
  // verbatim. Without the strip the bang would hit bash history
  // expansion (`!cmd` = replay a previous command) instead of `cmd`.
  const raw = editor.getExpandedText().trim();
  const oneOff = getOneOffBashCommandContext(raw);
  const command = oneOff ? oneOff.command.trim() : raw;
  if (!command) {
    // Bash-off bare `!`: fall back to pi's own submit handling, whose
    // `if (command)` guard turns an empty command into a normal prompt
    // (pre-interception behavior). Full bash mode keeps the return.
    // This must run before the shell-running guard: a bare `!` while a
    // managed shell job runs should still delegate to pi, not be
    // swallowed by the "already running" warning.
    if (!bashMode) {
      superHandleInput(data);
    }
    return;
  }

  if (options.isShellRunning()) {
    options.onNotify("Shell command already running", "warning");
    return;
  }
  editor.clearGhostSuggestion();
  resetShellHistoryBrowse(editor);
  options.onEditorSubmit?.();
  options.onSubmitCommand(command);
  editor.setText("");
  editor.refreshGhostSuggestion();
}

export function dispatchNonPasteInput(
  ctx: EditorDispatchContext,
  data: string,
  forwardActive: boolean,
): boolean {
  const { editor, keybindings, options } = ctx;
  const bashMode = options.isBashModeActive();
  const oneOffBashCommand = !bashMode && ctx.isOneOffBashCommandContext();

  if (isCommandUndoShortcut(data)) {
    const undo = Reflect.get(editor, "undo");
    if (typeof undo === "function") {
      undo.call(editor);
    }
    resetShellHistoryBrowse(editor);
    if (ctx.isShellCompletionContext()) {
      ctx.scheduleGhostUpdate();
    } else {
      editor.clearGhostSuggestion();
    }
    return true;
  }

  if (bashMode && keybindings.matches(data, "app.interrupt")) {
    options.onExitBashMode();
    return true;
  }

  if (
    bashMode &&
    keybindings.matches(data, "app.clear") &&
    options.isShellRunning()
  ) {
    options.onInterrupt();
    return true;
  }

  // v2 forward-mode: while a command runs, printable input goes to the
  // PTY stdin (AE1). Interrupt stays a keybinding above; key-releases
  // and multi-key sequences stay in the editor. Enter (\r) and EOF
  // (\x04) must also forward — line-oriented stdin programs (read,
  // sudo, git rebase -i) cannot proceed without a line terminator.
  if (
    forwardActive &&
    !isKeyRelease(data) &&
    (isPrintableInput(data) || data === "\r" || data === "\n" || data === "\x04")
  ) {
    options.onForwardInput?.(data);
    return true;
  }

  if (bashMode && keybindings.matches(data, "tui.editor.cursorUp")) {
    ctx.navigateShellHistory(-1);
    return true;
  }

  if (bashMode && keybindings.matches(data, "tui.editor.cursorDown")) {
    ctx.navigateShellHistory(1);
    return true;
  }

  const editorBoundaryShortcuts =
    options.editorBoundaryShortcuts ?? DEFAULT_EDITOR_BOUNDARY_SHORTCUTS;
  if (
    !isKeyRelease(data) &&
    matchesConfiguredShortcut(data, editorBoundaryShortcuts.start)
  ) {
    ctx.moveCursorToEditorBoundary("start");
    return true;
  }

  if (
    !isKeyRelease(data) &&
    matchesConfiguredShortcut(data, editorBoundaryShortcuts.end)
  ) {
    ctx.moveCursorToEditorBoundary("end");
    return true;
  }

  if (
    (bashMode || oneOffBashCommand) &&
    keybindings.matches(data, "tui.input.tab")
  ) {
    ctx.completeGhostSuggestionOneToken();
    return true;
  }

  if (
    (bashMode || oneOffBashCommand) &&
    keybindings.matches(data, "tui.editor.cursorRight") &&
    ctx.acceptGhostSuggestion()
  ) {
    return true;
  }

  if (
    !bashMode &&
    tryHandlePromptHistoryKey(
      editor,
      data,
      ctx.promptHistoryState,
      ctx.isPromptHistoryRecallPosition,
    )
  ) {
    return true;
  }

  if (
    (bashMode || oneOffBashCommand) &&
    keybindings.matches(data, "tui.input.submit") &&
    !keybindings.matches(data, "tui.input.newLine")
  ) {
    handleBashModeSubmit(editor, options, bashMode, data, ctx.superHandleInput);
    return true;
  }

  ctx.superHandleInput(data);
  return false;
}

export function isGhostRefreshTrigger(
  keybindings: KeybindingsManager,
  data: string,
  pasteInProgress: boolean,
): boolean {
  return (
    pasteInProgress ||
    isPrintableInput(data) ||
    keybindings.matches(data, "tui.editor.deleteCharBackward") ||
    keybindings.matches(data, "tui.editor.deleteCharForward") ||
    keybindings.matches(data, "tui.editor.deleteWordBackward") ||
    keybindings.matches(data, "tui.editor.deleteWordForward") ||
    keybindings.matches(data, "tui.editor.deleteToLineStart") ||
    keybindings.matches(data, "tui.editor.deleteToLineEnd") ||
    keybindings.matches(data, "tui.input.newLine") ||
    keybindings.matches(data, "tui.editor.cursorLeft") ||
    keybindings.matches(data, "tui.editor.cursorRight")
  );
}
