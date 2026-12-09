import {
  CustomEditor,
  type KeybindingsManager,
} from "@earendil-works/pi-coding-agent";
import type { AutocompleteProvider } from "@earendil-works/pi-tui";
import { getOneOffBashCommandContext } from "./completion.ts";
import {
  droppedPathTextFromInput,
  moveCursorToEditorBoundary as moveCursorToEditorBoundaryImpl,
  resetShellHistoryBrowse,
} from "./editor-input.ts";
import {
  acceptGhostSuggestion as acceptGhostSuggestionImpl,
  completeGhostSuggestionOneToken as completeGhostSuggestionOneTokenImpl,
  overlayGhostSuggestion,
} from "./editor-ghost.ts";
import {
  isPromptHistoryRecallPosition as isPromptHistoryRecallPositionImpl,
  navigateShellHistory as navigateShellHistoryImpl,
} from "./editor-history.ts";
import {
  BRACKETED_PASTE_END,
  BRACKETED_PASTE_START,
  dispatchNonPasteInput,
  forwardBracketedPaste,
  isGhostRefreshTrigger,
  prepareForwardInput,
  type EditorDispatchContext,
  type ForwardPasteState,
  type PromptHistoryState,
} from "./editor-dispatch.ts";
import type {
  BashModeEditorOptions,
  GhostSuggestion,
} from "./types.ts";
import { debugLog } from "./debug-log.ts";

function isForwardModeActive(options: BashModeEditorOptions): boolean {
  // v2 forward-mode gate, shared by the paste branch (issue #72) and the
  // per-keystroke forward further down: while a command runs, input
  // belongs to the child stdin, never to the editor buffer behind it.
  return (
    options.isBashModeActive() &&
    options.isShellRunning() &&
    (options.forwardWhileRunning?.() ?? false) &&
    options.onForwardInput != null
  );
}

function isPasteChunk(
  editor: object,
  data: string,
  forwardActive: boolean,
  forwardPasteState: ForwardPasteState,
): boolean {
  return (
    data.includes(BRACKETED_PASTE_START) ||
    data.includes(BRACKETED_PASTE_END) ||
    Reflect.get(editor, "isInPaste") === true ||
    (forwardActive && forwardPasteState.isOpen)
  );
}

function tryHandleDroppedPathInput(
  editor: BashModeEditor,
  data: string,
  isShellCompletionContext: () => boolean,
  scheduleGhostUpdate: () => void,
): boolean {
  const droppedPathText = droppedPathTextFromInput(data);
  if (droppedPathText === null) return false;
  editor.insertTextAtCursor(droppedPathText);
  resetShellHistoryBrowse(editor);
  if (isShellCompletionContext()) {
    scheduleGhostUpdate();
  } else {
    editor.clearGhostSuggestion();
  }
  return true;
}

function handlePasteChunkInput(params: {
  editor: object;
  data: string;
  isForwardActive: boolean;
  forwardPasteState: ForwardPasteState;
  onForwardInput: ((payload: string) => void) | undefined;
  superHandleInput: (input: string) => void;
}): boolean {
  if (params.isForwardActive) {
    forwardBracketedPaste(
      params.forwardPasteState,
      params.data,
      params.onForwardInput,
    );
    return true;
  }
  params.superHandleInput(params.data);
  return Reflect.get(params.editor, "isInPaste") === true;
}

function syncGhostAfterInput(params: {
  editor: BashModeEditor;
  keybindings: KeybindingsManager;
  data: string;
  isPasteInProgress: boolean;
  isShellCompletionContext: () => boolean;
  scheduleGhostUpdate: () => void;
}): void {
  if (!params.isShellCompletionContext()) {
    resetShellHistoryBrowse(params.editor);
    params.editor.clearGhostSuggestion();
    return;
  }

  if (
    isGhostRefreshTrigger(params.keybindings, params.data, params.isPasteInProgress)
  ) {
    resetShellHistoryBrowse(params.editor);
    params.scheduleGhostUpdate();
  }
}

export class BashModeEditor extends CustomEditor {
  private readonly keybindingsRef: KeybindingsManager;
  private readonly optionsRef: BashModeEditorOptions;
  private wrappedProviderInstalled = false;
  private shellHistoryIndex = -1;
  private shellHistoryItems: string[] = [];
  private shellHistoryDraft = "";
  private promptHistoryState: PromptHistoryState = { draft: null };
  private ghost: GhostSuggestion | null = null;
  private ghostAbort: AbortController | null = null;
  private ghostToken = 0;
  private ghostSchedule: ReturnType<typeof setTimeout> | null = null;
  private forwardPasteState: ForwardPasteState = {
    isOpen: false,
    markerTail: "",
  };

  constructor(
    tui: any,
    theme: any,
    keybindings: KeybindingsManager,
    options: BashModeEditorOptions,
  ) {
    super(tui, theme, keybindings);
    this.keybindingsRef = keybindings;
    this.optionsRef = options;
  }

  setAutocompleteProvider(provider: AutocompleteProvider): void {
    super.setAutocompleteProvider(provider);
    this.wrappedProviderInstalled = false;
  }

  installAutocompleteProvider(provider: AutocompleteProvider): void {
    this.setAutocompleteProvider(provider);
    this.wrappedProviderInstalled = true;
  }

  hasWrappedProvider(): boolean {
    return this.wrappedProviderInstalled;
  }

  getGhostSuggestion(): GhostSuggestion | null {
    return this.isShellCompletionContext() ? this.ghost : null;
  }

  refreshGhostSuggestion(): void {
    this.scheduleGhostUpdate();
  }

  /** Resolve a ghost immediately for callers that need a settled refresh. */
  async refreshGhostSuggestionNow(): Promise<void> {
    const text = this.getExpandedText();
    const currentToken = ++this.ghostToken;
    this.ghostAbort?.abort();
    this.ghostSchedule = null;

    const controller = new AbortController();
    this.ghostAbort = controller;
    const ghost = await this.optionsRef.resolveGhostSuggestion(
      text,
      controller.signal,
    );
    if (controller.signal.aborted || currentToken !== this.ghostToken) return;
    this.ghost = ghost;
    this.tui.requestRender();
  }

  clearGhostSuggestion(): void {
    this.ghostAbort?.abort();
    this.ghostAbort = null;
    if (this.ghostSchedule) clearTimeout(this.ghostSchedule);
    this.ghostSchedule = null;
    this.ghost = null;
  }

  dismissBashModeUi(): void {
    resetShellHistoryBrowse(this);
    this.clearGhostSuggestion();

    const cancelAutocomplete = Reflect.get(this, "cancelAutocomplete");
    if (typeof cancelAutocomplete === "function") {
      cancelAutocomplete.call(this);
    }
    this.tui.requestRender();
  }

  handleInput(data: string): void {
    const forwardActive = isForwardModeActive(this.optionsRef);
    const forwardPasteState = (this.forwardPasteState ??= {
      isOpen: false,
      markerTail: "",
    });
    const promptHistoryState = (this.promptHistoryState ??= { draft: null });
    const prepared = prepareForwardInput(
      forwardPasteState,
      forwardActive,
      data,
    );
    if (prepared === null) return;

    if (
      tryHandleDroppedPathInput(
        this,
        prepared,
        () => this.isShellCompletionContext(),
        () => this.scheduleGhostUpdate(),
      )
    ) {
      return;
    }

    const pasteInProgress = isPasteChunk(
      this,
      prepared,
      forwardActive,
      forwardPasteState,
    );
    const dispatchCtx: EditorDispatchContext = {
      editor: this,
      keybindings: this.keybindingsRef,
      options: this.optionsRef,
      promptHistoryState,
      isShellCompletionContext: () => this.isShellCompletionContext(),
      isOneOffBashCommandContext: () => this.isOneOffBashCommandContext(),
      isPromptHistoryRecallPosition: () => this.isPromptHistoryRecallPosition(),
      navigateShellHistory: (direction) => this.navigateShellHistory(direction),
      moveCursorToEditorBoundary: (position) =>
        this.moveCursorToEditorBoundary(position),
      completeGhostSuggestionOneToken: () =>
        this.completeGhostSuggestionOneToken(),
      acceptGhostSuggestion: () => this.acceptGhostSuggestion(),
      scheduleGhostUpdate: () => this.scheduleGhostUpdate(),
      superHandleInput: (input) => super.handleInput(input),
    };

    if (pasteInProgress) {
      if (
        handlePasteChunkInput({
          editor: this,
          data: prepared,
          isForwardActive: forwardActive,
          forwardPasteState,
          onForwardInput: this.optionsRef.onForwardInput,
          superHandleInput: (input) => super.handleInput(input),
        })
      ) {
        return;
      }
    } else if (dispatchNonPasteInput(dispatchCtx, prepared, forwardActive)) {
      return;
    }

    syncGhostAfterInput({
      editor: this,
      keybindings: this.keybindingsRef,
      data: prepared,
      isPasteInProgress: pasteInProgress,
      isShellCompletionContext: () => this.isShellCompletionContext(),
      scheduleGhostUpdate: () => this.scheduleGhostUpdate(),
    });
  }

  render(width: number): string[] {
    const lines = super.render(width);
    if (!this.isShellCompletionContext()) return lines;
    if (!this.ghost) return lines;

    return (
      overlayGhostSuggestion(
        lines,
        width,
        this.getText(),
        this.ghost,
        this.getCursor(),
      ) ?? lines
    );
  }

  private isShellCompletionContext(): boolean {
    return (
      this.optionsRef.isBashModeActive() || this.isOneOffBashCommandContext()
    );
  }

  private isOneOffBashCommandContext(): boolean {
    return getOneOffBashCommandContext(this.getExpandedText()) !== null;
  }

  private moveCursorToEditorBoundary(position: "start" | "end"): void {
    moveCursorToEditorBoundaryImpl(this, position);
  }

  private acceptGhostSuggestion(): boolean {
    return acceptGhostSuggestionImpl(this);
  }

  private completeGhostSuggestionOneToken(): boolean {
    return completeGhostSuggestionOneTokenImpl(this);
  }

  private isPromptHistoryRecallPosition(): boolean {
    return isPromptHistoryRecallPositionImpl(this);
  }

  private navigateShellHistory(direction: -1 | 1): void {
    navigateShellHistoryImpl(this, direction);
  }

  private scheduleGhostUpdate(): void {
    const text = this.getExpandedText();
    const currentToken = ++this.ghostToken;
    this.ghostAbort?.abort();
    if (this.ghostSchedule) clearTimeout(this.ghostSchedule);
    this.ghostSchedule = null;

    const controller = new AbortController();
    this.ghostAbort = controller;
    // Start immediately so editor actions have deterministic refresh semantics.
    // The abort signal and token still discard stale results when typing races
    // with an in-flight history/filesystem lookup.
    this.optionsRef
      .resolveGhostSuggestion(text, controller.signal)
      .then((ghost) => {
        if (controller.signal.aborted || currentToken !== this.ghostToken) {
          return;
        }
        this.ghost = ghost;
        this.tui.requestRender();
      })
      .catch((error) => {
        if (
          controller.signal.aborted ||
          (error instanceof Error && error.message === "aborted")
        ) {
          return;
        }
        debugLog("[wishcraft] Failed to resolve bash ghost suggestion:", error);
      });
  }
}
