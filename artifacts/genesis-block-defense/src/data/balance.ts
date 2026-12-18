/** Balance targets. Pressure per difficulty lives on each difficulty preset. */
export const BALANCE_CONFIG = {
  /** Change in pressure per wave. 0.01 = each wave is 1% harder relative to the budget. */
  pressureSlope: 0.0,
  /** Useful tower cells per path cell (cells within range of the path). */
  towerSlotsPerPathCell: 2,
  /** First and last wave used when fitting the creep HP curve. */
  fitFromWave: 1,
  fitToWave: 20,
};

