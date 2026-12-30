// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { type BlindSpotSubject, blindSpotReport, blindSpots, subjectOf } from './blind-spots.ts';
import { toyBlindSpots } from './toy/kit.ts';

const toy = toyBlindSpots();
const started = performance.now();
const whole = blindSpotReport(toy);
const seconds = (performance.now() - started) / 1000;

describe('the toy', () => {
  it('has no blind spot', () => {
    expect(whole.problems).toEqual([]);
  });

  it('had a mistake tried at each operation and each error', () => {
    for (const operation of toy.kit.operations.keys()) {
      expect(whole.tried.get(operation), operation).toBeGreaterThan(0);
    }
    for (const { operation, code } of toy.errors) {
      expect(whole.tried.get(`${operation} error ${code}`), code).toBeGreaterThan(0);
    }
    // One of two that fails is an error too, though the answer is read as a success.
    expect(whole.tried.get('sendResults error BAD_HASH')).toBeGreaterThan(0);
    const count = [...whole.tried].reduce((sum, [key, n]) => sum + (key.includes(' ') ? 0 : n), 0);
    console.info(`${count} mistakes tried, ${Math.round(count / seconds)} a second`);
  });
});

describe('one operation at a time', () => {
  it.each([...toy.kit.operations.keys()])('%s has no blind spot by itself', (operation) => {
    expect(blindSpots(subjectOf(toy, [operation]))).toEqual([]);
  });
});

type Fixture = BlindSpotSubject['fixtures'][number];
type Given = BlindSpotSubject['given'][number];
/** The toy of one operation, with its records and given values changed. */
function planted(
  operation: string,
  change: {
    fixture?: (one: Fixture) => Fixture | null;
    given?: (one: Given) => Given | null;
    more?: (subject: BlindSpotSubject) => Partial<BlindSpotSubject>;
  },
): string[] {
  const subject = subjectOf(toy, [operation]);
  const each = <One>(all: readonly One[], act: (one: One) => One | null = (one) => one) =>
    all.map(act).filter((one): one is One => one !== null);
  const changed = {
    ...subject,
    fixtures: each(subject.fixtures, change.fixture),
    given: each(subject.given, change.given),
  };
  return blindSpots({ ...changed, ...change.more?.(changed) });
}

describe('each planted gap is found', () => {
  it("a fixture's amount set to 0", () => {
    const found = planted('readFigures', {
      given: () => null,
      fixture: (one) =>
        one.kind !== 'answer'
          ? one
          : {
              ...one,
              value: (one.value as object[]).map((row) => ({ ...row, spendMinor: 0 })),
            },
    });
    expect(found).toContain(
      'readFigures: nobody probed "[].spendMinor": every answer and every `given` has it as null, 0 or empty',
    );
  });

  it('the second page taken out of given', () => {
    const found = planted('listAccounts', {
      fixture: (one) => (one.name === 'listAccounts/answer.json' ? null : one),
      given: (one) => ({ ...one, value: { ...(one.value as object), nextCursor: null } }),
    });
    expect(found).toContain(
      'listAccounts: nobody probed "nextCursor": every answer and every `given` has it as null, 0 or empty',
    );
  });

  it('an error whose wait nobody compares', () => {
    const found = planted('createAdGroup', {
      more: ({ errors }) => ({ errors: errors.filter(({ code }) => code !== 'TOO_MANY_CALLS') }),
    });
    expect(found).toContain(
      'createAdGroup, error: TOO_MANY_CALLS.retryAfterMs, retryAfterMs: nobody notices it',
    );
  });

  it('a needless unread entry, one that fits nothing and one without a reason', () => {
    const found = planted('toyAds.extra', {
      more: ({ unread }) => ({
        unread: {
          'toyAds.extra': [
            ...(unread['toyAds.extra'] ?? []),
            { path: 'answer.body.balance_minor', reason: 'planted' },
            { path: 'answer.body.nothing', reason: ' ' },
          ],
        },
      }),
    });
    expect(found).toEqual([
      'unread: toyAds.extra "answer.body.nothing" has no reason',
      'unread: toyAds.extra answer.body.balance_minor is noticed all the same',
      'unread: toyAds.extra answer.body.nothing fits no member',
    ]);
  });

  it('a member nobody reads and nobody listed', () => {
    const found = planted('toyAds.extra', { more: () => ({ unread: {} }) });
    expect(found).toEqual(['toyAds.extra, answer: body.currency, renamed: nobody notices it']);
  });

  it('an amount that only a fixture has which is not held', () => {
    const name = 'readFigures/answer.json';
    const found = planted('readFigures', {
      given: (one) => ({ ...one, value: (one.value as object[]).map(() => ({ spendMinor: 0 })) }),
      more: () => ({ notHeld: { [name]: 'planted' } }),
    });
    expect(found).toContain(
      'readFigures: nobody probed "[].spendMinor": every answer and every `given` has it as null, 0 or empty',
    );
  });

  it("another message than the platform's, where a message is all that is asked for", () => {
    const reader = 'toyAds.extra';
    const found = planted(reader, {
      more: ({ errors }) => ({ errors: errors.map(({ message: _message, ...rest }) => rest) }),
    });
    expect(found).toEqual([
      'toyAds.extra, error: TOKEN_EXPIRED.message, message: nobody notices it',
    ]);
  });

  it('an operation without any probe', () => {
    const found = planted('toyAds.extra', {
      fixture: (one) => (one.kind === 'answer' ? null : one),
      given: () => null,
    });
    expect(found).toContain(
      'toyAds.extra: nobody probed it: it needs a build, and an answer or a `given` value',
    );
  });
});

describe('texts as the real wires write them', () => {
  const OPERATION = 'listRows';
  const cursor = Buffer.from('g1.row.7117').toString('base64url');
  const input = { rowId: '5001', groupId: '6001', cursor };
  const [base] = toy.fixtures;
  const ctx = { ...(base as Fixture).ctx, accountId: '1001', managerId: null, identityId: null };
  const query = 'SELECT row.id FROM row WHERE row.group = 6001 AND row.id > 7117';
  const url = [
    'https://ads.toy.example/v1/act_1001/(row:urn%3Atoy%3Arow%3A5001)/groups%2F6001%2Frows%2F5001',
    `?rows=List(urn%3Atoy%3Arow%3A5001)&query=${encodeURIComponent(query)}&page=41`,
    '&range=(start:(year:2026,month:1))',
  ].join('');
  const request = { method: 'GET' as const, url, headers: {}, secrets: [] };

  /** Every address the speaker was asked to hear. */
  function addresses(asked: Readonly<Record<string, unknown>>): Set<string> {
    const heard = new Set<string>();
    const fixture = { ...(base as Fixture), operation: OPERATION, ctx, input: asked };
    const build = { ...fixture, name: `${OPERATION}/build.json`, kind: 'build' as const, request };
    blindSpots({
      ...subjectOf(toy, []),
      kit: {
        operations: new Map([
          [
            OPERATION,
            {
              effect: 'read' as const,
              build: () => request,
              parse: () => ({ ok: true as const, value: null }),
            },
          ],
        ]),
        sameRequest: {},
      },
      fixtures: [{ ...build, response: null, value: null, error: null }],
      speakerFor: () => ({
        platform: 'google',
        hear: (one) => {
          heard.add(one.url);
          throw new Error('only listens');
        },
        say: () => {
          throw new Error('says nothing');
        },
      }),
    });
    return heard;
  }
  const heard = addresses(input);

  it.each([
    ['an id behind act_', 'act_1001', 'act_2112'],
    ['the first id of a path of two', 'groups%2F6001', 'groups%2F7112'],
    ['the second id of a path of two', 'rows%2F5001', 'rows%2F6112'],
    [
      'an id in a record of the path',
      '(row:urn%3Atoy%3Arow%3A5001)',
      '(row:urn%3Atoy%3Arow%3A6112)',
    ],
    [
      'an id in a list, its signs bare',
      'List(urn%3Atoy%3Arow%3A5001)',
      'List(urn%3Atoy%3Arow%3A6112)',
    ],
    ['an id in a query of words', '%206001%20', '%207112%20'],
    ["the platform's cursor in ours of base64", '7117', '8228'],
    ['a member of a record', 'month:1', 'month_x:1'],
  ])('%s is spoiled, and nothing else', (_what, right, wrong) => {
    expect([...heard]).toContain(url.replace(right, wrong));
  });

  it('a page that stands in our cursor among other words is dropped', () => {
    expect([...addresses({ ...input, cursor: 'manual:41' })]).toContain(
      url.replace('&page=41', ''),
    );
  });
});
