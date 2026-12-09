import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

import { BashModeEditor } from "../../../bash-mode/editor.ts";
import { getOneOffBashCommandContext } from "../../../bash-mode/completion.ts";
import {
  restorePromptHistory,
  snapshotPromptHistory,
  trackPromptHistory,
} from "../history/prompt-history.ts";
import {
  captureIdeaFromParsedInput,
  capturePostCompactPrompt,
  isSigilIdeaDraft,
  captureSigilGlyph,
  requestQueueRender,
  finishFailedCompaction,
} from "../queue/queue-integration.ts";
import { installPowerlineWidgets } from "./powerline-widgets.ts";
import {
  installCustomFooter,
  tryHandleCustomEditorSubmit,
  wireEditorAutocomplete,
  wrapEditorRender,
} from "./custom-editor-helpers.ts";
import {
  getPowerlineShortcutAction,
  isStashShortcutInput,
  matchesCtrlSStashInput,
  runPowerlineShortcut,
  stashOrRestoreEditorText,
} from "../shortcuts/shortcuts-router.ts";
import { scheduleDismissWelcome } from "../welcome/welcome-control.ts";
import type { RuntimeState } from "../core/types.ts";
import {
  getShellCwd,
  getShellHistoryEntries,
  getShellPath,
  runShellCommand,
  setBashModeActive,
} from "../commands/bash-mode-actions.ts";

/**
 * Initializes the custom editor, autocomplete providers, footer, and powerline widgets for the runtime.
 *
 * @param pi - Extension API used to execute powerline actions.
 * @param rt - Mutable runtime state used by the editor and its integrations.
 * @param ctx - UI and runtime context used to register editor components and handlers.
 */
export function setupCustomEditor(
  pi: ExtensionAPI,
  rt: RuntimeState,
  ctx: any,
) {
  snapshotPromptHistory(rt.currentEditor);
  if (!rt.enabled) {
    return;
  }

  rt.stashShortcutInputUnsubscribe?.();
  rt.stashShortcutInputUnsubscribe =
    typeof ctx.ui.onTerminalInput === "function"
      ? ctx.ui.onTerminalInput((data: string) => {
          if (!rt.enabled || !ctx.hasUI || rt.tuiRef?.hasOverlay?.()) {
            return undefined;
          }
          if (isStashShortcutInput(data)) {
            stashOrRestoreEditorText(rt, ctx);
            scheduleDismissWelcome(rt, ctx);
            rt.tuiRef?.requestRender();
            return { consume: true };
          }

          const powerlineShortcutAction = getPowerlineShortcutAction(rt, data);
          if (!powerlineShortcutAction) {
            return undefined;
          }

          runPowerlineShortcut(pi, rt, ctx, powerlineShortcutAction);
          scheduleDismissWelcome(rt, ctx);
          rt.tuiRef?.requestRender();
          return { consume: true };
        })
      : null;

  ctx.ui.setWidget("powerline-top", undefined);
  ctx.ui.setWidget("powerline-secondary", undefined);
  ctx.ui.setWidget("powerline-bash-transcript", undefined);
  ctx.ui.setWidget("powerline-status", undefined);
  ctx.ui.setWidget("powerline-queue-preview", undefined);
  ctx.ui.setWidget("powerline-last-prompt", undefined);

  let autocompleteFixed = false;
  let forwardPrivacyNotified = false;
  // Issue #71: forwarded keystrokes echo back via the PTY into the
  // transcript — warn once per run so password-style prompts don't
  // silently persist sensitive input. Reset on submit (next run).
  const previousEditorFactory =
    typeof ctx.ui.getEditorComponent === "function"
      ? ctx.ui.getEditorComponent()
      : undefined;

  const editorFactory = (tui: any, editorTheme: any, keybindings: any) => {
    const previousEditor = previousEditorFactory?.(
      tui,
      editorTheme,
      keybindings,
    );
    const editor = new BashModeEditor(tui, editorTheme, keybindings, {
      keybindings,
      isBashModeActive: () => rt.bashModeActive,
      isShellRunning: () => rt.shellSession?.state.running ?? false,
      onExitBashMode: () => {
        void setBashModeActive(rt, false, ctx);
      },
      onSubmitCommand: (command) => {
        forwardPrivacyNotified = false;
        void runShellCommand(rt, command, ctx);
      },
      editorBoundaryShortcuts: {
        start: rt.resolvedShortcuts.editorStart,
        end: rt.resolvedShortcuts.editorEnd,
      },
      onInterrupt: () => {
        rt.shellSession?.interrupt();
        ctx.ui.notify("Sent interrupt to shell", "info");
      },
      onForwardInput: (data) => {
        if (!forwardPrivacyNotified) {
          forwardPrivacyNotified = true;
          ctx.ui.notify(
            "Forwarding keystrokes to the running command — typed input may echo into the transcript.",
            "info",
          );
        }
        rt.shellSession?.writeStdin?.(data);
      },
      forwardWhileRunning: () => rt.shellSession?.supportsForwardMode() ?? false,
      onNotify: (message, level = "info") => ctx.ui.notify(message, level),
      getHistoryEntries: (prefix) => getShellHistoryEntries(rt, prefix),
      resolveGhostSuggestion: async (text, signal) => {
        const oneOffBash = getOneOffBashCommandContext(text);
        if (oneOffBash) {
          const ghost = await rt.bashCompletionEngine.getGhostSuggestion(
            oneOffBash.command,
            getShellCwd(rt),
            getShellPath(),
            signal,
          );
          return ghost
            ? { ...ghost, value: `${oneOffBash.prefix}${ghost.value}` }
            : null;
        }

        return rt.bashCompletionEngine.getGhostSuggestion(
          text,
          getShellCwd(rt),
          getShellPath(),
          signal,
        );
      },
    });

    const { getInstalledAutocompleteProvider, attachAutocompleteProvider } =
      wireEditorAutocomplete(editor, previousEditor, rt);

    rt.currentEditor = editor;
    trackPromptHistory(editor);
    restorePromptHistory(editor);
    attachAutocompleteProvider();

    const submitDeps = {
      captureIdeaFromParsedInput,
      capturePostCompactPrompt,
      requestQueueRender,
      finishFailedCompaction,
      scheduleDismissWelcome,
    };

    const originalHandleInput = editor.handleInput.bind(editor);
    editor.handleInput = (data: string) => {
      rt.lastEditorInputAt = Date.now();

      if (
        tryHandleCustomEditorSubmit({
          editor,
          keybindings,
          rt,
          ctx,
          data,
          originalHandleInput,
          deps: submitDeps,
        })
      ) {
        return;
      }

      if (isStashShortcutInput(data) || matchesCtrlSStashInput(data)) {
        stashOrRestoreEditorText(rt, ctx);
        scheduleDismissWelcome(rt, ctx);
        return;
      }

      const powerlineShortcutAction = getPowerlineShortcutAction(rt, data);
      if (powerlineShortcutAction) {
        runPowerlineShortcut(pi, rt, ctx, powerlineShortcutAction);
        scheduleDismissWelcome(rt, ctx);
        return;
      }

      if (!autocompleteFixed && !getInstalledAutocompleteProvider()) {
        autocompleteFixed = true;
        snapshotPromptHistory(editor);
        ctx.ui.setEditorComponent(editorFactory);
        rt.currentEditor?.handleInput(data);
        return;
      }

      attachAutocompleteProvider();
      scheduleDismissWelcome(rt, ctx);
      originalHandleInput(data);
      if (!rt.bashModeActive) {
        rt.paint.noteText(editor.getExpandedText());
      }
    };

    wrapEditorRender(editor, rt, {
      isSigilIdeaDraft,
      captureSigilGlyph,
    });

    return editor;
  };

  ctx.ui.setEditorComponent(editorFactory);
  installCustomFooter(rt, ctx);
  installPowerlineWidgets(rt, ctx);
}
