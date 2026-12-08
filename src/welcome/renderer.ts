import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { ansi, colorEnabled, fgOnly, getFgAnsiCode, ansiForColorValue } from "../theme/colors.ts";
import type { TokenRole, WishcraftTokens } from "../config/types.ts";
import { tr } from "../i18n/index.ts";
import { resolveGlyphSet } from "../render/glyph-contract.ts";
import { fitToWidth, getBoxLayout } from "./layout.ts";
import type { WelcomeData, WelcomeWidget, WidgetRenderContext } from "./types.ts";
import { DEFAULT_WELCOME_ART, renderWelcomeArt } from "./welcome-art.ts";

import { QueueWidget } from "./widgets/queue-widget.ts";
import { SessionsWidget } from "./widgets/sessions-widget.ts";
import { ShortcutsWidget } from "./widgets/shortcuts-widget.ts";
import { SystemWidget } from "./widgets/system-widget.ts";
import { WhatsNewWidget } from "./widgets/whats-new-widget.ts";

function bold(text: string): string {
  return `\x1b[1m${text}\x1b[22m`;
}

export function dim(text: string): string {
  return getFgAnsiCode("sep") + text + (colorEnabled() ? ansi.reset : "");
}

const WELCOME_COLOR_TOKENS: Record<string, TokenRole> = {
  accent: "accent",
  model: "primary",
  path: "secondary",
  gitClean: "success",
};

function paintToken(
  role: TokenRole,
  tokens: Partial<WishcraftTokens> | undefined,
  text: string,
  fallback: (value: string) => string,
): string {
  const value = tokens?.[role];
  if (!value) return fallback(text);
  const code = ansiForColorValue(value);
  return code ? `${code}${text}\x1b[39m` : fallback(text);
}

function tokenDim(tokens: Partial<WishcraftTokens> | undefined, text: string): string {
  return paintToken("textMuted", tokens, text, dim);
}

function legacyWelcomeColor(semantic: string, text: string): string {
  switch (semantic) {
    case "accent": return fgOnly("accent", text);
    case "model": return fgOnly("model", text);
    case "path": return fgOnly("path", text);
    case "gitClean": return fgOnly("gitClean", text);
    default: return text;
  }
}

function tokenColor(
  tokens: Partial<WishcraftTokens> | undefined,
  semantic: string,
  text: string,
): string {
  const role = WELCOME_COLOR_TOKENS[semantic];
  if (!role) return legacyWelcomeColor(semantic, text);
  return paintToken(role, tokens, text, (value) => legacyWelcomeColor(semantic, value));
}

function buildLeftColumn(ctx: WidgetRenderContext, artOverride?: string[]): string[] {
  const art = artOverride ?? renderWelcomeArt(ctx.data.art ?? DEFAULT_WELCOME_ART, ctx.width, {
    now: ctx.data.artNow ?? Date.now(),
    animate: ctx.data.animateArt,
    tokens: ctx.data.visualTokens,
    frameMs: ctx.data.artFrameMs,
    ascii: ctx.data.ascii,
  });

  return [...art, "", ...SystemWidget.render(ctx)];
}

function separatorLine(ctx: WidgetRenderContext): string {
  const horizontal = resolveGlyphSet(ctx.data.ascii === true).frame.horizontal;
  return ` ${ctx.dim(horizontal.repeat(Math.max(1, ctx.width - 2)))}`;
}

function buildRightColumn(
  ctx: WidgetRenderContext,
  widgets: WelcomeWidget[]
): string[] {
  const separator = separatorLine(ctx);
  const lines: string[] = [];

  lines.push(
    ` ${ctx.bold(ctx.color("model", tr("welcome.signals", "Signals")))}`,
  );
  lines.push(
    ` ${ctx.dim(ctx.data.ascii === true ? tr("welcome.tagline", "Tab to browse · type to start").replaceAll("·", ".") : tr("welcome.tagline", "Tab to browse · type to start"))}`,
  );
  lines.push(separator);

  const renderedWidgets: string[][] = [];
  for (const widget of widgets) {
    const wLines = widget.render(ctx);
    if (wLines.length > 0) {
      renderedWidgets.push(wLines);
    }
  }

  for (let i = 0; i < renderedWidgets.length; i++) {
    lines.push(...renderedWidgets[i]);
    if (i < renderedWidgets.length - 1) {
      lines.push(separator);
    }
  }

  return lines;
}

export function renderWelcomeBox(
  data: WelcomeData,
  termWidth: number,
  bottomLine: string,
  /** Reveal frames: replaces the left-column art block when provided. */
  artOverride?: string[],
): string[] {
  const layout = getBoxLayout(termWidth);
  if (!layout) {
    return [];
  }

  const { boxWidth, leftCol, rightCol } = layout;

  const paintDim = (text: string) => tokenDim(data.visualTokens, text);
  const paintColor = (semantic: string, text: string) => tokenColor(data.visualTokens, semantic, text);
  const frame = resolveGlyphSet(data.ascii === true).frame;
  const hChar = frame.horizontal;
  const v = paintDim(frame.vertical);
  const tl = paintDim(frame.topLeft);
  const trCorner = paintDim(frame.topRight);
  const bl = paintDim(frame.bottomLeft);
  const br = paintDim(frame.bottomRight);

  const rightWidgets = [
    WhatsNewWidget,
    SessionsWidget,
    ShortcutsWidget,
    QueueWidget,
  ];

  const leftCtx: WidgetRenderContext = {
    data,
    width: leftCol,
    dim: paintDim,
    bold,
    color: paintColor,
  };

  const rightCtx: WidgetRenderContext = {
    data,
    width: rightCol,
    dim: paintDim,
    bold,
    color: paintColor,
  };

  const leftLines = layout.twoColumn ? buildLeftColumn(leftCtx, artOverride) : [];
  const composedRight = buildRightColumn(rightCtx, rightWidgets);
  // Narrow terminals give the selected scene its own rows above the operator content.
  const narrowArt = layout.twoColumn
    ? []
    : artOverride ?? renderWelcomeArt(data.art ?? DEFAULT_WELCOME_ART, rightCtx.width, {
        now: data.artNow ?? Date.now(),
        animate: data.animateArt,
        frameMs: data.artFrameMs,
        tokens: data.visualTokens,
        ascii: data.ascii,
      });
  const rightLines = layout.twoColumn
    ? composedRight
    : [
        ...composedRight.slice(0, 3),
        ...narrowArt,
        ...SystemWidget.render(rightCtx),
        separatorLine(rightCtx),
        ...composedRight.slice(3),
      ];

  const lines: string[] = [];

  const title = tr("welcome.title", " pi-wishcraft ");
  const titlePrefix = paintDim(hChar.repeat(3));
  const titleStyled = titlePrefix + paintColor("model", title);
  const titleVisLen = 3 + visibleWidth(title);
  const afterTitle = boxWidth - 2 - titleVisLen;
  const afterTitleText = afterTitle > 0 ? paintDim(hChar.repeat(afterTitle)) : "";
  lines.push(tl + titleStyled + afterTitleText + trCorner);

  if (layout.twoColumn) {
    const maxRows = Math.max(leftLines.length, rightLines.length);
    for (let i = 0; i < maxRows; i++) {
      const left = fitToWidth(leftLines[i] ?? "", leftCol);
      const right = fitToWidth(rightLines[i] ?? "", rightCol);
      lines.push(v + left + v + right + v);
    }
  } else {
    for (const row of rightLines) {
      lines.push(v + fitToWidth(row, rightCol) + v);
    }
  }

  // The bottom edge must close at every width: a short label (header mode
  // passes a hint, the overlay passes a full rule) used to leave the frame
  // open, and an over-long one pushed the corner past the box.
  const innerWidth = boxWidth - 2;
  const bottomVisible = visibleWidth(bottomLine);
  const bottom =
    bottomVisible > innerWidth
      ? truncateToWidth(bottomLine, innerWidth, "…")
      : bottomLine + paintDim(hChar.repeat(innerWidth - bottomVisible));
  lines.push(bl + bottom + br);

  return lines;
}
