// Cases every source is held to beside those of cases.ts, which is frozen: attacks found when the
// first source was hardened (TIMPV1S08). The same shape, and data only. `sourceCases` runs both lists;
// the cases themselves are in kit.ts, the broken sources in breakers.ts.
import type { SOURCE_CASES } from './cases.ts';

interface ExtraCase {
  id: string;
  /** What must hold, in one sentence. */
  expects: string;
  needsRunner: boolean;
}

export const EXTRA_CASES = [
  {
    id: 'too-many-rows',
    expects: 'an answer with more rows than a page may hold is bad_answer, never some of its rows',
    needsRunner: true,
  },
  {
    id: 'row-without-id',
    expects: 'a row without an id is bad_answer, never left out quietly',
    needsRunner: true,
  },
] as const satisfies readonly ExtraCase[];

export type ExtraCaseId = (typeof EXTRA_CASES)[number]['id'];
/** The case of either list. */
export type AnyCaseId = (typeof SOURCE_CASES)[number]['id'] | ExtraCaseId;

interface ExtraBreaker {
  id: string;
  /** The case that must catch it. */
  breaks: ExtraCaseId;
  needsRunner: boolean;
}

export const EXTRA_BREAKER_CASES = [
  { id: 'takes-the-first-rows', breaks: 'too-many-rows', needsRunner: true },
  { id: 'drops-rows-without-id', breaks: 'row-without-id', needsRunner: true },
] as const satisfies readonly ExtraBreaker[];

export type ExtraBreakerId = (typeof EXTRA_BREAKER_CASES)[number]['id'];
