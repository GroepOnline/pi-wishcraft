import type {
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

export interface CustomEditorSubmitDeps {
  captureIdeaFromParsedInput: (
    rt: RuntimeState,
    ctx: any,
    parsed: NonNullable<ReturnType<typeof parseSigilIdeaCapture>>,
  ) => unknown;
  capturePostCompactPrompt: (rt: RuntimeState, ctx: any, prompt: string) => void;
  requestQueueRender: (rt: RuntimeState) => void;
  finishFailedCompaction: (rt: RuntimeState, ctx: any, message: string) => void;
  scheduleDismissWelcome: (rt: RuntimeState, ctx: any) => void;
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

export function tryHandleCustomEditorSubmit(
  editor: BashModeEditor,
  keybindings: any,
  rt: RuntimeState,
  ctx: any,
  data: string,
  originalHandleInput: (input: string) => void,
  deps: CustomEditorSubmitDeps,
): boolean {
  const isSubmit =
    keybindings.matches(data, "tui.input.submit") &&
    !keybindings.matches(data, "tui.input.newLine");
  const isFollowUpSubmit = keybindings.matches(
    data,
    "app.message.followUp",
  );

  if (!rt.bashModeActive && (isSubmit || isFollowUpSubmit)) {
    const sigilCapture = parseSigilIdeaCapture(
      editor.getExpandedText(),
      config.queue.captureSigil,
    );
    if (sigilCapture) {
      try {
        const item = deps.captureIdeaFromParsedInput(rt, ctx, sigilCapture);
        if (item) {
          editor.addToHistory?.(editor.getExpandedText().trim());
          editor.setText("");
          rt.paint.noteText("");
        }
      } catch (error) {
        ctx.ui.notify(
          error instanceof Error ? error.message : String(error),
          "error",
        );
      }
      deps.scheduleDismissWelcome(rt, ctx);
      return true;
    }
  }

  if (
    !rt.powerlineCompacting &&
    !rt.bashModeActive &&
    isSubmit &&
    typeof ctx.compact === "function"
  ) {
    const editorText = editor.getExpandedText().trim();
    const compactQueuedPrompt = parseCompactQueuedPrompt(editorText);
    if (editorText === "/compact" || compactQueuedPrompt) {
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
        onError: (error: Error) => {
          deps.finishFailedCompaction(rt, ctx, error.message);
          ctx.ui.notify(error.message, "error");
        },
      });
      deps.scheduleDismissWelcome(rt, ctx);
      return true;
    }
  }

  if (
    rt.powerlineCompacting &&
    !rt.bashModeActive &&
    (isSubmit || isFollowUpSubmit)
  ) {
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

  return false;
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

    const bc = (s: string) =>
      `${getFgAnsiCode("sep")}${s}${colorEnabled() ? ansi.reset : ""}`;
    const captureDraft =
      !rt.bashModeActive && deps.isSigilIdeaDraft(editor.getExpandedText());
    const promptGlyph = rt.bashModeActive
      ? "$"
      : captureDraft
        ? deps.captureSigilGlyph()
        : ">";
    const promptColor = captureDraft
      ? getFgAnsiCode("queue")
      : colorEnabled()
        ? ansi.getFgAnsi(200, 200, 200)
        : "";
    const prompt = `${promptColor}${promptGlyph}${colorEnabled() ? ansi.reset : ""}`;
    const promptPrefix = ` ${prompt} `;
    const contPrefix = "   ";
    const contentWidth = Math.max(1, width - 3);
    const lines = originalRender(contentWidth);

    if (lines.length === 0) return lines;

    let bottomBorderIndex = lines.length - 1;
    for (let i = lines.length - 1; i >= 1; i--) {
      const stripped = lines[i]?.replace(/\x1b\[[0-9;]*m/g, "") || "";
      if (stripped.length > 0 && /^─{3,}/.test(stripped)) {
        bottomBorderIndex = i;
        break;
      }
    }

    const result: string[] = [];
    result.push(" " + bc("─".repeat(width - 2)));

    for (let i = 1; i < bottomBorderIndex; i++) {
      const prefix = i === 1 ? promptPrefix : contPrefix;
      result.push(`${prefix}${lines[i] || ""}`);
    }

    if (bottomBorderIndex === 1) {
      result.push(`${promptPrefix}${" ".repeat(contentWidth)}`);
    }

    result.push(" " + bc("─".repeat(width - 2)));

    for (let i = bottomBorderIndex + 1; i < lines.length; i++) {
      result.push(lines[i] || "");
    }

    return result;
  };
}

export function installCustomFooter(rt: RuntimeState, ctx: any): void {
  ctx.ui.setFooter(
    (tui: any, _theme: Theme, footerData: ReadonlyFooterDataProvider) => {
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
