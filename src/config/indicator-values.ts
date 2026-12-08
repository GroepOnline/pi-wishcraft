export const SIGNAL_INDICATORS = ["rail", "orbit", "braille", "scanner", "comet", "aurora", "text"] as const;
export type SignalIndicator = (typeof SIGNAL_INDICATORS)[number];
