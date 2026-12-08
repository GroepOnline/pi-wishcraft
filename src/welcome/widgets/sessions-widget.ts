import { tr } from "../../i18n/index.ts";
import type { WelcomeWidget, WidgetRenderContext } from "../types.ts";

export const SessionsWidget: WelcomeWidget = {
  id: "sessions",
  render(ctx: WidgetRenderContext): string[] {
    const { data, dim, bold, color } = ctx;
    const lines: string[] = [];
    const focused =
      data.focus?.section === "sessions" ? data.focus.index : null;

    lines.push(` ${bold(tr("welcome.sessions", "Recent crafts"))}`);

    if (data.recentSessions.length === 0) {
      lines.push(` ${dim(tr("welcome.sessions.none", "No recent sessions"))}`);
      return lines;
    }

    data.recentSessions.slice(0, 3).forEach((session, index) => {
      const marker = focused === index
        ? color("accent", ctx.data.ascii === true ? "> " : "▸ ")
        : dim(ctx.data.ascii === true ? "- " : "• ");
      lines.push(
        ` ${marker}${color("path", session.name)}${dim(` (${session.timeAgo})`)}`
      );
    });

    return lines;
  },
};
