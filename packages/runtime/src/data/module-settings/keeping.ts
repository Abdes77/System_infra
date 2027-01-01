// How a module keeps its settings: what the two ways (`registry.ts`, `bound.ts`) tell `access.ts`,
// which does the rest the same for both.
import type { SettingsAccess, SettingsOutcome } from '@erp/blocks';
import { hashKey } from '@tanstack/react-query';
import type { Ask } from '../own.ts';
import type { Problem } from './problems.ts';

/** What of a module's settings comes out of an answer. */
export type Shown = Pick<
  SettingsAccess,
  'descriptions' | 'values' | 'sources' | 'version' | 'canEdit' | 'unknownKeys'
>;

/** One write on its way. */
export interface Step<D> {
  send(): Promise<unknown>;
  /** What was read before, with the answered write in it. */
  patch(data: D, answer: unknown): D;
  /**
   * What is in force now is what was sent. Asked when nobody knows whether the write arrived, and
   * after a newer version, which an earlier try without an answer may have made.
   */
  landed(now: D): boolean;
  problems(error: unknown): Problem[];
}

/** A write somebody pressed for. */
export interface Press<D> {
  /** The setting; empty for a whole form. One write at a time for each. */
  of: string;
  /** What tells this press from another one. */
  sent: unknown;
  /** The write over what was read last, or how it ends with nothing sent; it throws a refusal. */
  make(data: D): Step<D> | SettingsOutcome;
}

export interface Keeping<D> {
  keeps: 'registry' | 'module';
  /** One request, for the person `ask` asks for. */
  read(ask: Ask): Promise<D>;
  show(data: D): Shown;
  writes(
    press: (press: Press<D>) => Promise<SettingsOutcome>,
  ): Pick<SettingsAccess, 'saveOne' | 'saveAll' | 'reset'>;
}

const trim = (_: string, part: unknown): unknown => (typeof part === 'string' ? part.trim() : part);
/** A value as it may come back: the server trims its texts. The order of members means nothing. */
const stored = (value: unknown): string =>
  hashKey([JSON.parse(JSON.stringify(value) ?? 'null', trim)]);

/** The value in force is the one that was sent. */
export const inForce = (now: unknown, sent: unknown): boolean => stored(now) === stored(sent);

/** By key, whatever the key is called. */
export const byKey = <T extends { key: string }, V>(
  list: readonly T[],
  value: (one: T) => V,
): Record<string, V> => Object.fromEntries(list.map((one) => [one.key, value(one)]));
