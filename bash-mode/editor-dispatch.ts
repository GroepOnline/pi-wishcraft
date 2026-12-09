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
  isOpen: boolean;
  /** Trailing prefix of a bracketed-paste delimiter awaiting the next input chunk. */
  markerTail: string;
}

export interface PromptHistoryState {
  draft: string | null;
}

export interface DispatchEditorLike {
  getText(): string;
  setText(text: string): void;
  getExpandedText(): string;
  clearGhostSuggestion(): void;
  refreshGhostSuggestion(): void;
}

export interface EditorDispatchContext {
  editor: DispatchEditorLike;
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

interface DispatchModeFlags {
  isBashMode: boolean;
  isOneOffBashCommand: boolean;
  isForwardActive: boolean;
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
    state.isOpen = false;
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
    state.isOpen = startIndex > endIndex;
  }
  const payload = data
    .replaceAll(BRACKETED_PASTE_START, "")
    .replaceAll(BRACKETED_PASTE_END, "");
  if (payload) onForwardInput?.(payload);
}

function restorePromptHistoryDraft(
  editor: DispatchEditorLike,
  state: PromptHistoryState,
): void {
  if (Reflect.get(editor, "historyIndex") !== -1 || state.draft === null) {
    return;
  }
  const draft = state.draft;
  state.draft = null;
  const setTextInternal = Reflect.get(editor, "setTextInternal");
  if (typeof setTextInternal === "function") {
    setTextInternal.call(editor, draft);
  } else {
    editor.setText(draft);
  }
}

function tryNavigatePromptHistoryUp(
  editor: DispatchEditorLike,
  state: PromptHistoryState,
  isPromptHistoryRecallPosition: () => boolean,
): boolean {
  if (!isPromptHistoryRecallPosition()) return false;
  const navigateHistory = Reflect.get(editor, "navigateHistory");
  if (typeof navigateHistory !== "function") return false;
  if (Reflect.get(editor, "historyIndex") === -1) {
    state.draft = editor.getText();
  }
  navigateHistory.call(editor, -1);
  return true;
}

function tryNavigatePromptHistoryDown(
  editor: DispatchEditorLike,
  state: PromptHistoryState,
): boolean {
  if (!(Number(Reflect.get(editor, "historyIndex")) > -1)) return false;
  const isOnLastVisualLine = Reflect.get(editor, "isOnLastVisualLine");
  if (
    typeof isOnLastVisualLine === "function" &&
    !isOnLastVisualLine.call(editor)
  ) {
    return false;
  }
  const navigateHistory = Reflect.get(editor, "navigateHistory");
  if (typeof navigateHistory !== "function") return false;
  navigateHistory.call(editor, 1);
  restorePromptHistoryDraft(editor, state);
  return true;
}

function tryHandlePromptHistoryKey(
  ctx: EditorDispatchContext,
  data: string,
): boolean {
  if (matchesKey(data, "up")) {
    return tryNavigatePromptHistoryUp(
      ctx.editor,
      ctx.promptHistoryState,
      ctx.isPromptHistoryRecallPosition,
    );
  }
  if (matchesKey(data, "down")) {
    return tryNavigatePromptHistoryDown(ctx.editor, ctx.promptHistoryState);
  }
  return false;
}

function handleBashModeSubmit(
  ctx: EditorDispatchContext,
  isBashMode: boolean,
  data: string,
): void {
  const { editor, options } = ctx;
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
    if (!isBashMode) {
      ctx.superHandleInput(data);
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

function handleCommandUndo(ctx: EditorDispatchContext): boolean {
  const undo = Reflect.get(ctx.editor, "undo");
  if (typeof undo === "function") {
    undo.call(ctx.editor);
  }
  resetShellHistoryBrowse(ctx.editor);
  if (ctx.isShellCompletionContext()) {
    ctx.scheduleGhostUpdate();
  } else {
    ctx.editor.clearGhostSuggestion();
  }
  return true;
}

function isForwardableKeystroke(data: string): boolean {
  return (
    !isKeyRelease(data) &&
    (isPrintableInput(data) || data === "\r" || data === "\n" || data === "\x04")
  );
}

function tryHandleBashSessionControl(
  ctx: EditorDispatchContext,
  data: string,
  flags: DispatchModeFlags,
): boolean {
  const { keybindings, options } = ctx;
  if (flags.isBashMode && keybindings.matches(data, "app.interrupt")) {
    options.onExitBashMode();
    return true;
  }

  if (
    flags.isBashMode &&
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
  if (flags.isForwardActive && isForwardableKeystroke(data)) {
    options.onForwardInput?.(data);
    return true;
  }

  return false;
}

function tryHandleEditorNavigation(
  ctx: EditorDispatchContext,
  data: string,
  isBashMode: boolean,
): boolean {
  const { keybindings, options } = ctx;
  if (isBashMode && keybindings.matches(data, "tui.editor.cursorUp")) {
    ctx.navigateShellHistory(-1);
    return true;
  }

  if (isBashMode && keybindings.matches(data, "tui.editor.cursorDown")) {
    ctx.navigateShellHistory(1);
    return true;
  }

  if (isKeyRelease(data)) return false;

  const editorBoundaryShortcuts =
    options.editorBoundaryShortcuts ?? DEFAULT_EDITOR_BOUNDARY_SHORTCUTS;
  if (matchesConfiguredShortcut(data, editorBoundaryShortcuts.start)) {
    ctx.moveCursorToEditorBoundary("start");
    return true;
  }

  if (matchesConfiguredShortcut(data, editorBoundaryShortcuts.end)) {
    ctx.moveCursorToEditorBoundary("end");
    return true;
  }

  return false;
}

function tryHandleGhostAndSubmit(
  ctx: EditorDispatchContext,
  data: string,
  flags: DispatchModeFlags,
): boolean {
  const { keybindings } = ctx;
  const isShellLike = flags.isBashMode || flags.isOneOffBashCommand;

  if (isShellLike && keybindings.matches(data, "tui.input.tab")) {
    ctx.completeGhostSuggestionOneToken();
    return true;
  }

  if (
    isShellLike &&
    keybindings.matches(data, "tui.editor.cursorRight") &&
    ctx.acceptGhostSuggestion()
  ) {
    return true;
  }

  if (!flags.isBashMode && tryHandlePromptHistoryKey(ctx, data)) {
    return true;
  }

  if (
    isShellLike &&
    keybindings.matches(data, "tui.input.submit") &&
    !keybindings.matches(data, "tui.input.newLine")
  ) {
    handleBashModeSubmit(ctx, flags.isBashMode, data);
    return true;
  }

  return false;
}

export function dispatchNonPasteInput(
  ctx: EditorDispatchContext,
  data: string,
  forwardActive: boolean,
): boolean {
  const isBashMode = ctx.options.isBashModeActive();
  const flags: DispatchModeFlags = {
    isBashMode,
    isOneOffBashCommand: !isBashMode && ctx.isOneOffBashCommandContext(),
    isForwardActive: forwardActive,
  };

  if (isCommandUndoShortcut(data)) {
    return handleCommandUndo(ctx);
  }
  if (tryHandleBashSessionControl(ctx, data, flags)) {
    return true;
  }
  if (tryHandleEditorNavigation(ctx, data, isBashMode)) {
    return true;
  }
  if (tryHandleGhostAndSubmit(ctx, data, flags)) {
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
