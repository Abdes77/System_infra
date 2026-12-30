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
    const count = [...whole.tried].reduce((sum, [key, n]) => sum + (key.includes(' ') ? 0 : n), 0);
    console.info(`${count} mistakes tried, ${Math.round(count / seconds)} a second`);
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
