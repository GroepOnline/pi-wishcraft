import type { Theme, ThemeColor } from "@earendil-works/pi-coding-agent";
import type { ColorValue, TokenRole, WishcraftTokens } from "../config/types.ts";
import { ansiForColorValue, colorEnabled } from "./colors.ts";
import { rainbow } from "./theme.ts";
import { THEME_COLOR_NAMES } from "../config/primitives.ts";

const ROLE_MAP: Partial<Record<ThemeColor, TokenRole>> = {
  text: "text",
  muted: "textMuted",
  dim: "motionDim",
  accent: "accent",
  success: "success",
  warning: "warning",
  error: "error",
  borderMuted: "textMuted",
  borderAccent: "focus",
};

function isThemeColor(value: ColorValue): value is ThemeColor {
  return (THEME_COLOR_NAMES as readonly string[]).includes(value);
}

function paintColorValue(host: Theme, color: ThemeColor, value: ColorValue, text: string): string {
  if (isThemeColor(value)) {
    return host.fg(value, text);
  }
  if (!colorEnabled()) return host.fg(color, text);
  if (value === "rainbow") return rainbow(text);
  const code = ansiForColorValue(value);
  return code ? `${code}${text}\x1b[39m` : host.fg(color, text);
}

/**
 * Paint only surfaces Wishcraft owns while delegating every unmapped member of
 * Pi's large Theme interface unchanged. A Proxy keeps methods and future host
 * members intact, unlike a partial object spread. Border roles use readable
 * text/motion/focus tokens rather than fill colors so chrome stays visible in
 * high contrast.
 */
export function wishcraftSurfaceTheme(host: Theme, tokens: Partial<WishcraftTokens> | undefined): Theme {
  if (!tokens) return host;
  return new Proxy(host, {
    get(target, property, receiver) {
      if (property === "fg") {
        return (color: ThemeColor, text: string) => {
          const role = ROLE_MAP[color];
          const token = role ? tokens[role] : undefined;
          return token === undefined ? target.fg(color, text) : paintColorValue(target, color, token, text);
        };
      }
      return Reflect.get(target, property, receiver);
    },
  });
}
