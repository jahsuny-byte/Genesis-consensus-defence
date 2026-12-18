/**
 * Pull of new tiles toward the mempool at (0, 0).
 * Most tiles are biased (strong clustering). A tile "breaks away" with the
 * chance below and ignores the bias, using the old straight-out ordering.
 */
export const CENTER_BIAS = {
  /** Strength of the pull toward the mempool. Must beat the 0..2 turn cost. */
  weight: 3,
  /** Chance a tile ignores the bias, at wave 1. */
  breakawayMin: 0.15,
  /** Chance a tile ignores the bias, once the ramp is complete. */
  breakawayMax: 0.4,
  /** Waves to go from breakawayMin to breakawayMax. */
  rampWaves: 20,
};

export function getBreakawayChance(wave: number): number {
  const t = Math.min(1, Math.max(0, (wave - 1) / CENTER_BIAS.rampWaves));
  return CENTER_BIAS.breakawayMin + t * (CENTER_BIAS.breakawayMax - CENTER_BIAS.breakawayMin);
}
