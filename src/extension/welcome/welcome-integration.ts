import { isRecord } from "../../config/primitives.ts";
import {
  WelcomeComponent,
  WelcomeHeader,
  discoverLoadedCounts,
  discoverWhatsNew,
  getRecentSessions,
  hasSeenVersion,
  normalizeWelcomeArt,
  WELCOME_ART_THEMES,
  type WelcomeArtTheme,
} from "../../welcome/index.ts";
import { BOOT_REVEAL_HEARTBEAT_MS, BOOT_REVEAL_MS, bootRevealActive } from "../../welcome/banner.ts";
import { estimateInitialContextTokens } from "../../usage/context.ts";
import { tr } from "../../i18n/index.ts";
import { readSettings } from "../settings/settings-io.ts";
import { migrateVisualSettings } from "../../config/visual-migration.ts";
import { effectiveAppearanceMix, resolveAppearanceMix } from "../../config/appearance.ts";
import type { ResolvedAppearance, WishcraftTokens } from "../../config/types.ts";
import { getMotion } from "../../motion/catalog.ts";
import { config } from "../core/state.ts";
import type { RuntimeState } from "../core/types.ts";
import { getQueueContext } from "../queue/queue-context.ts";
import { pickNextReviewIdea } from "../queue/idea-review.ts";
import { debugLog } from "../core/debug-log.ts";
import { channelAllowed, prefersAsciiGlyphs } from "../../motion/index.ts";
import { hasNerdFonts } from "../../theme/icons.ts";

/**
 * Three next steps for an operator who has never run Wishcraft before.
 * Shown instead of the changelog delta on the very first run: a wall of
 * release notes is the wrong welcome for someone who has not yet learned the
 * two flows that make the tool click.
 */
export function firstRunTips(): string[] {
  return [
    tr("welcome.firstRun.1", "# <idea> — park a thought without interrupting"),
    tr("welcome.firstRun.2", "alt+p — open the Deck: settings, skills, motion"),
    tr("welcome.firstRun.3", "/wishcraft setup — pick language, preset, motion"),
  ];
}

/**
 * Resolve the welcome panel heading + bullets. Always calls
 * `discoverWhatsNew()` so the seen-version state is recorded even when the
 * first-run tips replace the delta — otherwise every session would look
 * like a first run.
 */
export function resolveWelcomePanel(): { title: string; entries: string[] } {
  const firstRun = !hasSeenVersion();
  const discovered = discoverWhatsNew();
  return firstRun
    ? {
        title: tr("welcome.firstRun", "Getting started"),
        entries: firstRunTips(),
      }
    : {
        title: tr("welcome.whatsNew", "What's new"),
        entries: discovered,
      };
}

/**
 * Drive the header's boot reveal: repaint on a heartbeat while the reveal
 * window is open, then stop — a bounded one-shot, zero timers afterwards.
 * The header samples its own elapsed time on every render; this only feeds
 * it repaints while the ramp is running.
 */
function armHeaderRevealTimer(rt: RuntimeState, revealAllowed: boolean): void {
  // A screen reader or `level: off` means no boot reveal at all: the header
  // renders its settled frame instead of being repainted into a ramp the user
  // asked not to see.
  if (!revealAllowed) return;
  const startedAt = Date.now();
  // Prefer the shared motion clock: one scheduler, one cadence policy.
  const scheduler = rt.motionScheduler;
  if (typeof scheduler?.subscribe === "function") {
    scheduler.subscribe({
      id: "welcome-header-reveal",
      channel: "panelIndicator",
      frameMs: BOOT_REVEAL_HEARTBEAT_MS,
      overlay: true,
      maxMs: BOOT_REVEAL_MS,
      onTick() {
        rt.tuiRef?.requestRender();
      },
    });
    return;
  }
  const interval = setInterval(() => {
    if (!bootRevealActive(startedAt, Date.now())) {
      clearInterval(interval);
      return;
    }
    rt.tuiRef?.requestRender();
  }, BOOT_REVEAL_HEARTBEAT_MS);
  if (typeof interval.unref === "function") interval.unref();
}

interface WelcomeArtSettings {
  art: WelcomeArtTheme;
  animate: boolean;
  explicitArt: boolean;
}

/** Read `wishcraft.welcome.{art,animateLantern}` from settings.json. */
function readWelcomeArtSettings(ctx: any): WelcomeArtSettings {
  const settings = migrateVisualSettings(readSettings(ctx.cwd ?? process.cwd())).value;
  const wishcraft = isRecord(settings.wishcraft) ? settings.wishcraft : {};
  const welcome = isRecord(wishcraft.welcome) ? wishcraft.welcome : {};
  return {
    art: normalizeWelcomeArt(welcome.art),
    animate: welcome.animateLantern === true,
    explicitArt: WELCOME_ART_THEMES.some((art) => art === welcome.art),
  };
}

function activeResolvedWelcomeAppearance(): ResolvedAppearance | undefined {
  const mix = effectiveAppearanceMix(config.appearance, config.preset);
  if (Object.keys(mix).length === 0) return undefined;
  return resolveAppearanceMix(mix);
}

function activeWelcomeVisualTokens(): Partial<WishcraftTokens> | undefined {
  return activeResolvedWelcomeAppearance()?.tokens;
}

export function applyWelcomeSpec(
  settings: WelcomeArtSettings,
  appearance: ResolvedAppearance | undefined,
  ambientOverride?: boolean,
): WelcomeArtSettings {
  if (!appearance) return settings;
  let art = settings.art;
  if (appearance.welcome.lantern && !settings.explicitArt) art = "lantern";
  if (!appearance.welcome.lantern && art === "lantern" && !settings.explicitArt) art = "normal";
  return {
    ...settings,
    art,
    animate: ambientOverride ?? (settings.animate || appearance.welcome.ambient),
  };
}

function welcomeArtFrameMs(appearance: ResolvedAppearance | undefined): number {
  const motionId = appearance?.welcome.motionId;
  return motionId ? (getMotion(motionId)?.generator?.intervalMs ?? 160) : 160;
}

export function setupWelcomeHeader(rt: RuntimeState, ctx: any) {
  const modelName = ctx.model?.name || ctx.model?.id || "No model";
  const providerName = ctx.model?.provider || "Unknown";
  const loadedCounts = discoverLoadedCounts();
  const recentSessions = getRecentSessions(3);
  const initialContextTokens = estimateInitialContextTokens(ctx);
  const queueSummary = rt.queueStore.summarize(getQueueContext(ctx), false);
  const queueCount = queueSummary.queueCount + queueSummary.ideaCount;
  const hasStash =
    rt.stashedEditorText !== null || rt.stashedPromptHistory.length > 0;
  const nextIdeaText = pickNextReviewIdea(
    rt.queueStore.activeItems(getQueueContext(ctx)),
  )?.text;
  const panel = resolveWelcomePanel();
  const whatsNew = panel.entries;

  const header = new WelcomeHeader(
    modelName,
    providerName,
    recentSessions,
    loadedCounts,
    initialContextTokens,
    queueCount,
    hasStash,
    whatsNew,
    nextIdeaText,
  );
  const artSettings = applyWelcomeSpec(
    readWelcomeArtSettings(ctx),
    activeResolvedWelcomeAppearance(),
    config.appearance.welcomeAmbient,
  );
  header.setArt(
    artSettings.art,
    artSettings.animate,
    welcomeArtFrameMs(activeResolvedWelcomeAppearance()),
  );
  header.setVisualTokens(activeWelcomeVisualTokens());
  header.setArtAscii(activeResolvedWelcomeAppearance()?.glyphs.mode === "ascii" || prefersAsciiGlyphs(rt.motionPolicy, hasNerdFonts()));
  header.setWhatsNewTitle(panel.title);
  // Mirror the overlay: a blocked panelIndicator channel gets an already
  // elapsed reveal, so the first render is the settled frame. Skipping only
  // the heartbeat here left the art dimmed until some unrelated event asked
  // for another paint.
  const revealAllowed = channelAllowed("panelIndicator", rt.motionPolicy);
  header.armBootReveal(
    revealAllowed ? Date.now() : Date.now() - BOOT_REVEAL_MS,
  );
  rt.welcomeHeaderActive = true;

  ctx.ui.setHeader(() => {
    return {
      render(width: number): string[] {
        return header.render(width);
      },
      invalidate() {
        header.invalidate();
      },
    };
  });
  armHeaderRevealTimer(rt, revealAllowed);
}

export function setupWelcomeOverlay(rt: RuntimeState, ctx: any) {
  const overlaySessionGeneration = rt.sessionGeneration;

  // Small delay to let pi-mono finish initialization. Discovery (directory
  // scans for skills/extensions, recent-session reads) is deliberately done
  // *inside* the timeout: none of it belongs on the session-start critical
  // path, and the overlay is not on screen yet anyway.
  setTimeout(() => {
    if (
      !rt.enabled ||
      rt.welcomeOverlayShouldDismiss ||
      rt.isStreaming ||
      overlaySessionGeneration !== rt.sessionGeneration
    ) {
      rt.welcomeOverlayShouldDismiss = false;
      return;
    }

    const sessionEvents = ctx.sessionManager?.getBranch?.() ?? [];
    const hasActivity = sessionEvents.some((entry: unknown) => {
      if (!isRecord(entry)) return false;
      if (entry.type === "tool_call" || entry.type === "tool_result")
        return true;
      return (
        entry.type === "message" &&
        isRecord(entry.message) &&
        entry.message.role === "assistant"
      );
    });
    if (hasActivity) {
      return;
    }

    const modelName = ctx.model?.name || ctx.model?.id || "No model";
    const providerName = ctx.model?.provider || "Unknown";
    const loadedCounts = discoverLoadedCounts();
    const recentSessions = getRecentSessions(3);
    const initialContextTokens = estimateInitialContextTokens(ctx);
    const queueSummary = rt.queueStore.summarize(getQueueContext(ctx), false);
    const queueCount = queueSummary.queueCount + queueSummary.ideaCount;
    const hasStash =
      rt.stashedEditorText !== null || rt.stashedPromptHistory.length > 0;
    const nextIdeaText = pickNextReviewIdea(
      rt.queueStore.activeItems(getQueueContext(ctx)),
    )?.text;
    const panel = resolveWelcomePanel();
    const whatsNew = panel.entries;

    ctx.ui
      .custom(
        (
          tui: any,
          _theme: any,
          keybindings: any,
          done: (result: void) => void,
        ) => {
          const welcome = new WelcomeComponent(
            modelName,
            providerName,
            recentSessions,
            loadedCounts,
            initialContextTokens,
            queueCount,
            hasStash,
            whatsNew,
            nextIdeaText,
          );
          const resolvedWelcomeAppearance = activeResolvedWelcomeAppearance();
          const artSettings = applyWelcomeSpec(
            readWelcomeArtSettings(ctx),
            resolvedWelcomeAppearance,
            config.appearance.welcomeAmbient,
          );
          const artFrameMs = welcomeArtFrameMs(resolvedWelcomeAppearance);
          // The bounded boot reveal is a state cue and lives on the
          // panelIndicator channel; the lantern is decoration, so it answers
          // to `ambient` — under functional or reduced the reveal still ramps
          // but the lantern stops repainting.
          const welcomeMotion = channelAllowed("panelIndicator", rt.motionPolicy);
          const lanternMotion = channelAllowed("ambient", rt.motionPolicy);
          // Only the lantern has live frames; a static theme with
          // animateLantern set would lease the clock forever while repainting
          // identical art.
          const animateArt =
            artSettings.art === "lantern" &&
            artSettings.animate &&
            lanternMotion;
          welcome.setArt(artSettings.art, animateArt);
          welcome.setArtFrameMs(artFrameMs);
          welcome.setVisualTokens(activeWelcomeVisualTokens());
          welcome.setArtAscii(resolvedWelcomeAppearance?.glyphs.mode === "ascii" || prefersAsciiGlyphs(rt.motionPolicy, hasNerdFonts()));
          welcome.setWhatsNewTitle(panel.title);
          // Motion off: arm the reveal already elapsed, so the overlay paints
          // its settled frame on the first render and never needs a heartbeat.
          welcome.armBootReveal(welcomeMotion ? Date.now() : Date.now() - BOOT_REVEAL_MS);

          let countdown = 30;
          let dismissed = false;
          let interval: ReturnType<typeof setInterval> | null = null;
          let revealTimer: ReturnType<typeof setInterval> | null = null;
          let revealRelease: (() => void) | null = null;

          const stopTimers = () => {
            if (interval) clearInterval(interval);
            if (revealTimer) clearInterval(revealTimer);
            revealRelease?.();
            interval = null;
            revealTimer = null;
            revealRelease = null;
          };

          const dismiss = () => {
            if (dismissed) return;
            dismissed = true;
            stopTimers();
            rt.dismissWelcomeOverlay = null;
            done();
          };

          interval = setInterval(() => {
            if (dismissed || welcome.isTimerPaused()) return;
            countdown--;
            welcome.setCountdown(countdown);
            tui.requestRender();
            if (countdown <= 0) dismiss();
          }, 1000);
          interval.unref?.();

          // The countdown only repaints once a second, which stepped the boot
          // reveal at 1 FPS. Borrow the shared motion clock instead: bounded
          // while the reveal window is open, continuous while the lantern
          // animates, and released the moment the overlay dismisses.
          const revealStartedAt = Date.now();
          const revealClockNeeded = welcomeMotion || animateArt;
          const scheduler = revealClockNeeded ? rt.motionScheduler : null;
          if (revealClockNeeded && typeof scheduler?.subscribe === "function") {
            revealRelease = scheduler.subscribe({
              id: "welcome-reveal",
              channel: animateArt ? "ambient" : "panelIndicator",
              frameMs: Math.min(BOOT_REVEAL_HEARTBEAT_MS, artFrameMs),
              // The overlay covers the rail and the RPC mirror: these frames
              // repaint the screen only.
              overlay: true,
              maxMs: animateArt ? undefined : BOOT_REVEAL_MS,
              onTick() {
                if (dismissed) {
                  revealRelease?.();
                  revealRelease = null;
                  return;
                }
                tui.requestRender();
              },
              onDone() {
                revealRelease = null;
              },
            });
          } else if (revealClockNeeded) {
            revealTimer = setInterval(() => {
              if (dismissed) {
                if (revealTimer) clearInterval(revealTimer);
                revealTimer = null;
                return;
              }
              if (!animateArt && !bootRevealActive(revealStartedAt, Date.now())) {
                if (revealTimer) clearInterval(revealTimer);
                revealTimer = null;
                return;
              }
              tui.requestRender();
            }, BOOT_REVEAL_HEARTBEAT_MS);
            revealTimer.unref?.();
          }

          rt.dismissWelcomeOverlay = dismiss;

          if (rt.welcomeOverlayShouldDismiss) {
            rt.welcomeOverlayShouldDismiss = false;
            dismiss();
          }

          return {
            focused: false,
            invalidate: () => welcome.invalidate(),
            render: (width: number) => welcome.render(width),
            handleInput: (data: string) => {
              // Only non-printable navigation is intercepted; Tab/Shift+Tab
              // switch section, arrows move inside it, Enter (only once the
              // countdown is paused) primes the focused quick-launch row.
              // Every printable key still just dismisses, so typing is never
              // swallowed by the overlay.
              const nextSection = data === "\t";
              const prevSection = data === "\x1b[Z";
              if (nextSection || prevSection) {
                welcome.cycleSection(prevSection ? -1 : 1);
                tui.requestRender();
                return;
              }
              const up = keybindings?.matches?.(data, "tui.select.up") || data === "\x1b[A";
              const down = keybindings?.matches?.(data, "tui.select.down") || data === "\x1b[B";
              if (up || down) {
                welcome.moveFocus(up ? -1 : 1);
                tui.requestRender();
                return;
              }
              const enter =
                keybindings?.matches?.(data, "tui.select.confirm") ||
                data === "\r" ||
                data === "\n";
              if (enter && welcome.isTimerPaused()) {
                const insert = welcome.activate();
                dismiss();
                if (insert) ctx.ui.setEditorText?.(insert);
                return;
              }
              dismiss();
            },
            dispose: () => {
              dismissed = true;
              stopTimers();
            },
          };
        },
        {
          overlay: true,
          overlayOptions: () => ({
            verticalAlign: "center",
            horizontalAlign: "center",
          }),
        },
      )
      .catch((error: unknown) => {
        debugLog("[wishcraft] Welcome overlay failed:", error);
      });
  }, 100);
}
