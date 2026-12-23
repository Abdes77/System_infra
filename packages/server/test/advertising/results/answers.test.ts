import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  type BatchAnswer,
  type RowAnswer,
  readAnswer,
  type SendOutcome,
  type SentRow,
} from '../../../src/advertising/results/answers.ts';
import { mayRepeat } from '../../../src/advertising/results/rules.ts';
import type {
  ResultPlatform,
  SendResultsOutput,
  WireError,
  WireErrorClass,
} from '../../../src/advertising/results/wire-shape.ts';
import { factsOf, type ResultAttack, resultAttack } from './attacks/cases.ts';

const NOW = '2026-07-01T12:00:00.000Z';
const at = (minutes: number) => new Date(Date.parse(NOW) + minutes * 60_000).toISOString();
const PLATFORMS = ['google', 'meta', 'microsoft', 'tiktok', 'linkedin'] as const;

const row = (key: string, more: Partial<SentRow> = {}): SentRow => ({
  key,
  attempt: 1,
  looks: 0,
  maybeTakenBefore: null,
  repeatAllowed: true,
  batchSize: null,
  ...more,
});
const rowsOf = (count: number, more: Partial<SentRow> = {}) =>
  Array.from({ length: count }, (_, i) => row(`k${i + 1}`, more));
const error = (
  kind: WireErrorClass,
  code: string,
  outcome: WireError['outcome'] = 'not_applied',
  retryAfterMs: number | null = null,
): WireError => ({ class: kind, code, message: 'secret text', retryAfterMs, field: null, outcome });
const ok = (...errors: (WireError | null)[]): SendOutcome => ({
  kind: 'ok',
  value: errors.map((one, i) => ({ key: `k${i + 1}`, error: one })),
});
const request = (one: WireError): SendOutcome => ({ kind: 'error', error: one });
const notSent = (reason: string, retryAfterMs: number | null = null): SendOutcome => ({
  kind: 'not_sent',
  reason,
  retryAfterMs,
});
const read = (
  platform: ResultPlatform,
  rows: SentRow[],
  outcome: SendOutcome,
  targetThere?: boolean,
): BatchAnswer =>
  readAnswer({
    platform,
    rows,
    outcome,
    now: NOW,
    ...(targetThere === undefined ? {} : { targetThere }),
  });
const states = (answer: BatchAnswer) => answer.rows.map((one) => one.state);

/** The two rows of the table tests: never in question, and in question since before. */
const BEFORE = '2026-07-01T11:55:00.000Z';
const two = (more: Partial<SentRow> = {}) => rowsOf(2, more);
const both = (
  platform: ResultPlatform,
  outcome: SendOutcome,
  more: Partial<SentRow> = {},
  targetThere?: boolean,
) => ({
  never: read(platform, two(more), outcome, targetThere),
  was: read(platform, two({ attempt: 2, maybeTakenBefore: BEFORE, ...more }), outcome, targetThere),
});
/** The same for the first row, the second untouched by it (an entry of its own). */
const entry = (platform: ResultPlatform, one: WireError, targetThere?: boolean) =>
  both(platform, ok(one, null), {}, targetThere);
const first = (answer: BatchAnswer) => answer.rows[0] as RowAnswer;

describe('the table of Q41.1716, a line each, never in question and in question', () => {
  it('ok, an entry without error: sent', () => {
    const { never, was } = both('google', ok(null, null));
    expect([...states(never), ...states(was)]).toEqual(['sent', 'sent', 'sent', 'sent']);
    expect(first(never)).toMatchObject({ readyAt: null, counted: true, error: null });
  });

  it('ok, an entry not_processed or batch_rejected: ready at once, not counted', () => {
    for (const code of ['not_processed', 'batch_rejected']) {
      const { never, was } = both(
        'google',
        ok(error('invalid', 'INVALID_GCLID'), error('rate', code)),
      );
      expect(never.rows[1]).toMatchObject({ state: 'ready', readyAt: NOW, counted: false });
      expect(was.rows[1]).toMatchObject({ state: 'doubt', readyAt: NOW, counted: false });
      expect(never.noteRateMs).toBeNull();
    }
  });

  it('an entry invalid, policy or notFound with not_applied: refused with the code', () => {
    for (const kind of ['invalid', 'policy', 'notFound'] as const) {
      const { never, was } = entry('google', error(kind, 'SOME_CODE'));
      expect(first(never)).toMatchObject({ state: 'refused', reason: 'SOME_CODE' });
      expect(first(never).error).toEqual({ class: kind, code: 'SOME_CODE', field: null });
      expect(first(was).state).toBe('unsure');
    }
  });

  it('an entry too_old, in_future or no_match_key: skipped', () => {
    for (const [code, reason] of [
      ['too_old', 'too_old'],
      ['in_future', 'in_future'],
      ['no_match_key', 'no_id'],
      ['no_identifier', 'no_id'],
    ] as const) {
      const platform = code === 'no_identifier' ? 'meta' : 'google';
      const { never, was } = entry(platform, error('invalid', code));
      expect(first(never)).toMatchObject({ state: 'skipped', reason, counted: false });
      expect(first(was)).toMatchObject({ state: 'unsure', reason });
    }
  });

  it('Microsoft 5615 and Google too new: ready after 2 and 6 hours, not counted', () => {
    for (const [platform, kind, code, hours] of [
      ['microsoft', 'invalid', '5615', 2],
      ['google', 'rate', 'CONVERSION_ACTION_TOO_RECENTLY_CREATED', 6],
    ] as const) {
      const { never, was } = entry(platform, error(kind, code));
      expect(first(never)).toMatchObject({
        state: 'ready',
        readyAt: at(hours * 60),
        counted: false,
      });
      expect(first(was)).toMatchObject({ state: 'doubt', readyAt: at(hours * 60) });
      expect(never.noteRateMs).toBeNull();
    }
  });

  it('one entry with class permission, the others not_processed: that row waits', () => {
    const { never, was } = both(
      'google',
      ok(error('permission', 'TERMS'), error('rate', 'not_processed')),
    );
    expect(first(never)).toMatchObject({ state: 'waiting', reason: 'account', readyAt: at(60) });
    expect(never.rows[1]).toMatchObject({ state: 'ready', counted: false, readyAt: NOW });
    expect(states(was)).toEqual(['waiting', 'doubt']);
  });

  it('an error of the request invalid, policy or conflict: halved', () => {
    for (const kind of ['invalid', 'policy', 'conflict'] as const) {
      const { never, was } = both('google', request(error(kind, 'BAD')));
      expect(first(never)).toMatchObject({
        state: 'ready',
        readyAt: NOW,
        batchSize: 1,
        counted: false,
      });
      expect(first(was)).toMatchObject({ state: 'doubt', batchSize: 1 });
      const unknown = read('meta', rowsOf(200), request(error(kind, '100', 'unknown')));
      expect(first(unknown)).toMatchObject({ state: 'doubt', batchSize: 100, counted: false });
      const no = read(
        'linkedin',
        two({ repeatAllowed: false }),
        request(error(kind, 'X', 'unknown')),
      );
      expect(states(no)).toEqual(['unsure', 'unsure']);
    }
  });

  it('a batch of 200 is halved down to 1 in 8 sends, the one of 200 included', () => {
    let size = 200;
    let sends = 1;
    while (size > 1) {
      size = first(read('google', rowsOf(size), request(error('invalid', 'BAD')))).batchSize ?? 0;
      sends += 1;
    }
    expect([size, sends]).toEqual([1, 8]);
  });

  it('the same in a batch of one: the target is looked for, then refused with our_mistake', () => {
    const one = rowsOf(1);
    const outcome = request(error('invalid', 'BAD'));
    expect(read('google', one, outcome).askTarget).toBe(true);
    const there = read('google', one, outcome, true);
    expect(first(there)).toMatchObject({ state: 'refused', reason: 'BAD' });
    expect(there.alarms).toEqual(['our_mistake']);
    const was = read('google', rowsOf(1, { attempt: 2, maybeTakenBefore: BEFORE }), outcome, true);
    expect(first(was).state).toBe('unsure');
    const unknown = read('meta', one, request(error('invalid', '100', 'unknown')));
    expect(first(unknown)).toMatchObject({ state: 'doubt', counted: true, readyAt: at(5) });
    expect(unknown.askTarget).toBe(false);
    const last = rowsOf(1, { repeatAllowed: false });
    expect(first(read('meta', last, request(error('invalid', '100', 'unknown')))).state).toBe(
      'unsure',
    );
  });

  it('notFound, 5314, 5606, LinkedIn 400 alone: is the target gone?', () => {
    const cases: [ResultPlatform, SendOutcome, number][] = [
      ['google', request(error('notFound', 'NOT_FOUND')), 2],
      ['google', ok(error('notFound', 'A'), error('notFound', 'B')), 2],
      ['microsoft', ok(error('notFound', '5314'), null), 2],
      ['microsoft', ok(error('invalid', '5606'), null), 2],
      ['linkedin', request(error('invalid', '400')), 1],
    ];
    for (const [platform, outcome, count] of cases) {
      expect(read(platform, rowsOf(count), outcome).askTarget).toBe(true);
      const gone = read(platform, rowsOf(count), outcome, false);
      expect(first(gone)).toMatchObject({ state: 'ready', reason: 'target_gone' });
      expect(gone.askTarget).toBe(false);
      const was = read(
        platform,
        rowsOf(count, { attempt: 2, maybeTakenBefore: BEFORE }),
        outcome,
        false,
      );
      expect(first(was)).toMatchObject({ state: 'unsure', reason: 'target_gone' });
    }
    // Still there: as `invalid`.
    const there = read('google', rowsOf(2), request(error('notFound', 'NOT_FOUND')), true);
    expect(first(there)).toMatchObject({ state: 'ready', batchSize: 1, counted: false });
  });

  it('transient or billing with not_applied: waits that do not count; billing alarms', () => {
    const billing = both('google', request(error('billing', 'B')));
    expect(first(billing.never)).toMatchObject({
      state: 'waiting',
      reason: 'billing',
      readyAt: at(24 * 60),
      counted: false,
      looks: 1,
    });
    expect(billing.never.alarms).toEqual(['billing']);
    expect(first(billing.was).state).toBe('waiting');
    const down = both('google', request(error('transient', 'T')));
    expect(first(down.never)).toMatchObject({ state: 'ready', readyAt: at(60), counted: false });
    expect(first(down.was).state).toBe('doubt');
  });

  it('a class rate or quota, or not_sent paced: after the wait, at least a minute', () => {
    for (const kind of ['rate', 'quota'] as const) {
      const { never, was } = both('tiktok', request(error(kind, 'R', 'not_applied', 1000)));
      expect(first(never)).toMatchObject({ state: 'ready', readyAt: at(1), counted: false });
      expect(first(was).state).toBe('doubt');
      expect(never.noteRateMs).toBe(60_000);
    }
    const each = both('google', ok(error('rate', 'A', 'not_applied', 120_000), null));
    expect([first(each.never).readyAt, each.never.noteRateMs]).toEqual([at(2), 120_000]);
    const paced = both('tiktok', notSent('paced', 180_000));
    expect(first(paced.never)).toMatchObject({ state: 'ready', readyAt: at(3), counted: false });
    expect(first(paced.was).state).toBe('doubt');
  });

  it('a wait of years, or one no date can hold: a day at most', () => {
    for (const wait of [999_999_999_000, Number.MAX_SAFE_INTEGER]) {
      const named = read('google', two(), request(error('rate', 'R', 'not_applied', wait)));
      expect([first(named).readyAt, named.noteRateMs]).toEqual([at(24 * 60), 24 * 3_600_000]);
      expect(first(read('google', two(), notSent('paced', wait))).readyAt).toBe(at(24 * 60));
    }
  });

  it('a class auth or permission, or not_sent sign_in_again: waiting for the account', () => {
    for (const outcome of [
      request(error('auth', '190')),
      request(error('permission', '10')),
      notSent('sign_in_again'),
    ]) {
      const { never, was } = both('google', outcome);
      expect(first(never)).toMatchObject({ state: 'waiting', reason: 'account', looks: 1 });
      expect(first(never).takenCleared).toBe(true);
      expect(first(was)).toMatchObject({ state: 'waiting', takenCleared: false });
    }
    const unknown = read('meta', two(), request(error('auth', '190', 'unknown')));
    expect(first(unknown)).toMatchObject({ state: 'waiting', takenCleared: false });
  });

  it('not_sent platform_stopped, feature_off, not_available: ready after 1 hour', () => {
    for (const reason of ['platform_stopped', 'feature_off', 'not_available', 'something_new']) {
      const { never, was } = both('google', notSent(reason));
      expect(first(never)).toMatchObject({ state: 'ready', readyAt: at(60), counted: false });
      expect(first(was)).toMatchObject({ state: 'doubt', readyAt: at(60), counted: false });
    }
  });

  it('not_sent no_account, wrong_account: skipped account_moved, alarm', () => {
    for (const reason of ['no_account', 'wrong_account']) {
      const { never, was } = both('google', notSent(reason));
      expect(first(never)).toMatchObject({ state: 'skipped', reason: 'account_moved' });
      expect(first(was)).toMatchObject({ state: 'unsure', reason: 'account_moved' });
      expect(never.alarms).toEqual(['account_moved']);
    }
  });

  it('lost, an unknown outcome, count_mismatch, the sweep of sending: doubt, later each time', () => {
    for (const outcome of [
      { kind: 'lost', code: 'timeout' } as const,
      request(error('unknown', 'X', 'unknown')),
      ok(
        error('unknown', 'count_mismatch', 'unknown'),
        error('unknown', 'count_mismatch', 'unknown'),
      ),
    ]) {
      const { never, was } = both('google', outcome);
      expect(first(never)).toMatchObject({ state: 'doubt', readyAt: at(5), counted: true });
      expect(first(never).takenCleared).toBe(false);
      expect(first(was)).toMatchObject({ state: 'doubt', readyAt: at(60) });
      const no = read('linkedin', two({ repeatAllowed: false }), outcome);
      expect(states(no)).toEqual(['unsure', 'unsure']);
      expect(first(no).reason).toBe(outcome.kind === 'lost' ? 'lost_answer' : 'unknown_answer');
    }
  });

  it('build throws: halved; in a batch of one refused with our_mistake', () => {
    const { never, was } = both('google', { kind: 'build_threw' });
    expect(first(never)).toMatchObject({ state: 'ready', batchSize: 1, counted: false });
    expect(first(was).state).toBe('doubt');
    const one = read('google', rowsOf(1), { kind: 'build_threw' });
    expect(first(one)).toMatchObject({ state: 'refused', reason: 'build_threw' });
    expect([one.alarms, one.askTarget]).toEqual([['our_mistake'], false]);
  });

  it('at 8 counted attempts: refused gave_up, or unsure in question, with an alarm', () => {
    const outcome = request(error('auth', 'A'));
    const never = read('google', rowsOf(1, { attempt: 8 }), outcome);
    expect(first(never)).toMatchObject({ state: 'refused', reason: 'gave_up' });
    const was = read('google', rowsOf(1, { attempt: 8, maybeTakenBefore: BEFORE }), outcome);
    expect(first(was)).toMatchObject({ state: 'unsure', reason: 'attempts' });
    expect([never.alarms, was.alarms]).toEqual([['gave_up'], ['gave_up']]);
  });

  it('an answer that is not one for this batch is doubt for all of it', () => {
    const value: SendResultsOutput = [
      { key: 'k1', error: null },
      { key: 'k1', error: null },
    ];
    const answer = read('google', two(), { kind: 'ok', value });
    expect(states(answer)).toEqual(['doubt', 'doubt']);
  });
});

describe('a generated table', () => {
  const CLASSES: WireErrorClass[] = [
    'auth',
    'permission',
    'rate',
    'quota',
    'policy',
    'billing',
    'invalid',
    'notFound',
    'conflict',
    'transient',
    'unknown',
  ];
  const CODES = [
    'x',
    'not_processed',
    'batch_rejected',
    'too_old',
    'no_identifier',
    'count_mismatch',
    '5314',
    '5615',
    '400',
    'CONVERSION_ACTION_TOO_RECENTLY_CREATED',
  ];

  const outcomes = (size: number): SendOutcome[] => {
    const all: SendOutcome[] = [
      { kind: 'lost', code: 'x' },
      { kind: 'build_threw' },
      ...['paced', 'sign_in_again', 'feature_off', 'wrong_account', 'else'].map((reason) =>
        notSent(reason),
      ),
    ];
    for (const kind of CLASSES) {
      for (const code of CODES) {
        for (const outcome of ['not_applied', 'unknown'] as const) {
          const one = error(kind, code, outcome);
          const others = Array.from({ length: size }, () => one);
          all.push(request(one), ok(...others));
          if (size > 1) all.push(ok(one, ...others.slice(1).map(() => null)));
        }
      }
    }
    return all;
  };

  it('never ends a row in question as ready, refused or skipped, and clears no doubt on unknown', () => {
    const wrong: string[] = [];
    for (const size of [1, 2, 200]) {
      const all = outcomes(size);
      for (const platform of PLATFORMS) {
        for (const before of [null, BEFORE]) {
          for (const repeatAllowed of [true, false]) {
            const rows = rowsOf(size, { maybeTakenBefore: before, repeatAllowed });
            for (const outcome of all) {
              for (const there of [undefined, true, false]) {
                const answer = read(platform, rows, outcome, there);
                const unknown =
                  outcome.kind === 'lost' ||
                  (outcome.kind === 'error' && outcome.error.outcome === 'unknown');
                answer.rows.forEach((one, i) => {
                  const own = outcome.kind === 'ok' ? outcome.value[i]?.error : undefined;
                  const doubtful = before !== null || unknown || own?.outcome === 'unknown';
                  const ended = ['ready', 'refused', 'skipped'].includes(one.state);
                  const bad =
                    one.key !== `k${i + 1}` ||
                    (doubtful && (ended || one.takenCleared)) ||
                    // Nothing is due in the past.
                    (one.readyAt !== null && one.readyAt < NOW);
                  if (bad)
                    wrong.push(`${platform} ${size} ${JSON.stringify(outcome).slice(0, 200)}`);
                });
              }
            }
          }
        }
      }
    }
    expect(wrong.slice(0, 5)).toEqual([]);
  }, 30_000);

  it('never refuses a row for 40 answers transient or billing with not_applied', () => {
    for (const platform of PLATFORMS) {
      for (const kind of ['transient', 'billing'] as const) {
        let one = row('k1');
        for (let i = 0; i < 40; i += 1) {
          // The claim adds an attempt; an outcome that does not count takes it back.
          const answer = first(read(platform, [one], request(error(kind, 'x'))));
          expect(answer.state).toBe(kind === 'billing' ? 'waiting' : 'ready');
          expect(answer.counted).toBe(false);
          one = { ...one, looks: answer.looks };
        }
        expect(one.looks).toBe(40);
      }
    }
  });

  it('follows the table of default 31 for transient and billing with unknown to its end', () => {
    const cases: [ResultPlatform, boolean][] = [
      ['google', true],
      ['meta', true],
      ['tiktok', true],
      ['microsoft', true],
      ['microsoft', false],
      ['linkedin', false],
    ];
    for (const [platform, repeatAllowed] of cases) {
      for (const kind of ['transient', 'billing'] as const) {
        const seen: string[] = [];
        let one = row('k1', { repeatAllowed });
        let now = NOW;
        for (let attempt = 1; attempt <= 9; attempt += 1) {
          const answer = readAnswer({
            platform,
            rows: [{ ...one, attempt }],
            outcome: request(error(kind, 'x', 'unknown')),
            now,
          }).rows[0] as RowAnswer;
          seen.push(answer.state);
          if (answer.readyAt === null) break;
          expect(answer.counted).toBe(true);
          if (attempt <= 4) {
            expect(answer.readyAt).toBe(at([5, 65, 425, 1145][attempt - 1] as number));
          }
          now = answer.readyAt;
          one = { ...one, maybeTakenBefore: NOW };
        }
        expect(seen).toEqual(repeatAllowed ? [...Array(7).fill('doubt'), 'unsure'] : ['unsure']);
      }
    }
  });
});

describe('the fixtures of the wires', () => {
  interface Expected {
    askTarget: boolean;
    rows: string[];
  }
  const expected = JSON.parse(
    readFileSync(new URL('./answers-expected.json', import.meta.url), 'utf8'),
  ) as Record<string, Expected>;
  const found: string[] = [];

  /** Each wire writes what it expects of its parser under a name of its own. */
  interface Fixture {
    input: { results: Sent[] } | Sent[];
    value?: SendResultsOutput;
    error?: WireError;
    expected?: Answered;
    result?: Answered;
    answer?: Answered;
  }
  type Sent = { key: string; clickIds?: { msclkid?: string | null } };
  type Answered = { value?: SendResultsOutput; error?: WireError };
  const fixtureOf = (platform: ResultPlatform, name: string): Fixture =>
    JSON.parse(
      readFileSync(
        new URL(
          `../../../../ads-wire-${platform}/test/fixtures/sendResults/${name}`,
          import.meta.url,
        ),
        'utf8',
      ),
    );
  /** The answer of a fixture for rows as its input has them; Q41.1717 says which may go twice. */
  const readFixture = (platform: ResultPlatform, name: string, more: Partial<SentRow> = {}) => {
    const fixture = fixtureOf(platform, name);
    const answered = fixture.expected ?? fixture.answer ?? fixture.result ?? fixture;
    const outcome: SendOutcome = answered.value
      ? { kind: 'ok', value: answered.value }
      : { kind: 'error', error: answered.error as WireError };
    const results = Array.isArray(fixture.input) ? fixture.input : fixture.input.results;
    const rows = results.map(({ key, clickIds }) =>
      row(key, {
        repeatAllowed:
          platform === 'microsoft' ? Boolean(clickIds?.msclkid) : platform !== 'linkedin',
        ...more,
      }),
    );
    return read(platform, rows, outcome);
  };

  for (const platform of PLATFORMS) {
    const folder = fileURLToPath(
      new URL(`../../../../ads-wire-${platform}/test/fixtures/sendResults/`, import.meta.url),
    );
    for (const name of readdirSync(folder).filter((one) => /^(answer|error).*\.json$/.test(one))) {
      const id = `${platform}/${name}`;
      found.push(id);
      it(id, () => {
        const answer = readFixture(platform, name);
        expect({
          askTarget: answer.askTarget,
          rows: answer.rows.map((one) =>
            [one.key, one.state, one.reason].filter(Boolean).join(' '),
          ),
        }).toEqual(expected[id]);
        expect(JSON.stringify(answer)).not.toContain('message');
      });
    }
  }

  it('has an entry for every fixture and no other', () => {
    expect(Object.keys(expected).sort()).toEqual(found.sort());
  });

  const was = { attempt: 2, maybeTakenBefore: BEFORE };
  const hashesOnly = { repeatAllowed: false };
  const told = (answer: BatchAnswer) =>
    answer.rows.map((one) => [one.state, one.reason].filter(Boolean).join(' '));

  it('Google too new, with an event named or not: 6 hours, not counted, no rate to note', () => {
    for (const name of ['error-too-new.json', 'error-too-new-event.json']) {
      const answer = readFixture('google', name);
      expect(answer.noteRateMs).toBeNull();
      for (const one of answer.rows) {
        expect(one).toMatchObject({ state: 'ready', readyAt: at(6 * 60), counted: false });
      }
    }
    // A real rate is noted.
    expect(readFixture('google', 'error-rate-minute.json').noteRateMs).toBe(60_000);
  });

  it('Google names destination and event: the request is wrong, no row is blamed', () => {
    const answer = readFixture('google', 'error-destination-and-event.json');
    for (const one of answer.rows) {
      expect(one).toMatchObject({ state: 'ready', readyAt: NOW, counted: false, batchSize: 1 });
    }
  });

  it('Google 409 ABORTED may be sent again: it waits like a platform that is down', () => {
    const { answer } = JSON.parse(
      readFileSync(
        new URL(
          '../../../../ads-wire-google/test/fixtures/errors/error-409-without-failure.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ) as { answer: { error: WireError } };
    expect(answer.error).toMatchObject({ class: 'conflict', code: 'ABORTED' });
    for (const size of [1, 2]) {
      const never = read('google', rowsOf(size), request(answer.error));
      expect([never.askTarget, never.alarms]).toEqual([false, []]);
      expect(first(never)).toMatchObject({
        state: 'ready',
        readyAt: at(60),
        counted: false,
        looks: 1,
        batchSize: null,
        takenCleared: true,
      });
      const before = read('google', rowsOf(size, was), request(answer.error));
      expect(first(before)).toMatchObject({ state: 'doubt', takenCleared: false });
    }
    // Any other conflict stays one.
    const other = read('google', rowsOf(1), request(error('conflict', 'ALREADY_EXISTS')));
    expect(other.askTarget).toBe(true);
  });

  it('Google terms on one entry: that row waits, the other is ready, in doubt when in question', () => {
    for (const repeat of [{}, hashesOnly]) {
      const never = readFixture('google', 'answer-terms.json', repeat);
      expect(told(never)).toEqual(['waiting account', 'ready']);
      expect(never.rows[1]).toMatchObject({ readyAt: NOW, counted: false });
      const before = readFixture('google', 'answer-terms.json', { ...was, ...repeat });
      expect(told(before)).toEqual(['waiting account', 'doubt']);
      expect(before.rows.map((one) => one.takenCleared)).toEqual([false, false]);
      expect(never.noteRateMs).toBeNull();
    }
  });

  it('Microsoft 5615 without a named entry: 2 hours in doubt with a msclkid, else unsure', () => {
    const name = 'answer-error-without-index.json';
    for (const more of [{}, was]) {
      const answer = readFixture('microsoft', name, more);
      expect(told(answer)).toEqual([
        'doubt',
        more === was ? 'unsure no_consent' : 'refused no_consent',
        'doubt',
      ]);
      expect(answer.rows[0]).toMatchObject({
        readyAt: at(120),
        counted: false,
        takenCleared: false,
      });
      const hashed = readFixture('microsoft', name, { ...more, ...hashesOnly });
      expect(told(hashed)).toEqual([
        'unsure unknown_answer',
        more === was ? 'unsure no_consent' : 'refused no_consent',
        'unsure unknown_answer',
      ]);
    }
  });

  it('a fault of the whole request beside a refusal of the wire: the account waits', () => {
    for (const repeat of [{}, hashesOnly]) {
      const never = readFixture('microsoft', 'error-fault-for-all.json', repeat);
      expect(told(never)).toEqual(['waiting account', 'refused no_consent', 'waiting account']);
      const before = readFixture('microsoft', 'error-fault-for-all.json', { ...was, ...repeat });
      expect(told(before)).toEqual(['waiting account', 'unsure no_consent', 'waiting account']);
      expect(before.rows[0]?.takenCleared).toBe(false);
    }
  });

  it('knows every code with which the wires of Google and Microsoft refuse a result', () => {
    for (const [platform, count] of [
      ['google', 7],
      ['microsoft', 8],
    ] as const) {
      const source = readFileSync(
        new URL(`../../../../ads-wire-${platform}/src/results.ts`, import.meta.url),
        'utf8',
      );
      const codes = new Set(
        [...source.matchAll(/\brefus(?:al|ed)\(\s*'(\w+)'/g)].map((match) => match[1] as string),
      );
      expect(codes.size).toBe(count);
      for (const code of codes) {
        // Only a refusal that the table knows as the wire's own is not an attempt.
        const answer = read(platform, rowsOf(1), ok(error('invalid', code)));
        expect([code, answer.rows[0]?.counted]).toEqual([code, false]);
      }
    }
  });
});

/** The call `n` of a case. */
const call = (attack: ResultAttack, n = 1): BatchAnswer => {
  const facts = factsOf(attack, 'readAnswer', n) as unknown as Parameters<typeof readAnswer>[0] & {
    targetThere: boolean | null;
  };
  const { targetThere, ...input } = facts;
  return readAnswer({ ...input, ...(targetThere === null ? {} : { targetThere }) });
};
const byKey = (answer: BatchAnswer, key: string) =>
  answer.rows.find((one) => one.key === key) as RowAnswer;
const all = (answer: BatchAnswer, want: Partial<RowAnswer>, from = 0, to = answer.rows.length) => {
  expect(answer.rows.slice(from, to).length).toBeGreaterThan(0);
  for (const one of answer.rows.slice(from, to)) expect(one).toMatchObject(want);
};
const hour = (day: number, time: string) => `2026-07-0${day}T${time}:00.000Z`;

/** Twelve hours down, or two days without a way to pay: each call of a case, then `sent`. */
const inDoubtUntil = (attack: ResultAttack, waits: string[]) => {
  waits.forEach((readyAt, i) => {
    all(call(attack, i + 1), { state: 'doubt', readyAt, counted: true, takenCleared: false });
  });
};
const DOWN = [hour(1, '12:05'), hour(1, '13:05'), hour(1, '19:05'), hour(2, '07:05')];
const downThenSent = (attack: ResultAttack) => {
  inDoubtUntil(attack, DOWN);
  all(call(attack, 5), { state: 'sent' });
};
const unpaidThenSent = (attack: ResultAttack) => {
  for (const [n, readyAt] of [
    [1, hour(2, '12:00')],
    [2, hour(3, '12:00')],
  ] as const) {
    all(call(attack, n), {
      state: 'waiting',
      reason: 'billing',
      readyAt,
      counted: false,
      looks: n,
      takenCleared: true,
    });
  }
  all(call(attack, 3), { state: 'sent' });
};

describe('attack cases', () => {
  const badOneOfMany = (attack: ResultAttack, want: Partial<RowAnswer>) => {
    const answer = call(attack);
    expect(answer.rows).toHaveLength(200);
    expect(byKey(answer, 'k1')).toMatchObject(want);
    return answer;
  };

  it('twice-55: 200 rows with one bad one at Google', () => {
    const answer = badOneOfMany(resultAttack('twice-55'), { state: 'refused' });
    all(answer, { state: 'ready', readyAt: NOW, counted: false, takenCleared: true }, 1);
    expect([answer.noteRateMs, answer.askTarget]).toEqual([null, false]);
  });
  it('twice-56: 200 rows with one bad one at Meta', () => {
    all(badOneOfMany(resultAttack('twice-56'), { state: 'refused' }), { state: 'sent' }, 1);
  });
  it('twice-57: 200 rows with one bad one at Microsoft', () => {
    const answer = badOneOfMany(resultAttack('twice-57'), {
      state: 'refused',
      error: { class: 'invalid', code: '5604', field: null },
    });
    all(answer, { state: 'sent' }, 1);
  });
  it('twice-58: 200 rows with one bad one at TikTok', () => {
    const answer = badOneOfMany(resultAttack('twice-58'), { state: 'skipped', reason: 'too_old' });
    all(answer, { state: 'sent' }, 1);
  });
  it('twice-59: 200 rows with one bad one at LinkedIn', () => {
    const answer = badOneOfMany(resultAttack('twice-59'), { state: 'refused' });
    all(answer, { state: 'ready', readyAt: NOW, counted: false, takenCleared: true }, 1);
  });
  it('twice-61: a certain no to the second send says nothing about the first', () => {
    const answer = call(resultAttack('twice-61'));
    expect(byKey(answer, 'k1')).toMatchObject({ state: 'unsure', takenCleared: false });
    const waits = { readyAt: NOW, counted: false };
    expect(byKey(answer, 'k2')).toMatchObject({ ...waits, state: 'doubt', takenCleared: false });
    expect(byKey(answer, 'k3')).toMatchObject({ ...waits, state: 'ready', takenCleared: true });
  });
  it('twice-62: a whole request refused with some rows that may not go twice', () => {
    const answer = call(resultAttack('twice-62'));
    const halved = { state: 'doubt', readyAt: NOW, batchSize: 2, counted: false };
    for (const key of ['k1', 'k3', 'k4']) {
      expect(byKey(answer, key)).toMatchObject({ ...halved, takenCleared: false });
    }
    expect(byKey(answer, 'k2').state).toBe('unsure');
  });
  it('twice-63: a whole request refused for certain is halved', () => {
    const answer = call(resultAttack('twice-63'));
    expect(answer.rows).toHaveLength(200);
    all(answer, {
      state: 'ready',
      readyAt: NOW,
      batchSize: 100,
      counted: false,
      takenCleared: true,
    });
  });
  it('twice-64: the eighth counted try ends', () => {
    const answer = call(resultAttack('twice-64'));
    all(answer, { state: 'unsure' });
    expect(answer.alarms).not.toEqual([]);
  });
  it('twice-65: every entry says another one was wrong, and none is named', () => {
    for (const one of call(resultAttack('twice-65')).rows) {
      expect(one.state).not.toBe('sent');
      expect(one.readyAt === NOW && !one.counted).toBe(false);
      expect(one).toMatchObject({ state: 'ready', counted: true, batchSize: 1 });
    }
  });
  it('twice-66: LinkedIn rejects the batch and names nobody', () => {
    const attack = resultAttack('twice-66');
    all(call(attack), { state: 'ready', readyAt: NOW, batchSize: 1 });
    expect(call(attack, 2).askTarget).toBe(true);
    const third = call(attack, 3);
    all(third, { state: 'refused' });
    expect(third.alarms).toContain('our_mistake');
  });
  it('twice-72: Google down for 12 hours', () => downThenSent(resultAttack('twice-72')));
  it('twice-73: Meta down for 12 hours', () => downThenSent(resultAttack('twice-73')));
  it('twice-74: TikTok down for 12 hours', () => downThenSent(resultAttack('twice-74')));
  it('twice-75: Microsoft down for 12 hours', () => downThenSent(resultAttack('twice-75')));
  it('twice-76: Microsoft, hashes only, one transient answer', () => {
    all(call(resultAttack('twice-76')), { state: 'unsure' });
  });
  it('twice-77: LinkedIn, one transient answer', () => {
    all(call(resultAttack('twice-77')), { state: 'unsure' });
  });
  it('twice-78: Google unpaid for two days', () => unpaidThenSent(resultAttack('twice-78')));
  it('twice-79: Microsoft unpaid for two days', () => unpaidThenSent(resultAttack('twice-79')));
  it('twice-80: TikTok unpaid for two days', () => unpaidThenSent(resultAttack('twice-80')));
  it('twice-81: LinkedIn unpaid for two days', () => unpaidThenSent(resultAttack('twice-81')));
  it('twice-82: Meta unpaid for two days', () => {
    const attack = resultAttack('twice-82');
    inDoubtUntil(attack, [...DOWN, hour(2, '19:05'), hour(3, '07:05')]);
    const { platform, ...input } = factsOf(attack, 'mayRepeat') as unknown as Parameters<
      typeof mayRepeat
    >[1] & { platform: ResultPlatform };
    expect(mayRepeat(platform, { ...input, sameTarget: true, sameAccount: true })).toBe(false);
  });

  const threeInDoubt = (attack: ResultAttack) => {
    const answer = call(attack);
    expect(answer.rows.map((one) => one.key)).toEqual(['k1', 'k2', 'k3']);
    all(answer, { state: 'doubt', readyAt: hour(1, '12:05'), takenCleared: false });
  };
  it('lying-platform-1: fewer answers', () => threeInDoubt(resultAttack('lying-platform-1')));
  it('lying-platform-2: more answers', () => threeInDoubt(resultAttack('lying-platform-2')));
  it('lying-platform-3: a foreign key', () => threeInDoubt(resultAttack('lying-platform-3')));
  it('lying-platform-4: one key twice', () => threeInDoubt(resultAttack('lying-platform-4')));
  it('lying-platform-5: another order', () => {
    const answer = call(resultAttack('lying-platform-5'));
    expect(answer.rows.map((one) => one.state)).toEqual(['refused', 'sent', 'sent']);
  });
  it('lying-platform-6: an answer without an entry at LinkedIn', () => {
    for (const one of call(resultAttack('lying-platform-6')).rows) {
      expect(['sent', 'ready', 'refused', 'skipped']).not.toContain(one.state);
      expect(one.takenCleared).toBe(false);
    }
  });
  it('lying-platform-7: the same error on every entry is one of the request', () => {
    all(call(resultAttack('lying-platform-7')), {
      state: 'waiting',
      reason: 'account',
      takenCleared: false,
    });
  });
  it('lying-platform-8: one error on all but those the wire refused', () => {
    const answer = call(resultAttack('lying-platform-8'));
    expect(byKey(answer, 'k1')).toMatchObject({ state: 'skipped', reason: 'too_old' });
    all(answer, { state: 'doubt', readyAt: NOW, counted: false, batchSize: 1 }, 1);
  });
  it('lying-platform-9: Meta counted one less', () =>
    threeInDoubt(resultAttack('lying-platform-9')));
  it('lying-platform-10: nobody known by what we sent', () => {
    const answer = call(resultAttack('lying-platform-10'));
    expect(byKey(answer, 'k1')).toMatchObject({ state: 'skipped', reason: 'no_id' });
    expect(byKey(answer, 'k2').state).toBe('sent');
  });
  it('lying-platform-11: terms not accepted, one entry named', () => {
    const answer = call(resultAttack('lying-platform-11'));
    expect(byKey(answer, 'k1')).toMatchObject({ state: 'waiting', reason: 'account' });
    all(answer, { state: 'ready', readyAt: NOW, counted: false }, 1);
  });
  it('lying-platform-12: a target too new', () => {
    const answer = call(resultAttack('lying-platform-12'));
    all(answer, { state: 'ready', readyAt: hour(1, '18:00'), counted: false });
    expect(answer.noteRateMs).toBeNull();
  });
  it('lying-platform-13: come back after one second', () => {
    all(call(resultAttack('lying-platform-13')), {
      state: 'ready',
      readyAt: hour(1, '12:01'),
      counted: false,
    });
  });
  it('lying-platform-14: a goal too new, the entries named', () => {
    const answer = call(resultAttack('lying-platform-14'));
    expect(byKey(answer, 'k1')).toMatchObject({
      state: 'ready',
      readyAt: hour(1, '14:00'),
      counted: false,
    });
    expect([byKey(answer, 'k2').state, answer.noteRateMs]).toEqual(['sent', null]);
  });
  it('lying-platform-15: a goal too new, no entry named', () => {
    const answer = call(resultAttack('lying-platform-15'));
    expect(byKey(answer, 'k1')).toMatchObject({ state: 'doubt', readyAt: hour(1, '14:00') });
    expect(byKey(answer, 'k2').state).toBe('unsure');
  });
  it('lying-platform-16: the goal does not exist', () => {
    const attack = resultAttack('lying-platform-16');
    expect(call(attack).askTarget).toBe(true);
    const second = call(attack, 2);
    expect(byKey(second, 'k1').state).toBe('ready');
    expect(byKey(second, 'k2')).toMatchObject({ state: 'unsure', reason: 'target_gone' });
  });
  it('lying-platform-17: the account is not ours any more', () => {
    const answer = call(resultAttack('lying-platform-17'));
    expect(byKey(answer, 'k1')).toMatchObject({ state: 'skipped', reason: 'account_moved' });
    expect(byKey(answer, 'k2').state).toBe('unsure');
    all(answer, { counted: false });
    expect(answer.alarms).not.toEqual([]);
  });
  it('lying-platform-18: the switch is off', () => {
    const answer = call(resultAttack('lying-platform-18'));
    const waits = { readyAt: hour(1, '13:00'), counted: false };
    expect(byKey(answer, 'k1')).toMatchObject({ ...waits, state: 'ready', takenCleared: true });
    expect(byKey(answer, 'k2')).toMatchObject({ ...waits, state: 'doubt', takenCleared: false });
  });
  it('leaks-17: the platform repeats the address in its message', () => {
    const answer = call(resultAttack('leaks-17'));
    const k1 = byKey(answer, 'k1');
    expect(k1.state).toBe('refused');
    expect(k1.error).toEqual({ class: 'invalid', code: 'INVALID_USER', field: 'userData' });
    expect(JSON.stringify(answer)).not.toContain('ann@example.com');
    expect(JSON.stringify(answer)).not.toContain('5125550143');
  });
});
