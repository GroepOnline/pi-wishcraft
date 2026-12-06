export const SIGNAL_INDICATORS = ["rail", "orbit", "braille", "text"] as const;
export type SignalIndicator = (typeof SIGNAL_INDICATORS)[number];
