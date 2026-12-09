import type {
  ExtensionContext,
  ReadonlyFooterDataProvider,
  Theme,
} from "@earendil-works/pi-coding-agent";
import type { AutocompleteProvider } from "@earendil-works/pi-tui";

import type { BashModeEditor } from "../../../bash-mode/editor.ts";
import {
  BashAutocompleteProvider,
  ModeAwareAutocompleteProvider,
  OneOffBashAutocompleteProvider,
} from "../../../bash-mode/completion-providers.ts";
import {
  parseCompactQueuedPrompt,
  parseSigilIdeaCapture,
} from "../../../queue/store.ts";
import {
  getEditorAutocompleteProvider,
  passAutocompleteProviderThroughPreviousEditor,
} from "../../editor/autocomplete-chain.ts";
import { subscribeGitUpdates } from "../../git/status.ts";
import { subscribePortsUpdates } from "../../segments/ports.ts";
import { subscribeCustomSegmentUpdates } from "../../segments/custom.ts";
import { ansi, colorEnabled, getFgAnsiCode } from "../../theme/colors.ts";
import {
  installFooterStatusRepaintHook,
  requestStatusRender,
} from "../core/segment-context.ts";
import { config } from "../core/state.ts";
import type { RuntimeState } from "../core/types.ts";

export interface CustomEditorKeybindings {
  matches(data: string, action: string): boolean;
}

export type CustomEditorContext = ExtensionContext;

export interface CustomEditorSubmitDeps {
  captureIdeaFromParsedInput: (
    rt: RuntimeState,
    ctx: CustomEditorContext,
    parsed: NonNullable<ReturnType<typeof parseSigilIdeaCapture>>,
  ) => unknown;
  capturePostCompactPrompt: (
    rt: RuntimeState,
    ctx: CustomEditorContext,
    prompt: string,
  ) => void;
  requestQueueRender: (rt: RuntimeState) => void;
  finishFailedCompaction: (
    rt: RuntimeState,
    ctx: CustomEditorContext,
    message: string,
  ) => void;
  scheduleDismissWelcome: (rt: RuntimeState, ctx: CustomEditorContext) => void;
}

export interface CustomEditorSubmitRequest {
  editor: BashModeEditor;
  keybindings: CustomEditorKeybindings;
  rt: RuntimeState;
  ctx: CustomEditorContext;
  data: string;
  originalHandleInput: (input: string) => void;
  deps: CustomEditorSubmitDeps;
}

export interface CustomEditorRenderDeps {
  isSigilIdeaDraft: (text: string) => boolean;
  captureSigilGlyph: () => string;
}

export function wireEditorAutocomplete(
  editor: BashModeEditor,
  previousEditor: unknown,
  rt: RuntimeState,
): {
  getInstalledAutocompleteProvider: () => AutocompleteProvider | undefined;
  attachAutocompleteProvider: () => boolean;
} {
  let installingPowerlineAutocompleteProvider = false;
  const originalSetAutocompleteProvider =
    editor.setAutocompleteProvider.bind(editor);

  const getInstalledAutocompleteProvider = ():
    AutocompleteProvider | undefined => {
    return (
      getEditorAutocompleteProvider(editor) ??
      getEditorAutocompleteProvider(previousEditor)
    );
  };

  const attachAutocompleteProvider = (): boolean => {
    if (editor.hasWrappedProvider()) return true;
    const defaultProvider = getInstalledAutocompleteProvider();
    if (!defaultProvider) return false;

    const bashProvider = new BashAutocompleteProvider();
    const oneOffBashProvider = new OneOffBashAutocompleteProvider();
    installingPowerlineAutocompleteProvider = true;
    try {
      editor.installAutocompleteProvider(
        new ModeAwareAutocompleteProvider(
          defaultProvider,
          bashProvider,
          oneOffBashProvider,
          () => rt.bashModeActive,
        ),
      );
    } finally {
      installingPowerlineAutocompleteProvider = false;
    }
    return true;
  };

  editor.setAutocompleteProvider = (provider: AutocompleteProvider) => {
    if (installingPowerlineAutocompleteProvider) {
      originalSetAutocompleteProvider(provider);
      return;
    }

    originalSetAutocompleteProvider(
      passAutocompleteProviderThroughPreviousEditor(provider, previousEditor),
    );
    attachAutocompleteProvider();
  };

  return { getInstalledAutocompleteProvider, attachAutocompleteProvider };
}

function tryHandleSigilIdeaSubmit(req: CustomEditorSubmitRequest): boolean {
  const { editor, rt, ctx, deps } = req;
  const sigilCapture = parseSigilIdeaCapture(
    editor.getExpandedText(),
    config.queue.captureSigil,
  );
  if (!sigilCapture) return false;

  try {
    const item = deps.captureIdeaFromParsedInput(rt, ctx, sigilCapture);
    if (item) {
      editor.addToHistory?.(editor.getExpandedText().trim());
      editor.setText("");
      rt.paint.noteText("");
    }
  } catch {
    ctx.ui.notify("Failed to capture idea.", "error");
  }
  deps.scheduleDismissWelcome(rt, ctx);
  return true;
}

function tryHandleCompactStartSubmit(req: CustomEditorSubmitRequest): boolean {
  const { editor, rt, ctx, deps } = req;
  if (rt.powerlineCompacting || typeof ctx.compact !== "function") {
    return false;
  }

  const editorText = editor.getExpandedText().trim();
  const compactQueuedPrompt = parseCompactQueuedPrompt(editorText);
  if (editorText !== "/compact" && !compactQueuedPrompt) {
    return false;
  }

  editor.addToHistory?.(editorText);
  editor.setText("");
  rt.paint.noteText("");
  if (compactQueuedPrompt) {
    deps.capturePostCompactPrompt(rt, ctx, compactQueuedPrompt);
  }
  rt.powerlineCompacting = true;
  rt.deliverAfterRetrySettles = false;
  deps.requestQueueRender(rt);
  ctx.compact({
    onError: () => {
      const safeMessage = "Compaction failed.";
      deps.finishFailedCompaction(rt, ctx, safeMessage);
      ctx.ui.notify(safeMessage, "error");
    },
  });
  deps.scheduleDismissWelcome(rt, ctx);
  return true;
}

function tryHandleCompactingSubmit(req: CustomEditorSubmitRequest): boolean {
  const { editor, rt, ctx, data, originalHandleInput, deps } = req;
  if (!rt.powerlineCompacting) return false;

  const text = editor.getExpandedText().trim();
  if (!text) return true;
  if (text.startsWith("/")) {
    originalHandleInput(data);
    return true;
  }
  editor.addToHistory?.(text);
  editor.setText("");
  rt.paint.noteText("");
  deps.capturePostCompactPrompt(rt, ctx, text);
  deps.scheduleDismissWelcome(rt, ctx);
  return true;
}

export function tryHandleCustomEditorSubmit(
  req: CustomEditorSubmitRequest,
): boolean {
  if (req.rt.bashModeActive) return false;

  const isSubmit =
    req.keybindings.matches(req.data, "tui.input.submit") &&
    !req.keybindings.matches(req.data, "tui.input.newLine");
  const isFollowUpSubmit = req.keybindings.matches(
    req.data,
    "app.message.followUp",
  );
  if (!isSubmit && !isFollowUpSubmit) return false;

  if (tryHandleSigilIdeaSubmit(req)) return true;
  if (isSubmit && tryHandleCompactStartSubmit(req)) return true;
  return tryHandleCompactingSubmit(req);
}

function formatBorderLine(width: number): string {
  const reset = colorEnabled() ? ansi.reset : "";
  return ` ${getFgAnsiCode("sep")}${"─".repeat(width - 2)}${reset}`;
}

function buildEditorPromptPrefix(
  editor: BashModeEditor,
  rt: RuntimeState,
  deps: CustomEditorRenderDeps,
): string {
  const isCaptureDraft =
    !rt.bashModeActive && deps.isSigilIdeaDraft(editor.getExpandedText());
  const promptGlyph = rt.bashModeActive
    ? "$"
    : isCaptureDraft
      ? deps.captureSigilGlyph()
      : ">";
  const promptColor = isCaptureDraft
    ? getFgAnsiCode("queue")
    : colorEnabled()
      ? ansi.getFgAnsi(200, 200, 200)
      : "";
  const reset = colorEnabled() ? ansi.reset : "";
  return ` ${promptColor}${promptGlyph}${reset} `;
}

function findBottomBorderIndex(lines: string[]): number {
  for (let i = lines.length - 1; i >= 1; i--) {
    const stripped = lines[i]?.replace(/\x1b\[[0-9;]*m/g, "") || "";
    if (stripped.length > 0 && /^─{3,}/.test(stripped)) {
      return i;
    }
  }
  return lines.length - 1;
}

function decorateRenderedEditorLines(
  lines: string[],
  width: number,
  promptPrefix: string,
): string[] {
  const contPrefix = "   ";
  const contentWidth = Math.max(1, width - 3);
  const bottomBorderIndex = findBottomBorderIndex(lines);
  const border = formatBorderLine(width);
  const result: string[] = [border];

  for (let i = 1; i < bottomBorderIndex; i++) {
    const prefix = i === 1 ? promptPrefix : contPrefix;
    result.push(`${prefix}${lines[i] || ""}`);
  }

  if (bottomBorderIndex === 1) {
    result.push(`${promptPrefix}${" ".repeat(contentWidth)}`);
  }

  result.push(border);

  for (let i = bottomBorderIndex + 1; i < lines.length; i++) {
    result.push(lines[i] || "");
  }

  return result;
}

export function wrapEditorRender(
  editor: BashModeEditor,
  rt: RuntimeState,
  deps: CustomEditorRenderDeps,
): void {
  const originalRender = editor.render.bind(editor);
  editor.render = (width: number): string[] => {
    if (width < 10) {
      return originalRender(width);
    }

    const lines = originalRender(Math.max(1, width - 3));
    if (lines.length === 0) return lines;

    const promptPrefix = buildEditorPromptPrefix(editor, rt, deps);
    return decorateRenderedEditorLines(lines, width, promptPrefix);
  };
}

export function installCustomFooter(
  rt: RuntimeState,
  ctx: CustomEditorContext,
): void {
  ctx.ui.setFooter(
    (tui: unknown, _theme: Theme, footerData: ReadonlyFooterDataProvider) => {
      rt.footerDataRef = footerData;
      rt.tuiRef = tui;
      installFooterStatusRepaintHook(rt, footerData);
      const unsub = footerData.onBranchChange(() => requestStatusRender(rt));
      const unsubGitUpdates = subscribeGitUpdates(() =>
        requestStatusRender(rt),
      );
      // The open_ports segment reads the shared ports cache, so the value it
      // renders lands asynchronously. Re-render when a probe completes —
      // otherwise the rail would sit on `? tcp` until the next keystroke.
      const unsubPortsUpdates = subscribePortsUpdates(() =>
        requestStatusRender(rt),
      );
      // User-defined command segments run asynchronously too; repaint when
      // their output lands.
      const unsubCustomUpdates = subscribeCustomSegmentUpdates(() =>
        requestStatusRender(rt),
      );

      return {
        dispose() {
          unsub();
          unsubGitUpdates();
          unsubPortsUpdates();
          unsubCustomUpdates();
          rt.restoreFooterStatusRepaintHook?.();
          rt.restoreFooterStatusRepaintHook = null;
        },
        invalidate() {
          requestStatusRender(rt);
        },
        render(): string[] {
          return [""];
        },
      };
    },
  );
}
