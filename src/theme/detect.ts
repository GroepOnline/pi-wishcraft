/**
 * Terminal and host capability detection. Pure: reads an env map, no process
 * globals except the default argument. Motion policy is assembled elsewhere
 * so this file stays free of the motion engine.
 */

export interface TerminalEnvironment {
  noColor: boolean;
  lowColor: boolean;
  screenReader: boolean;
  reducedMotion: boolean;
  dumb: boolean;
}

const MOTION_LEVELS = ["full", "reduced", "functional", "off"] as const;

const ENV_FLAG_VALUES: ReadonlyMap<string, boolean> = new Map([
  ["1", true],
  ["true", true],
  ["on", true],
  ["yes", true],
  ["0", false],
  ["false", false],
  ["off", false],
  ["no", false],
  ["no-preference", false],
]);

function parseEnvFlag(value: string | undefined): boolean {
  if (value === undefined) return false;
  const normalized = value.trim().toLowerCase();
  if (normalized === "") return false;
  return ENV_FLAG_VALUES.get(normalized) ?? true;
}

/**
 * True when any user or host reduced-motion flag carries a truthy token.
 * Explicit false and empty tokens do not request reduced motion; unknown
 * non-empty host values fail closed toward reduced motion.
 */
export function reducedMotionEnvEnabled(env: NodeJS.ProcessEnv): boolean {
  return (
    parseEnvFlag(env.WISHCRAFT_REDUCED_MOTION) ||
    parseEnvFlag(env.PREFER_REDUCED_MOTION) ||
    parseEnvFlag(env.MOZ_PREFER_REDUCED_MOTION)
  );
}

export function detectEnvironment(
  env: NodeJS.ProcessEnv = process.env,
): TerminalEnvironment {
  const term = (env.TERM ?? "").toLowerCase();
  const colorterm = (env.COLORTERM ?? "").toLowerCase();
  const noColor = env.NO_COLOR !== undefined && env.NO_COLOR !== "";
  const dumb = term === "dumb" || term === "";
  const lowColor =
    !colorterm.includes("truecolor") &&
    !colorterm.includes("24bit") &&
    (term.includes("vt100") || term === "linux" || /\bansi\b/.test(term));
  const screenReader =
    env.WISHCRAFT_SCREEN_READER === "1" ||
    env.ACCESSIBILITY_SCREEN_READER === "1" ||
    env.NVDA !== undefined ||
    env.VOICEOVER === "1";
  const reducedMotion = reducedMotionEnvEnabled(env);

  return { noColor, lowColor: lowColor && !noColor, screenReader, reducedMotion, dumb };
}

export function motionLevelFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): (typeof MOTION_LEVELS)[number] | null {
  const raw = (env.WISHCRAFT_MOTION ?? "").toLowerCase();
  return (MOTION_LEVELS as readonly string[]).includes(raw)
    ? (raw as (typeof MOTION_LEVELS)[number])
    : null;
}
