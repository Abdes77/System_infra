// @vitest-environment node
// Damaged and hostile answers, over all operations: `parse` never throws, never calls something a
// success that lacks what the operation needs, and is never slow.
import { describe, expect, it } from 'vitest';
import { wire } from '../../src/index.ts';
import type { WireAnswer } from '../../src/wire.ts';
import { bytesOf, loadLeadHookFixtures } from '../support.ts';
import {
  answerFault,
  CASES,
  leavesOf,
  type Member,
  member,
  type ParseFixture,
  randomOf,
  response,
  SEED,
  shortest,
  textOf,
  treeOf,
  withAt,
} from './common.ts';

console.log(`harden/answers: seed ${SEED}`);

const run = (
  { operation }: Member,
  { ctx, input, response: own }: ParseFixture,
  body: string | Uint8Array,
  status = 200,
): WireAnswer<unknown> => operation.parse(ctx, input, { ...own, ...response(body, status) });

/** The leads file is no JSON: a file cut at the end of a line is a whole, shorter file. */
const isFile = (fixture: ParseFixture) => treeOf(fixture) === undefined;

describe.each(CASES)('%s', (name, one) => {
  const { answers, errors } = one;

  it('takes no answer that is cut', () => {
    for (const fixture of [...answers, ...errors]) {
      const whole = fixture.response.body;
      const end = Math.min(textOf(fixture.response).trimEnd().length, 2_048);
      for (let length = 0; length < end; length++) {
        const answer = run(one, fixture, whole.slice(0, length));
        const fault = answerFault(name, answer);
        const taken = answer.ok && !isFile(fixture);
        if (fault !== null || taken) {
          throw new Error(`${fixture.file}, ${length} bytes: ${fault ?? 'taken for a success'}`);
        }
      }
    }
  });

  it('takes no random bytes', () => {
    const random = randomOf();
    for (let turn = 0; turn < 600; turn++) {
      const fixture = answers[random(answers.length)] as ParseFixture;
      const body = Uint8Array.from({ length: random(400) }, () => random(256));
      const status = [0, 200, 200, 204, 401, 500, 999][random(7)] as number;
      const answer = run(one, fixture, body, status);
      expect(answerFault(name, answer), `turn ${turn}`).toBeNull();
      expect(answer.ok, `turn ${turn}`).toBe(false);
    }
  });

  it('takes no page of HTML, whatever the status', () => {
    const page = '<!DOCTYPE html><html><body>{"code":0,"data":{}}</body></html>';
    const classes = { 0: 'unknown', 200: 'unknown', 401: 'auth', 502: 'transient', 999: 'unknown' };
    for (const fixture of answers) {
      for (const [status, cls] of Object.entries(classes)) {
        const answer = run(one, fixture, page, Number(status));
        expect(answerFault(name, answer)).toBeNull();
        // The file of leads lacks its columns; every other answer cannot be read.
        expect(answer.ok ? 'success' : answer.error.class, `status ${status}`).toBe(cls);
      }
    }
  });

  it('takes no answer nested 100,000 deep', () => {
    const [open, close] = ['['.repeat(1e5), ']'.repeat(1e5)];
    const fixture = answers[0] as ParseFixture;
    const bodies = [
      open + close,
      open,
      `{"code":0,"data":${open}${close}}`,
      `{"code":0,"data":{"list":${open}${close}}}`,
      `{"code":0,"data":${'{"data":'.repeat(1e5)}0${'}'.repeat(1e5)}}`,
    ];
    for (const body of bodies) {
      const answer = run(one, fixture, body);
      expect(answerFault(name, answer)).toBeNull();
      expect(answer.ok).toBe(false);
    }
  });

  // Every place of every answer, in slices of one case each: an operation with many fields has so
  // many places that one case over all of them came near the time limit. Together the slices are
  // the whole list (checked first).
  const placesOf = () =>
    answers.flatMap((fixture) => {
      const tree = treeOf(fixture);
      if (tree === undefined) return [];
      const places = new Set<string>();
      for (const [path] of leavesOf(tree)) {
        for (let depth = 0; depth <= path.length; depth++) {
          places.add(JSON.stringify(path.slice(0, depth)));
        }
      }
      return [...places].map((place) => ({ fixture, tree, place }));
    });
  const whole = placesOf();
  const SLICE = 32;
  const slices = Array.from({ length: Math.ceil(whole.length / SLICE) }, (_, n) => ({
    part: `${n + 1}`,
    places: whole.slice(n * SLICE, (n + 1) * SLICE),
  }));

  it('the slices below are every place of every answer, each once', () => {
    const named = (list: typeof whole) => list.map((p) => `${p.fixture.file} ${p.place}`);
    expect(named(slices.flatMap((s) => s.places))).toEqual(named(placesOf()));
    expect(new Set(whole.map((p) => p.fixture))).toEqual(
      new Set(answers.filter((fixture) => treeOf(fixture) !== undefined)),
    );
  });

  it.each(slices)(
    'gives whole values or an error for a wrong type in every place (part $part)',
    ({ places }) => {
      const digits = '9'.repeat(1_000);
      const swaps = [
        ...[null, true, false, 0, -1, 1.5, 1e300, '', '0', '000', 'x', ' ', '-1', '1e9', digits],
        ...['\ud83d', 'a\u0000b', '\udc00', [], {}, [null], [[]], [{}], { list: null }, ['\ud83d']],
        ...[JSON.parse('{"__proto__":{"id":"1"}}'), { constructor: 1, length: 3 }],
      ];
      for (const { fixture, tree, place } of places) {
        for (const swap of swaps) {
          const body = JSON.stringify(withAt(tree, JSON.parse(place), swap));
          const answer = run(one, fixture, body);
          const fault = answerFault(name, answer);
          if (fault === null) continue;
          const what = JSON.stringify(swap)?.slice(0, 40);
          throw new Error(`${fixture.file}, ${place} as ${what}: ${fault}`);
        }
      }
    },
  );

  it('finds nothing behind __proto__ or constructor', () => {
    for (const fixture of answers) {
      const tree = treeOf(fixture);
      if (tree === undefined) continue;
      const data = JSON.stringify(tree.data);
      for (const key of ['__proto__', 'constructor', 'prototype']) {
        for (const body of [`{"${key}":{"code":0,"data":${data}}}`, `{"code":{"${key}":0}}`]) {
          expect(run(one, fixture, body).ok, key).toBe(false);
        }
        // `sendResults` needs no data: code 0 is all that its page gives.
        const hidden = run(one, fixture, `{"code":0,"data":{"${key}":${data}}}`);
        expect(hidden.ok, key).toBe(name === 'sendResults');
      }
    }
    expect(({} as Record<string, unknown>).code).toBeUndefined();
  });

  it('counts the last of two equal keys, as every reader of JSON does', () => {
    for (const fixture of answers) {
      const tree = treeOf(fixture);
      if (tree === undefined) continue;
      const data = JSON.stringify(tree.data);
      const bodies = [
        `{"code":0,"data":${data},"code":40002}`,
        `{"code":40002,"data":${data},"code":"0"}`,
        ...(name === 'sendResults' ? [] : [`{"code":0,"data":${data},"data":{}}`]),
      ];
      for (const body of bodies) expect(run(one, fixture, body).ok, body.slice(-20)).toBe(false);
    }
  });
});

// ---------- time ----------

const MB = 1_048_576;
/** `unit` as often as it fits between the two ends. */
const fill = (unit: string, size: number, start: string, end: string): string =>
  start +
  unit.repeat(Math.floor((size - start.length - end.length) / unit.length)).replace(/,$/, '') +
  end;
const list = (unit: string) => (size: number) =>
  fill(unit, size, '{"code":0,"data":{"list":[', ']}}');
const BIG: Record<string, (size: number) => string> = {
  'small numbers': list('1,'),
  'numbers with a power': list('1.5e3,'),
  'long ids as numbers': list('7000000000000000001,'),
  'empty objects': list('{},'),
  'empty texts': list('"",'),
  'one number of digits': (size) => fill('9', size, '{"code":0,"data":', '}'),
  'a code of digits': (size) => fill('9', size, '{"code":', '}'),
  'a fraction of digits': (size) => fill('9', size, '{"code":0,"data":0.', '}'),
  'digits as an id': (size) => fill('9', size, '{"code":0,"data":{"campaign_id":', '}}'),
  'lists in lists': (size) => fill('[', size, '{"code":0,"data":', ''),
  'a message of control characters': (size) =>
    fill('\\u0001', size, '{"code":40002,"message":"', '"}'),
  'a message of half characters': (size) =>
    fill('\\ud83d', size, '{"code":40002,"message":"', '"}'),
};

describe('an answer of the largest size is read in less than a second', () => {
  // One operation per limit; the reading of JSON is the same for all.
  const LIMITS: [string, number][] = [
    ['getAccount', MB],
    ['createCampaign', MB],
    ['listObjects', 4 * MB],
    ['readFigures', 4 * MB],
  ];
  const cases = LIMITS.flatMap(([name, size]) =>
    Object.keys(BIG).map((what) => [name, what, size]),
  );

  it.each(cases as [string, string, number][])('%s: %s', (name, what, size) => {
    const one = member(name);
    const fixture = one.answers[0] as ParseFixture;
    const body = bytesOf((BIG[what] as (size: number) => string)(size));
    let answer: WireAnswer<unknown> | undefined;
    const time = shortest(() => {
      answer = run(one, fixture, body);
    }, 1_000);
    expect(time).toBeLessThan(1_000);
    expect(answer?.ok).toBe(false);
    expect(answerFault(name, answer as WireAnswer<unknown>)).toBeNull();
  });
});

// ---------- the lead hook ----------

describe('leadHook', () => {
  const { verify, read } = wire.leadHook as NonNullable<typeof wire.leadHook>;
  const fixtures = loadLeadHookFixtures();

  it('reads nothing out of a notification that is cut, random, deep or HTML', () => {
    for (const { body } of fixtures) {
      const text = new TextDecoder().decode(body).trimEnd();
      for (let length = 0; length < Math.min(text.length, 2_048); length++) {
        expect(read(bytesOf(text.slice(0, length)))).toBeNull();
      }
    }
    const random = randomOf();
    for (let turn = 0; turn < 600; turn++) {
      expect(read(Uint8Array.from({ length: random(400) }, () => random(256)))).toBeNull();
    }
    expect(read(bytesOf('<html></html>'))).toBeNull();
    expect(read(bytesOf(`{"object":1,"entry":${'['.repeat(1e5)}${']'.repeat(1e5)}}`))).toBeNull();
  });

  it('gives only ids, or nothing, for a wrong type in every place', () => {
    const swaps = [null, true, 0, -1, 1.5, '', '0', '00', 'x', '9'.repeat(1_000), [], {}, [null]];
    for (const fixture of fixtures) {
      if (!('value' in fixture) || fixture.value === null) continue;
      const tree = JSON.parse(
        new TextDecoder().decode(fixture.body).replace(/:\s*(\d{16,})/g, ':"$1"'),
      );
      for (const [path] of leavesOf(tree)) {
        for (const swap of swaps) {
          for (const route of read(bytesOf(JSON.stringify(withAt(tree, path, swap)))) ?? []) {
            for (const id of [route.routeId, ...route.leadIds]) {
              expect(id, `${path}: ${swap}`).toMatch(/^(?!0+$)\d{1,32}$/);
            }
          }
        }
      }
    }
  });

  it('verifies nothing, and does not throw, without a secret or with headers of another kind', () => {
    const signed = fixtures.find((fixture) => 'valid' in fixture && fixture.valid);
    if (signed === undefined || !('valid' in signed)) throw new Error('no signature');
    const { headers, body, secret } = signed;
    expect(verify(headers, body, secret)).toBe(true);
    const [name = '', value = ''] = Object.entries(headers)[0] ?? [];
    // An environment without the variable gives undefined, and a header may come as a list.
    for (const missing of ['', undefined, null, 0]) {
      expect(verify(headers, body, missing as string)).toBe(false);
    }
    for (const wrong of [undefined, null, [value], `${value}\n`, ` ${value}`, value.slice(1)]) {
      expect(verify({ [name]: wrong } as never, body, secret)).toBe(false);
    }
    expect(verify(Object.create(headers), body, secret)).toBe(false);
  });

  it('reads a megabyte of entries in less than a second', () => {
    const entry = '{"id":7300000000000000001,"advertiser_id":7000000000000000001},';
    const bodies = [
      fill(entry, MB, '{"object":1,"entry":[', ']}'),
      BIG['small numbers']?.(MB) ?? '',
    ];
    for (const body of bodies) {
      expect(shortest(() => read(bytesOf(body)), 1_000)).toBeLessThan(1_000);
    }
  });
});
