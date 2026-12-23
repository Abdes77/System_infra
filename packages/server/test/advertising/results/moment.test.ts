import type { HistoryEntry } from '@erp/records';
import { describe, expect, it } from 'vitest';
import {
  type ImportWindow,
  type Moments,
  type MomentsInput,
  madeUpInstant,
  resultMoments,
} from '../../../src/advertising/results/moment.ts';
import { factsOf, type ResultAttack, resultAttack } from './attacks/cases.ts';

const STARTED = '2026-06-01T00:00:00.000Z';
const day = (date: string, time = '10:00:00') => `2026-${date}T${time}.000Z`;

/** One entry: who, when, and what the stage became. */
function entry(
  at: string,
  to: string | null,
  more: Partial<{ from: string | null; by: string; action: HistoryEntry['action'] }> = {},
): HistoryEntry {
  return {
    version: 0,
    at,
    action: more.action ?? 'update',
    actor: { userId: more.by ?? 'U1', staff: false, system: false },
    changes: to === null ? { 's-note': ['a', 'b'] } : { 's-stage': [more.from ?? null, to] },
  };
}

/** The history is written oldest first here and given newest first. */
function moments(entries: HistoryEntry[], more: Partial<MomentsInput> = {}): Moments {
  return resultMoments({
    history: [...entries].reverse(),
    fieldId: 's-stage',
    wonOptionId: 'won',
    qualifiedOptionIds: ['qualified', 'proposal'],
    optionNow: 'won',
    startedAt: STARTED,
    imports: [],
    ...more,
  });
}

const qualified = (at: string, madeUp = false) => ({ kind: 'qualified' as const, at, madeUp });
const won = (at: string) => ({ kind: 'won' as const, at, madeUp: false });
const importBy = (date: string, endedAt: string | null = day(date, '10:03:00')): ImportWindow => ({
  importedBy: 'U9',
  beganAt: day(date, '09:58:00'),
  endedAt,
});

const lead = entry(day('06-02'), 'lead', { action: 'create' });

describe('resultMoments over histories', () => {
  const table: [string, HistoryEntry[], Partial<MomentsInput>, Moments][] = [
    [
      'qualified and won between two scans',
      [lead, entry(day('06-10'), 'qualified'), entry(day('06-10', '10:00:05'), 'won')],
      {},
      { results: [qualified(day('06-10')), won(day('06-10', '10:00:05'))], counted: null },
    ],
    [
      'won, lost, won again: the newest win and the first time it was good',
      [
        lead,
        entry(day('06-05'), 'proposal'),
        entry(day('06-10'), 'won'),
        entry(day('06-12'), 'lost'),
        entry(day('06-13'), 'qualified'),
        entry(day('06-20'), 'won'),
      ],
      {},
      { results: [qualified(day('06-05')), won(day('06-20'))], counted: null },
    ],
    [
      'set by hand after an import',
      [
        entry(day('06-05'), 'won', { action: 'create', by: 'U9' }),
        entry(day('06-07'), 'lost'),
        entry(day('06-20'), 'won'),
      ],
      { imports: [importBy('06-05')] },
      {
        results: [qualified(day('06-20', '09:59:59'), true), won(day('06-20'))],
        counted: null,
      },
    ],
    [
      'qualified by hand, won by import',
      [lead, entry(day('06-04'), 'qualified'), entry(day('06-05'), 'won', { by: 'U9' })],
      { imports: [importBy('06-05')] },
      { results: [qualified(day('06-04'))], counted: 'imported' },
    ],
    [
      'the same user after the import ended',
      [lead, entry(day('06-05', '10:03:01'), 'won', { by: 'U9' })],
      { imports: [importBy('06-05')], qualifiedOptionIds: null },
      { results: [won(day('06-05', '10:03:01'))], counted: null },
    ],
    [
      'the same user while the import still runs',
      [lead, entry(day('06-08'), 'won', { by: 'U9' })],
      { imports: [importBy('06-05', null)] },
      { results: [], counted: 'imported' },
    ],
    [
      'at both ends of an import',
      [
        lead,
        entry(day('06-05', '09:58:00'), 'qualified', { by: 'U9' }),
        entry(day('06-05', '10:03:00'), 'won', { by: 'U9' }),
      ],
      { imports: [importBy('06-05')] },
      { results: [], counted: 'imported' },
    ],
    [
      'qualified before the start and won after',
      [lead, entry(day('05-20'), 'qualified'), entry(day('06-20'), 'won')],
      {},
      { results: [won(day('06-20'))], counted: 'before_start' },
    ],
    [
      'won at the very instant of the start',
      [entry(STARTED, 'won', { action: 'create' })],
      { qualifiedOptionIds: null },
      { results: [won(STARTED)], counted: null },
    ],
    [
      'an entry without the field',
      [lead, entry(day('06-10'), 'won'), entry(day('06-20'), null)],
      { qualifiedOptionIds: null },
      { results: [won(day('06-10'))], counted: null },
    ],
    [
      'no entry with the field at all',
      [entry(day('06-10'), null)],
      {},
      { results: [], counted: 'no_time' },
    ],
    [
      'a creation as won',
      [entry(day('06-10'), 'won', { action: 'create' })],
      {},
      {
        results: [qualified(day('06-10', '09:59:59'), true), won(day('06-10'))],
        counted: null,
      },
    ],
    [
      'good now: the first time only',
      [
        lead,
        entry(day('06-05'), 'qualified'),
        entry(day('06-06'), 'lost'),
        entry(day('06-07'), 'proposal'),
      ],
      { optionNow: 'proposal' },
      { results: [qualified(day('06-05'))], counted: null },
    ],
    [
      'good now but no entry shows since when',
      [entry(day('06-05'), null)],
      { optionNow: 'qualified' },
      { results: [], counted: 'no_time' },
    ],
    [
      'a customer from before the switch, opened again',
      [entry(day('05-10'), 'won', { action: 'create' }), entry(day('06-10'), 'qualified')],
      { optionNow: 'qualified' },
      { results: [], counted: 'before_start' },
    ],
    [
      'a customer from before the switch, opened again and still good after more steps',
      [
        entry(day('05-02'), 'lead', { action: 'create' }),
        entry(day('05-10'), 'won'),
        entry(day('06-05'), 'lost'),
        entry(day('06-10'), 'qualified'),
        entry(day('06-12'), 'proposal'),
      ],
      { optionNow: 'proposal' },
      { results: [], counted: 'before_start' },
    ],
    [
      'won before the switch and won anew after it, never good by its history: both',
      [
        entry(day('05-10'), 'won', { action: 'create' }),
        entry(day('06-05'), 'lost'),
        entry(day('06-10'), 'won'),
      ],
      {},
      {
        results: [qualified(day('06-10', '09:59:59'), true), won(day('06-10'))],
        counted: null,
      },
    ],
    [
      'won before the switch, good and won anew after it: both, with the real instants',
      [
        entry(day('05-10'), 'won', { action: 'create' }),
        entry(day('06-05'), 'qualified'),
        entry(day('06-10'), 'won'),
      ],
      {},
      { results: [qualified(day('06-05')), won(day('06-10'))], counted: null },
    ],
    [
      'good and won before the switch, won anew after it: only won',
      [
        entry(day('05-05'), 'qualified', { action: 'create' }),
        entry(day('05-10'), 'won'),
        entry(day('06-05'), 'lost'),
        entry(day('06-10'), 'won'),
      ],
      {},
      { results: [won(day('06-10'))], counted: 'before_start' },
    ],
    [
      'a made-up instant is not held against the start',
      [entry(STARTED, 'won', { action: 'create' })],
      {},
      {
        results: [qualified('2026-05-31T23:59:59.000Z', true), won(STARTED)],
        counted: null,
      },
    ],
    [
      'neither good nor won now',
      [lead, entry(day('06-10'), 'won'), entry(day('06-11'), 'lost')],
      { optionNow: 'lost' },
      { results: [], counted: null },
    ],
    [
      'no value now',
      [entry(day('06-10'), 'won', { action: 'create' })],
      { optionNow: null },
      { results: [], counted: null },
    ],
  ];

  it.each(table)('%s', (_title, history, more, expected) => {
    expect(moments(history, more)).toEqual(expected);
  });

  it('takes one entry that changed two things as one instant', () => {
    const both = entry(day('06-10'), 'won');
    both.changes['s-note'] = ['a', 'b'];
    expect(moments([lead, both], { qualifiedOptionIds: null }).results).toEqual([
      won(day('06-10')),
    ]);
  });

  it('takes a win that is also a qualified option at one instant', () => {
    expect(
      moments([lead, entry(day('06-10'), 'won')], { qualifiedOptionIds: ['won'] }).results,
    ).toEqual([qualified(day('06-10')), won(day('06-10'))]);
  });

  it('refuses an instant it cannot read', () => {
    expect(() => moments([entry('yesterday', 'won')])).toThrow(TypeError);
  });
});

describe('madeUpInstant', () => {
  it('is one second before the win and never before the origin', () => {
    expect(madeUpInstant(day('07-01'), day('06-01'))).toBe(day('07-01', '09:59:59'));
    expect(madeUpInstant(day('07-01'), day('07-01', '09:59:59'))).toBe(day('07-01', '09:59:59'));
    expect(madeUpInstant(day('07-01'), day('07-01'))).toBe(day('07-01'));
  });
});

describe('frozen attack cases', () => {
  /** What the case expects behind `<label>: `, or undefined. */
  const said = (attack: ResultAttack, label: string): string | undefined =>
    attack.expect.find((line) => line.startsWith(`${label}: `))?.slice(label.length + 2);

  it.each([
    resultAttack('same-person-36'),
    resultAttack('same-person-37'),
    resultAttack('same-person-38'),
    resultAttack('same-person-39'),
    resultAttack('same-person-40'),
    resultAttack('shape-36'),
    resultAttack('shape-37'),
    resultAttack('shape-38'),
    resultAttack('shape-39'),
    resultAttack('shape-40'),
  ])('$id: $title', (attack) => {
    const got = resultMoments(factsOf(attack, 'resultMoments') as unknown as MomentsInput);
    expect(got.results).toEqual(JSON.parse(said(attack, 'results') as string));
    const counted = said(attack, 'counted');
    if (counted !== undefined) expect(got.counted).toBe(counted);
  });

  it('same-person-41: a made-up instant is never before the click', () => {
    const attack = resultAttack('same-person-41');
    const { wonAt, originAt } = factsOf(attack, 'madeUpInstant') as Record<string, string>;
    const prefix = 'madeUpInstant returns ';
    expect(madeUpInstant(wonAt as string, originAt as string)).toBe(
      JSON.parse((attack.expect[0] as string).slice(prefix.length)),
    );
  });
});
