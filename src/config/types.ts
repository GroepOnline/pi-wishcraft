/**
 * Config type barrel.
 *
 * The definitions live in three domain modules — appearance, segments and runtime
 * observation — because one file had grown past the 450-line convention. Every
 * import site keeps importing from here, so the split is invisible to callers.
 */
export * from "./types-appearance.ts";
export * from "./types-segments.ts";
export * from "./types-runtime.ts";
