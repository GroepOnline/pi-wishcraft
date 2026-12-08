import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { ansi, colorEnabled, fgOnly, getFgAnsiCode } from "../theme/colors.ts";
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

/** Section rules: dimmer than the frame so headings keep the contrast. */
function rule(text: string): string {
  return getFgAnsiCode("rule") + text + (colorEnabled() ? ansi.reset : "");
}

function buildLeftColumn(ctx: WidgetRenderContext, artOverride?: string[]): string[] {
  const art = artOverride ?? renderWelcomeArt(ctx.data.art ?? DEFAULT_WELCOME_ART, ctx.width, {
    now: Date.now(),
    animate: ctx.data.animateArt,
    tokens: ctx.data.visualTokens,
    ascii: ctx.data.ascii,
  });

  return ["", ...art, "", ...SystemWidget.render(ctx)];
}

function separatorLine(ctx: WidgetRenderContext): string {
  const horizontal = resolveGlyphSet(ctx.data.ascii === true).frame.horizontal;
  return ` ${rule(horizontal.repeat(Math.max(1, ctx.width - 2)))}`;
}

function buildRightColumn(
  ctx: WidgetRenderContext,
  widgets: WelcomeWidget[]
): string[] {
  const separator = separatorLine(ctx);
  const lines: string[] = [];

  lines.push(
    ` ${bold(fgOnly("accent", tr("welcome.signals", "Signals")))}`,
  );
  lines.push(
    ` ${dim(tr("welcome.tagline", "Tab to browse · type to start"))}`,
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

  lines.push("");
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

  const frame = resolveGlyphSet(data.ascii === true).frame;
  const hChar = frame.horizontal;
  const v = dim(frame.vertical);
  const tl = dim(frame.topLeft);
  const trCorner = dim(frame.topRight);
  const bl = dim(frame.bottomLeft);
  const br = dim(frame.bottomRight);

  const rightWidgets = [
    WhatsNewWidget,
    SessionsWidget,
    ShortcutsWidget,
    QueueWidget,
  ];

  const leftCtx: WidgetRenderContext = {
    data,
    width: leftCol,
    dim,
    bold,
    color: fgOnly,
  };

  const rightCtx: WidgetRenderContext = {
    data,
    width: rightCol,
    dim,
    bold,
    color: fgOnly,
  };

  const leftLines = layout.twoColumn ? buildLeftColumn(leftCtx, artOverride) : [];
  const composedRight = buildRightColumn(rightCtx, rightWidgets);
  // Narrow terminals give the selected scene its own rows above the operator content.
  const narrowArt = layout.twoColumn
    ? []
    : artOverride ?? renderWelcomeArt(data.art ?? DEFAULT_WELCOME_ART, rightCtx.width, {
        now: Date.now(),
        animate: data.animateArt,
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
  const titlePrefix = dim(hChar.repeat(3));
  const titleStyled = titlePrefix + fgOnly("model", title);
  const titleVisLen = 3 + visibleWidth(title);
  const afterTitle = boxWidth - 2 - titleVisLen;
  const afterTitleText = afterTitle > 0 ? dim(hChar.repeat(afterTitle)) : "";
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
      : bottomLine + dim(hChar.repeat(innerWidth - bottomVisible));
  lines.push(bl + bottom + br);

  return lines;
}
