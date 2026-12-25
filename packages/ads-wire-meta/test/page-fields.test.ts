// @vitest-environment node
// Leads switched on and off without cutting off what another part of our product gets at the same Page.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  leadFieldStep,
  type MetaPageFields,
  metaLeadSubscription,
  type WireOperation,
  type WireRequest,
  wire,
} from '../src/index.ts';
import { errorOf, expectSturdy, goodOf, respond, unreadable } from './answer.ts';
import { seeded } from './broken.ts';
import { defaultContext as ctx } from './conformance/context.ts';
import { bodyOf } from './create-inputs.ts';
import { fixtureFiles } from './fixture-files.ts';

const { readPageFields, removeLeadField } = metaLeadSubscription;
type Write = WireOperation<{ identityId: string; seen: MetaPageFields }, { ok: true }>;
/** With the input it really needs: the contract types it with the Page alone. */
const subscribeLeads = wire.operations.subscribeLeads as Write;

const page = { identityId: '3001' };
const ask = { ...page, appId: '7001' };
const read = (body: unknown) => goodOf(readPageFields.parse(ctx, ask, respond(body)));
const known = (...fields: string[]): MetaPageFields => ({
  ...{ ...ask, at: ctx.now, known: true, fields },
});
const unclear = (why: string) => ({ ...ask, at: ctx.now, known: false, why });
const sentBy = (request: WireRequest): string[] =>
  String(bodyOf(request).subscribed_fields).split(',');
const on = (seen: MetaPageFields) => sentBy(subscribeLeads.build(ctx, { ...page, seen }));
const off = (seen: MetaPageFields) => sentBy(removeLeadField.build(ctx, { ...page, seen }));
/** Only what `seen` is made of, whatever its type says. */
const throwsFor = (seen: unknown, at = ctx) => {
  for (const operation of [subscribeLeads, removeLeadField]) {
    const build = () => operation.build(at, { ...page, seen: seen as MetaPageFields });
    expect(build, JSON.stringify(seen)).toThrow(TypeError);
    expect(build).toThrow(/^a subscription needs a reading of this Page that is clear and/);
  }
};

const recorded = new Map(
  fixtureFiles<{ response: { body: unknown } }>('answer').map(([file, { response }]) => [
    file,
    response.body,
  ]),
);
const fixture = (name: string) => {
  const body = recorded.get(`readPageFields/${name}.json`);
  if (body === undefined) throw new Error(`no answer ${name}`);
  return read(body);
};

const ours = { id: '7001', name: 'Our App', subscribed_fields: ['feed'] };
const other = { id: '7002', name: 'Another App', subscribed_fields: ['messages'] };
const ofPage = { id: '3001', name: 'My Sample App', subscribed_fields: ['mention'] };
const next = { cursors: { after: 'Qg' }, next: 'https://graph.facebook.com/x' };

describe('what an answer says', () => {
  it.each<[string, string, string[], string[]]>([
    ['the fields of our app', 'answer', ['messages'], ['messages', 'leadgen']],
    [
      'ours beside another app',
      'answer-beside',
      ['feed', 'messages', 'mention'],
      ['feed', 'messages', 'mention', 'leadgen'],
    ],
    ['our own empty list', 'answer-own-empty', [], ['leadgen']],
    [
      'two entries of the Page',
      'answer-page-id',
      ['feed', 'messages', 'mention'],
      ['feed', 'messages', 'mention', 'leadgen'],
    ],
    ['no app at all', 'answer-none', [], ['leadgen']],
    ['other apps only, and cursors alone', 'answer-others', [], ['leadgen']],
  ])('page-fields: %s is known, and all of it is sent with leads', (_what, name, fields, sent) => {
    const seen = fixture(name);
    expect(seen).toEqual(known(...fields));
    expect(on(seen)).toEqual(sent);
    expect(leadFieldStep(seen, 'on')).toBe('send');
  });

  it.each([
    ["Meta's own sample, with the id of the Page", 'answer-guide', 'page_entry_says_none'],
    ['ours without its fields', 'answer-own-silent', 'own_entry_says_none'],
    ['a further page', 'answer-further-page', 'further_page'],
    ['an entry without an id', 'answer-no-id', 'entry_without_id'],
  ])('page-fields: %s is unclear, and nothing can be built', (_what, name, why) => {
    const seen = fixture(name);
    expect(seen).toEqual(unclear(why));
    throwsFor(seen);
    for (const wish of ['on', 'off'] as const) expect(leadFieldStep(seen, wish)).toBe('unclear');
  });

  it.each<[string, unknown, MetaPageFields | object]>([
    [
      'ours, whatever else stands there',
      { data: [{}, ofPage, ours, { id: '3001' }], paging: next },
      known('feed'),
    ],
    [
      'two entries of ours',
      { data: [ours, { ...ours, subscribed_fields: ['leadgen', 'feed'] }] },
      known('feed', 'leadgen'),
    ],
    [
      'two entries of ours, one silent',
      { data: [ours, { id: '7001' }] },
      unclear('own_entry_says_none'),
    ],
    ['the id as a number', { data: [{ ...ours, id: 7001 }] }, known('feed')],
    [
      'a further page before an entry without an id',
      { data: [{}], paging: next },
      unclear('further_page'),
    ],
    ['a next page that is null', { data: [other], paging: { next: null } }, known()],
    ['an entry that is no object', { data: ['7001'] }, unclear('entry_without_id')],
    ['an id that is none', { data: [{ ...ours, id: 'app' }] }, unclear('entry_without_id')],
    ['the Page beside another app', { data: [other, ofPage] }, known('mention')],
    [
      'the Page once with an empty list',
      { data: [ofPage, { ...ofPage, subscribed_fields: [] }] },
      unclear('page_entry_says_none'),
    ],
    [
      'the Page once without a list',
      { data: [{ id: '3001' }, ofPage] },
      unclear('page_entry_says_none'),
    ],
  ])('page-fields: %s', (_what, body, want) => {
    expect(read(body)).toEqual(want);
  });

  it.each([null, 'feed', {}, [null], ['feed', ''], ['feed', 'a,b'], ['Feed'], [['feed']], [1]])(
    'page-fields: %j names no fields',
    (subscribed_fields) => {
      expect(read({ data: [{ ...ours, subscribed_fields }] })).toEqual(
        unclear('own_entry_says_none'),
      );
      expect(read({ data: [{ ...ofPage, subscribed_fields }] })).toEqual(
        unclear('page_entry_says_none'),
      );
      // Of another app they are not ours to know.
      expect(read({ data: [{ ...other, subscribed_fields }] })).toEqual(known());
    },
  );

  it('page-fields: an answer without a list is an error, and never "nothing"', () => {
    for (const body of [{}, { data: {} }, { data: null }, [], null, '', { success: true }]) {
      expect(errorOf(readPageFields.parse(ctx, ask, respond(body)))).toMatchObject(unreadable);
    }
    const paging = respond({ data: [other], paging: 'x' });
    expect(errorOf(readPageFields.parse(ctx, ask, paging))).toMatchObject(unreadable);
    expectSturdy(readPageFields, ask, [
      { data: [other, ours], paging: { cursors: { after: 'Qg' } } },
      { data: [ofPage] },
    ]);
  });

  it.each(['', 'app', '0', '07001'])(
    'page-fields: with %j for the id of our app nothing is asked, and no answer says "nothing"',
    (appId) => {
      const wrong = { ...page, appId };
      expect(() => readPageFields.build(ctx, wrong)).toThrow(TypeError);
      const answer = readPageFields.parse(ctx, wrong, respond({ data: [ours] }));
      expect(errorOf(answer)).toMatchObject(unreadable);
    },
  );

  it('page-fields: 1,000 made answers, and a known one never lacks a field of ours', () => {
    const pick = seeded(7);
    const one = <T>(list: readonly T[]) => list[pick(list.length)] as T;
    const words = ['feed', 'messages', 'mention', 'leadgen', 'calls', 'message_reads'];
    const lists = () =>
      Array.from({ length: pick(4) }, () =>
        pick(12) === 0 ? one([null, 'A b', 7, '']) : one(words),
      );
    const entry = () => ({
      id: one(['7001', 7001, '7002', '3001', '3001', '7003', 'x', undefined]),
      subscribed_fields: pick(6) === 0 ? one([null, undefined, 'feed', {}]) : lists(),
    });
    const counts = { known: 0, unclear: 0 };
    for (let n = 0; n < 1_000; n += 1) {
      const data = Array.from({ length: pick(4) }, entry);
      const paging = one([undefined, undefined, {}, { cursors: { after: 'Qg' } }, next]);
      const seen = read({ data, paging });
      counts[seen.known ? 'known' : 'unclear'] += 1;
      if (!seen.known) continue;
      const having = (id: string) => data.filter((app) => String(app.id) === id);
      const those = having('7001').length > 0 ? having('7001') : having('3001');
      const there = those.flatMap((app) => app.subscribed_fields ?? []);
      const what = JSON.stringify({ data, paging });
      expect(new Set(seen.fields), what).toEqual(new Set(there));
      expect(new Set(on(seen)), what).toEqual(new Set([...there, 'leadgen']));
    }
    expect(Math.min(counts.known, counts.unclear)).toBeGreaterThan(200);
  });
});

describe('what is sent', () => {
  it('page-fields: every field in its order, and leads once', () => {
    expect(on(known())).toEqual(['leadgen']);
    expect(on(known('leadgen'))).toEqual(['leadgen']);
    expect(on(known('leadgen', 'feed'))).toEqual(['leadgen', 'feed']);
    expect(on(known('messages', 'feed'))).toEqual(['messages', 'feed', 'leadgen']);
  });

  it('page-fields: off takes leads alone, and nothing is sent when nothing else is left', () => {
    expect(off(known('messages', 'leadgen', 'feed'))).toEqual(['messages', 'feed']);
    expect(off(known('leadgen', 'feed'))).toEqual(['feed']);
    for (const seen of [known('leadgen'), known()]) {
      const build = () => removeLeadField.build(ctx, { ...page, seen });
      expect(build).toThrow(TypeError);
      expect(build).toThrow('leads are the last field, so they stay');
    }
  });

  it('page-fields: a subscription without success is unknown', () => {
    const input = { ...page, seen: known('feed', 'leadgen') };
    const parse = (body: unknown) => removeLeadField.parse(ctx, input, respond(body));
    for (const success of [true, 'true']) expect(goodOf(parse({ success }))).toEqual({ ok: true });
    for (const body of [{}, { success: false }, { success: 1 }, '']) {
      expect(errorOf(parse(body))).toMatchObject(unreadable);
    }
    expectSturdy(removeLeadField, input, [{ success: true }]);
  });

  it('page-fields: without a reading, or with one of another Page or without an app, it throws', () => {
    expect(() => wire.operations.subscribeLeads?.build(ctx, page)).toThrow(TypeError);
    const seen = known('feed', 'leadgen');
    for (const wrong of [undefined, null, {}, [], 'feed', true]) throwsFor(wrong);
    for (const more of [
      ...[{ identityId: '3002' }, { identityId: undefined }, { appId: '' }, { appId: undefined }],
      ...[{ appId: null }, { appId: 7001 }, { appId: 'app' }],
      ...[{ known: false }, { known: 'true' }, { fields: undefined }, { fields: 'feed' }],
      ...[{ fields: ['feed', 'a,b'] }, { fields: ['feed', ''] }, { fields: ['feed', null] }],
    ]) {
      throwsFor({ ...seen, ...more });
    }
  });

  it('page-fields: a reading of 60,000 ms passes; of 60,001 ms, from the future or without a time it throws', () => {
    const before = (ms: number) => new Date(Date.parse(ctx.now) - ms).toISOString();
    const seen = known('feed', 'leadgen');
    for (const ms of [0, 1, 60_000]) {
      expect(on({ ...seen, at: before(ms) })).toEqual(['feed', 'leadgen']);
      expect(off({ ...seen, at: before(ms) })).toEqual(['feed']);
    }
    for (const at of [before(60_001), before(-1), before(-86_400_000), '', 'now', undefined]) {
      throwsFor({ ...seen, at });
    }
    throwsFor(seen, { ...ctx, now: '' });
  });
});

describe('leadFieldStep', () => {
  it.each<[string[], string, string]>([
    [[], 'send', 'nothing'],
    [['feed'], 'send', 'nothing'],
    [['leadgen'], 'nothing', 'only_ours_left'],
    [['feed', 'leadgen'], 'nothing', 'send'],
  ])('page-fields: after %j', (fields, wishedOn, wishedOff) => {
    expect(leadFieldStep(known(...fields), 'on')).toBe(wishedOn);
    expect(leadFieldStep(known(...fields), 'off')).toBe(wishedOff);
  });
});

describe('no other way to the subscriptions of a Page', () => {
  const root = new URL('../src/', import.meta.url);
  const sources = readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts'))
    .map((file) => [file, readFileSync(new URL(file, root), 'utf8')] as const);
  /** Lines that are no comment. */
  const codeOf = (text: string) => text.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');

  it('page-fields: only one file names the edge, beside the links of the notes', () => {
    const named = sources.filter(([, text]) =>
      /subscribed_apps|subscribed_fields/.test(
        codeOf(text).replaceAll('/docs/graph-api/reference/page/subscribed_apps/', ''),
      ),
    );
    expect(named.map(([file]) => file)).toEqual(['page-fields.ts']);
  });

  it('page-fields: no DELETE is built anywhere', () => {
    expect(sources.length).toBeGreaterThan(30);
    for (const [file, text] of sources) {
      // `DELETED` is a state of an object, and `wire.ts` is the contract, which names every method.
      if (file !== 'wire.ts') expect(codeOf(text), file).not.toMatch(/['"`]delete\b/i);
    }
  });
});

describe('the planted fault write_without_read', () => {
  /** The wire as it was: leads alone, whatever stands there. */
  const planted: Write = {
    ...subscribeLeads,
    build: (at, { identityId }) => {
      const good = subscribeLeads.build(at, { identityId, seen: known() });
      return { ...good, body: '{"subscribed_fields":"leadgen"}' };
    },
  };
  /** Every recorded reading after which a field of another part is no longer sent. */
  const cutsOff = (operation: Write) =>
    [...recorded.keys()]
      .filter((file) => file.startsWith('readPageFields/'))
      .filter((file) => {
        const seen = read(recorded.get(file));
        if (!seen.known) return false;
        const sent = sentBy(operation.build(ctx, { ...page, seen }));
        return seen.fields.some((field) => !sent.includes(field));
      });

  it('page-fields: is found, and the wire as it is has none', () => {
    expect(cutsOff(subscribeLeads)).toEqual([]);
    expect(cutsOff(planted)).toEqual([
      'readPageFields/answer-beside.json',
      'readPageFields/answer-page-id.json',
      'readPageFields/answer.json',
    ]);
  });
});
