import { tr } from "../../i18n/index.ts";
import { formatTokens } from "../../tools/text.ts";
import type { WelcomeWidget, WidgetRenderContext } from "../types.ts";

export const SystemWidget: WelcomeWidget = {
  id: "system",
  render(ctx: WidgetRenderContext): string[] {
    const { data, dim, bold, color } = ctx;
    const lines: string[] = [];

    const prefix = dim(ctx.data.ascii === true ? "- " : "• ");
    lines.push(` ${bold(tr("welcome.system", "This session"))}`);

    lines.push(` ${color("model", data.modelName)}`);
    if (data.providerName) lines.push(` ${dim(data.providerName)}`);

    if (data.initialContextTokens !== null && data.initialContextTokens > 0) {
      lines.push(
        ` ${prefix}${color("gitClean", `≈ ${formatTokens(data.initialContextTokens)}`)} ${tr("welcome.system.tokens", "startup tokens")}`,
      );
    }

    const { extensions, skills } = data.loadedCounts;
    const toolsCount = extensions + skills;
    if (toolsCount > 0) {
      lines.push(
        ` ${prefix}${color("gitClean", `${toolsCount}`)} ${tr("welcome.system.loaded", "skills/extensions")}`,
      );
    }

    return lines;
  },
};
