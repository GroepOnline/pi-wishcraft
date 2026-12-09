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
  type ForwardPasteState,
  type PromptHistoryState,
} from "./editor-dispatch.ts";
import type {
  BashModeEditorOptions,
  GhostSuggestion,
} from "./types.ts";
import { debugLog } from "./debug-log.ts";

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
    open: false,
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
    // v2 forward-mode gate, shared by the paste branch (issue #72) and the
    // per-keystroke forward further down: while a command runs, input
    // belongs to the child stdin, never to the editor buffer behind it.
    const forwardActive =
      this.optionsRef.isBashModeActive() &&
      this.optionsRef.isShellRunning() &&
      (this.optionsRef.forwardWhileRunning?.() ?? false) &&
      this.optionsRef.onForwardInput != null;
    const forwardPasteState = (this.forwardPasteState ??= {
      open: false,
      markerTail: "",
    });
    const promptHistoryState = (this.promptHistoryState ??= { draft: null });
    const prepared = prepareForwardInput(
      forwardPasteState,
      forwardActive,
      data,
    );
    if (prepared === null) return;
    data = prepared;

    const droppedPathText = droppedPathTextFromInput(data);
    if (droppedPathText !== null) {
      this.insertTextAtCursor(droppedPathText);
      resetShellHistoryBrowse(this);
      if (this.isShellCompletionContext()) {
        this.scheduleGhostUpdate();
      } else {
        this.clearGhostSuggestion();
      }
      return;
    }

    const pasteInProgress =
      data.includes(BRACKETED_PASTE_START) ||
      data.includes(BRACKETED_PASTE_END) ||
      Reflect.get(this, "isInPaste") === true ||
      (forwardActive && forwardPasteState.open);
    if (pasteInProgress) {
      if (forwardActive) {
        forwardBracketedPaste(
          forwardPasteState,
          data,
          this.optionsRef.onForwardInput,
        );
        return;
      }
      super.handleInput(data);
      if (Reflect.get(this, "isInPaste") === true) {
        return;
      }
    } else if (
      dispatchNonPasteInput(
        {
          editor: this,
          keybindings: this.keybindingsRef,
          options: this.optionsRef,
          promptHistoryState,
          isShellCompletionContext: () => this.isShellCompletionContext(),
          isOneOffBashCommandContext: () => this.isOneOffBashCommandContext(),
          isPromptHistoryRecallPosition: () =>
            this.isPromptHistoryRecallPosition(),
          navigateShellHistory: (direction) =>
            this.navigateShellHistory(direction),
          moveCursorToEditorBoundary: (position) =>
            this.moveCursorToEditorBoundary(position),
          completeGhostSuggestionOneToken: () =>
            this.completeGhostSuggestionOneToken(),
          acceptGhostSuggestion: () => this.acceptGhostSuggestion(),
          scheduleGhostUpdate: () => this.scheduleGhostUpdate(),
          superHandleInput: (input) => super.handleInput(input),
        },
        data,
        forwardActive,
      )
    ) {
      return;
    }

    if (!this.isShellCompletionContext()) {
      resetShellHistoryBrowse(this);
      this.clearGhostSuggestion();
      return;
    }

    if (isGhostRefreshTrigger(this.keybindingsRef, data, pasteInProgress)) {
      resetShellHistoryBrowse(this);
      this.scheduleGhostUpdate();
    }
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
