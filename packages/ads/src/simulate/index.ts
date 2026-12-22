import type { Change, LiveObject } from '../index.ts';

export interface SimPlatform {
  /** Runs a change at an instant; 'lost' applies it and returns nothing. */
  act(
    at: string,
    change: Change,
    fate: 'answer' | 'lost' | 'refused',
  ): { externalId: string } | null;
  /** What a reader sees at that instant, with the lag of lists and figures. */
  live(at: string): LiveObject[];
  figures(at: string): { accountId: string; itemId: string; day: string; minor: number }[];
  /** The truth up to that instant; `month` null: ever. */
  spent(at: string, accountId: string, month: string | null): number;
}
