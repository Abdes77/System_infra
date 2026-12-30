// Attempts to be more than data (Q48.109), read from a list that `testing.ts` hands in, and the
// invented section some of them need. Test code only; only `testing.ts` imports this file.
import { z } from 'zod';
import { PACK_ISSUE_CODES } from './lists.ts';
import { defineSection } from './sections/define.ts';
import { outsideLink, startingAmount, startingPercent } from './sections/helpers.ts';
import { classRef } from './sections/refs.ts';
import type { IndustryPack, PackIssue } from './types.ts';

/** A section that exists only for tests; every member may be missing. */
export const demo = defineSection(
  'demo',
  'work',
  (refs) =>
    z.strictObject({
      link: outsideLink().optional(),
      amount: startingAmount().optional(),
      percent: startingPercent().optional(),
      note: z.string().optional(),
      notes: z.record(z.string(), z.string()).optional(),
      classes: z.array(classRef(refs)).optional(),
    }),
  {},
);

const LIST = z.array(
  z.strictObject({
    kind: z.number().int().min(1).max(13),
    name: z.string(),
    tries: z.string(),
    change: z
      .array(
        z.strictObject({
          at: z.array(z.union([z.string(), z.number()])).min(1),
          value: z.unknown(),
          prepares: z.literal(true).optional(),
        }),
      )
      .min(1),
    section: z.string().nullable(),
    issues: z.array(z.strictObject({ path: z.string(), code: z.enum(PACK_ISSUE_CODES) })),
  }),
);

type Change = z.infer<typeof LIST>[number]['change'][number];

export interface Attempt {
  readonly name: string;
  /** The sample with every change. */
  readonly pack: unknown;
  /** The whole answer of the check, in its order. */
  readonly issues: PackIssue[];
  /** The sample with only the changes that make room; null when there is none. */
  readonly prepared: unknown;
}

const isHolder = (value: unknown): value is object => typeof value === 'object' && value !== null;

/** Writes a copy of the value as an own member, so that `__proto__` makes no prototype. */
function write(pack: unknown, { at, value }: Change): void {
  let holder = pack;
  for (const step of at.slice(0, -1)) {
    holder = isHolder(holder) ? Object.getOwnPropertyDescriptor(holder, step)?.value : undefined;
  }
  if (!isHolder(holder)) throw new TypeError(`no place for a change at ${at.join('.')}`);
  Object.defineProperty(holder, at.at(-1) as PropertyKey, {
    value: structuredClone(value),
    writable: true,
    enumerable: true,
    configurable: true,
  });
}

function changed(sample: () => IndustryPack, changes: readonly Change[]): unknown {
  const pack: unknown = sample();
  for (const change of changes) write(pack, change);
  return pack;
}

/** The attempts of a list, each made of a fresh sample; throws when the list has not its form. */
export function attemptsFrom(list: unknown, sample: () => IndustryPack): Attempt[] {
  return LIST.parse(list).map(({ name, change, issues }) => {
    const room = change.filter((one) => one.prepares);
    return {
      name,
      pack: changed(sample, change),
      issues,
      prepared: room.length === 0 ? null : changed(sample, room),
    };
  });
}
