/**
 * The extra motion catalog.
 *
 * Two data modules behind one export, because a single 453-line literal wall sat
 * over the 450-line convention and splitting it costs nothing: each entry is
 * independent.
 */
import type { MotionDef } from "./types.ts";
import { EXTRA_MOTIONS_A } from "./catalog-extra-a.ts";
import { EXTRA_MOTIONS_B } from "./catalog-extra-b.ts";

export const EXTRA_MOTIONS: readonly MotionDef[] = [...EXTRA_MOTIONS_A, ...EXTRA_MOTIONS_B];
