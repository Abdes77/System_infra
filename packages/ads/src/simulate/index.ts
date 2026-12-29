import type { AccountOrigin, AdsPlatform } from '../index.ts';
import type { SimPlatform } from './world.ts';
import { createWorld } from './world.ts';

export type { SimPlatform } from './world.ts';

/** The six platforms at their worst, for tests only. */
export function createSimPlatform(input: {
  seed: number;
  greed: 'max' | 'random';
  accounts: {
    id: string;
    platform: AdsPlatform;
    origin: AccountOrigin;
    currency: string;
    timeZone: string;
  }[];
}): SimPlatform {
  return createWorld(input);
}
