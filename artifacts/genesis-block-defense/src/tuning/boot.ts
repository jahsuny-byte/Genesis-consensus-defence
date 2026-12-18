import { bootTuning } from './store';

/** Imported first in main.tsx so saved tuning is live before any game state is built. */
export const BOOT_TUNING = bootTuning();
