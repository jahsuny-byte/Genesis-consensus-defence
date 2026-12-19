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

/**
 * Pocket chance: only steers where a new tile's own entrance cells go. The frontier
 * offers every open slot next to any of the player's tiles, except enclosed holes,
 * so it never gets stuck and no backing up is needed.
 */
export const DEAD_END = {
  chanceMin: 0.02,
  chanceMax: 0.3,
  rampWaves: 30,
};

export function getDeadEndChance(wave: number): number {
  const t = Math.min(1, Math.max(0, (wave - 1) / DEAD_END.rampWaves));
  return DEAD_END.chanceMin + t * (DEAD_END.chanceMax - DEAD_END.chanceMin);
}

/**
 * Curl rule (off for triangle tiles): the tile with this index must share at least
 * minSharedSides sides with the player's tiles. With triangles a tile can only share 2
 * sides by closing the ring of 6 around a corner, and the first ring sits on the wedge
 * edge, so that tile is always a dead end. The center bias already curls the first six
 * tiles around the first corner. Set tileIndex to 6 to force it.
 */
export const CURL_RULE = { tileIndex: 0, minSharedSides: 2 };

/**
 * Free mazing: rocks scattered on each tile at generation. Players build around them;
 * creeps take the shortest open route, so the rocks set each tile's maximum maze length.
 */
export const MAZE_CONFIG = {
  /** Share of a tile's free cells that start as rocks. */
  obstacleShare: 0.3,
  /** Chance each rock grows into a neighbouring cell (short walls instead of dots). */
  clusterChance: 0.45,
  /** Each creep takes the shortest route with a chance in this range (rolled per wave). */
  shortestShareMin: 0.6,
  shortestShareMax: 0.8,
  /** Detours are longer than the shortest route by at most this share. */
  detourMaxExtra: 0.5,
};
