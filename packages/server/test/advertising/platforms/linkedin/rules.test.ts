// The pure rules of the binding against the cases of TADL2S01, and swept over what no case names.
import { readFileSync } from 'node:fs';
import {
  linkedinAds,
  type WireBid,
  type WireError,
  type WireGoal,
  type WireRequest,
  wire,
} from '@erp/ads-wire-linkedin';
import { describe, expect, it } from 'vitest';
import { bidToSend } from '../../../../src/advertising/platforms/linkedin/bids.ts';
import {
  endsBefore,
  groupRefusal,
  runRefusal,
  startDay,
  startsAgain,
} from '../../../../src/advertising/platforms/linkedin/end-days.ts';
import { verdictOf } from '../../../../src/advertising/platforms/linkedin/errors.ts';
import {
  startAlone,
  startOf,
  underRefusal,
} from '../../../../src/advertising/platforms/linkedin/start.ts';
import { type Case, casesFor, casesOf } from './cases.ts';

const NOW = '2026-12-21T10:00:00.000Z';
const NOW_MS = Date.parse(NOW);

type Under = Parameters<typeof underRefusal>[0];
type Row = Parameters<typeof underRefusal>[1];

/** The decision of a start: the points on what is under the group come before the words. */
function started(given: {
  start: string;
  group: string | null;
  adGroup: string | null;
  under?: Under;
  row?: Row;
  today?: string;
}) {
  const { start, group, adGroup, under, row, today } = given;
  const again = start === 'end_day';
  if (under !== undefined && row !== undefined && today !== undefined) {
    const refused = underRefusal(under, row, { today, endDay: !again });
    if (refused !== null) return { steps: [], refused };
  }
  if (again) {
    const starts = startsAgain({ word: adGroup, endAt: null, pausedBy: null, now: NOW });
    const refused = groupRefusal({ rowPaused: false, word: group });
    return { steps: starts && refused === null ? ['set_run'] : [], refused };
  }
  const out = start === 'group' ? startOf(group, adGroup) : startAlone(group, adGroup);
  return 'refused' in out ? { steps: [], ...out } : { ...out, refused: null };
}

/** What our functions say to a case, in the form of its `expect`. */
function answerTo({ id, given }: Case): unknown {
  // The members of a case are what `about` of its file says.
  // biome-ignore lint/suspicious/noExplicitAny: data of many shapes, compared as a whole
  const g = given as any;
  if ('start' in g) return started(g);
  if ('goal' in g) {
    const out = bidToSend(g.goal, g.bid);
    return 'refused' in out ? { sent: null, ...out } : { sent: out, refused: null };
  }
  if ('error' in g) {
    const error: WireError = { message: '', field: null, ...g.error };
    const names: string[] = g.operations ?? [g.operation];
    const verdicts = new Set(names.map((name) => JSON.stringify(verdictOf(error, name))));
    expect(verdicts.size, id).toBe(1);
    return { verdict: JSON.parse([...verdicts].join()) };
  }
  switch (g.ask) {
    case 'starts_again':
      return { startAgain: startsAgain(g) };
    case 'group':
      return { refused: groupRefusal(g) };
    case 'run':
      return { refused: runRefusal(g) };
    case 'start_day':
      return { startDay: startDay(g) };
    case 'end_before_start':
      return { before: endsBefore(g.startDay, g.endDay) };
    default:
      throw new Error(`${id} asks nothing that is known`);
  }
}

describe('the cases', () => {
  it.each(casesFor('TADL2S06a'))('$id: $title', (one) => {
    expect(answerTo(one)).toEqual(one.expect);
  });

  it('of start.json hold as a whole, wherever a start is decided by the words', () => {
    const cases = casesOf('start').filter((one) => 'adGroup' in one.given);
    expect(cases.length).toBeGreaterThan(300);
    for (const one of cases) expect(answerTo(one), one.id).toEqual(one.expect);
  });
});

describe('the start, over all pairs of words', () => {
  const words = ['DRAFT', 'PAUSED', 'ACTIVE', 'ARCHIVED', 'COMPLETED', 'CANCELED', 'REMOVED'];
  words.push('PENDING_DELETION', 'NEW_WORD', 'active', 'draft', ' DRAFT', '', 'constructor');
  const pairs = [...words, null].flatMap((a) => [...words, null].map((b) => [a, b] as const));
  const steps = (out: ReturnType<typeof startOf> | ReturnType<typeof startAlone>) =>
    'steps' in out ? [...out.steps] : [];

  it('opens the group as setup only over a draft, and nothing over a word it does not know', () => {
    let opened = 0;
    for (const [group, adGroup] of pairs) {
      const sent = steps(startOf(group, adGroup));
      const said = `${group} ${adGroup}`;
      if (sent.includes('open_group')) {
        opened += 1;
        expect([adGroup, sent], said).toEqual(['DRAFT', ['open_group', 'start']]);
        expect(['DRAFT', 'PAUSED'], said).toContain(group);
      }
      // `start` switches the LinkedIn campaign itself on: never one that was started before.
      if (sent.includes('start')) expect(adGroup, said).toBe('DRAFT');
      if (sent.length > 0) {
        expect(['DRAFT', 'PAUSED', 'ACTIVE'], said).toContain(group);
        expect(['DRAFT', 'PAUSED', 'ACTIVE', 'ARCHIVED'], said).toContain(adGroup);
      }
    }
    expect(opened).toBe(2);
  });

  it('starts a LinkedIn campaign alone only in a group that runs', () => {
    const sent = pairs.filter(([group, adGroup]) => steps(startAlone(group, adGroup)).length > 0);
    expect(sent).toEqual([
      ['ACTIVE', 'DRAFT'],
      ['ACTIVE', 'PAUSED'],
    ]);
  });
});

describe('what is under the group', () => {
  const row = { id: 'a', ours: true, dailyMinor: 2000, endDay: '2026-12-20' };
  const own = { id: 'a', status: 'paused', dailyMinor: 2000, endDay: '2026-12-20' } as const;
  const under = { complete: true, rows: [own] };

  it('without the end day only the end day is left out', () => {
    const at = { today: '2026-12-21', endDay: false };
    expect(underRefusal(under, row, { ...at, endDay: true })).toBe('end_day_over');
    expect(underRefusal(under, row, at)).toBeNull();
    expect(underRefusal(under, { ...row, endDay: null }, at)).toBeNull();
    const broken: [Under, Row][] = [
      [{ ...under, complete: false }, row],
      [{ ...under, rows: [] }, row],
      [{ ...under, rows: [own, { ...own, id: 'b' }] }, row],
      [{ ...under, rows: [own, own] }, row],
      [{ ...under, rows: [{ ...own, id: 'b' }] }, row],
      [{ ...under, rows: [{ ...own, status: 'removed' }] }, row],
      [
        { ...under, rows: [{ ...own, dailyMinor: null }] },
        { ...row, dailyMinor: null },
      ],
      [under, { ...row, dailyMinor: 2001 }],
      [under, { ...row, ours: false }],
    ];
    for (const [rows, ours] of broken) {
      expect(underRefusal(rows, ours, at)).toBe('changed_outside');
      expect(underRefusal(rows, ours, { ...at, endDay: true })).toBe('changed_outside');
    }
  });
});

describe('an end day', () => {
  const words = ['DRAFT', 'PAUSED', 'ACTIVE', 'ARCHIVED', 'COMPLETED', 'CANCELED', 'NEW_WORD'];
  const ends = [null, 1, NOW_MS - 1, NOW_MS, NOW_MS + 1, NOW_MS + 86_400_000];
  const all = [...words, 'REMOVED', 'PENDING_DELETION', 'completed', '', null].flatMap((word) =>
    ends.flatMap((endAt) =>
      [null, 'person', 'safety', 'plan', ''].map((pausedBy) => ({ word, endAt, pausedBy })),
    ),
  );

  it('starts again only COMPLETED, or ACTIVE with an end that is over, that nobody paused', () => {
    const seen = new Set<string>();
    for (const one of all) {
      const over = one.endAt !== null && one.endAt <= NOW_MS;
      const ran = one.word === 'COMPLETED' || (one.word === 'ACTIVE' && over);
      const again = startsAgain({ ...one, now: NOW });
      expect(again, JSON.stringify(one)).toBe(ran && one.pausedBy === null);
      if (again) seen.add(`${one.word}`);
    }
    expect([...seen].sort()).toEqual(['ACTIVE', 'COMPLETED']);
  });

  it('is never sent alone to one that is ACTIVE, over and paused by somebody', () => {
    for (const one of all) {
      const over = one.endAt !== null && one.endAt <= NOW_MS;
      const held = one.word === 'ACTIVE' && over && one.pausedBy !== null;
      const ask = { ...one, now: NOW };
      const said = JSON.stringify(one);
      expect(runRefusal({ ...ask, endDay: '2027-02-28' }), said).toBe(
        held ? 'changed_outside' : null,
      );
      expect(runRefusal({ ...ask, endDay: '2026-12-20' }), said).toBe('end_day_over');
      for (const endDay of ['tomorrow', '', '2027', '2027-02-30', '2027-13-01', '2027-2-28']) {
        expect(runRefusal({ ...ask, endDay }), `${endDay} ${said}`).toBe('end_day_over');
      }
    }
  });

  it('that may be sent is one the wire takes, and the other way round', () => {
    const ctx = context();
    for (const endDay of ['2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22']) {
      const build = () =>
        linkedinAds.setRun.build(ctx, { adGroupId: '1', startAt: 1, endDay, startAgain: false });
      const one = { word: 'ACTIVE', endAt: null, pausedBy: null, endDay, now: ctx.now };
      if (runRefusal(one) === null) expect(build, endDay).not.toThrow();
      else expect(build, endDay).toThrow('The last day is over');
    }
  });
});

function fixture(path: string) {
  const url = new URL(
    `../../../../../ads-wire-linkedin/test/fixtures/${path}`,
    new URL('./cases.ts', import.meta.url),
  );
  return JSON.parse(readFileSync(url, 'utf8'));
}
const context = () => fixture('context.json');

describe('a bid, through the real wire', () => {
  const ctx = context();
  const { input } = fixture('createAdGroup/build-visits.json');

  /** The three fields of a request, or null when the wire takes no such bid. */
  const fields = (build: () => WireRequest) => {
    let request: WireRequest;
    try {
      request = build();
    } catch (error) {
      expect(error).toBeInstanceOf(TypeError);
      return null;
    }
    const body = JSON.parse(String(request.body));
    const { optimizationTargetType, costType, unitCost } = body.patch?.$set ?? body;
    expect([optimizationTargetType, costType, unitCost]).not.toContain(undefined);
    return { optimizationTargetType, costType, unitCost };
  };
  const created = (goal: WireGoal, bid: WireBid) =>
    fields(() => wire.operations.createAdGroup.build(ctx, { ...input, goal, bid }));
  const set = (bid: WireBid) =>
    fields(() => wire.operations.setBid.build(ctx, { kind: 'ad_group', id: '140000001', bid }));

  const goals = ['leads', 'visits', 'calls', 'sales', null] as const;
  const amounts = [null, 0, -1, 1, 450, 4.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1];
  const bids = (['max_clicks', 'max_conversions', 'target_cost'] as const).flatMap((strategy) =>
    amounts.flatMap((targetMinor) =>
      amounts.map((maxClickMinor): WireBid => ({ strategy, targetMinor, maxClickMinor })),
    ),
  );
  const asked = goals.flatMap((goal) => bids.map((bid) => ({ goal, bid })));

  it('is sent only with the fields of the create with that goal', () => {
    let sent = 0;
    for (const { goal, bid } of asked) {
      const out = bidToSend(goal, bid);
      if ('refused' in out) continue;
      sent += 1;
      expect(set(out), JSON.stringify(out)).not.toBeNull();
      // Without a goal the fields have to be right whichever it is.
      for (const one of goal === null ? (['leads', 'visits'] as const) : [goal]) {
        expect(set(out), `${one} ${JSON.stringify(bid)}`).toEqual(created(one, bid));
      }
    }
    // Two amounts as a limit for all five; two goals' worth without; a target for leads alone.
    expect(sent).toBe(5 * 2 + 4 * 2 + 2);
  });

  it('is refused only when its fields would differ, the goal is not known or the wire throws', () => {
    for (const { goal, bid } of asked) {
      if (goal === null || !('refused' in bidToSend(goal, bid))) continue;
      const [made, now] = [created(goal, bid), set(bid)];
      if (made === null || now === null) expect([made, now]).toEqual([null, null]);
      else expect(now, `${goal} ${JSON.stringify(bid)}`).not.toEqual(made);
    }
  });

  it('is refused for a goal and for a strategy that no row has', () => {
    const plain = { targetMinor: null, maxClickMinor: null };
    const refused = { refused: 'bid_not_for_goal' };
    for (const goal of goals) {
      expect(bidToSend(goal, { ...plain, strategy: 'manual' as never })).toEqual(refused);
    }
    expect(bidToSend('awareness' as never, { ...plain, strategy: 'max_clicks' })).toEqual(refused);
  });
});

it('the rules import nothing but types of the wire, and read no clock', () => {
  for (const name of ['raising', 'start', 'end-days', 'bids', 'errors']) {
    const url = new URL(
      `../../../../src/advertising/platforms/linkedin/${name}.ts`,
      new URL('./cases.ts', import.meta.url),
    );
    const text = readFileSync(url, 'utf8');
    for (const [line] of text.matchAll(/^import .*$/gm)) {
      expect(line, name).toMatch(
        /^import type .* from '(@erp\/ads-wire-linkedin|\.\/[a-z-]+\.ts)';$/,
      );
    }
    expect(text, name).not.toMatch(/Date\.now|new Date\(\)|\bfetch\b|import\(|urn:li/);
  }
});
