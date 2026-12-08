export const SIGNAL_INDICATORS = ["rail", "orbit", "braille", "spark", "comet", "aurora", "text"] as const;
export type SignalIndicator = (typeof SIGNAL_INDICATORS)[number];
