// What each answer of our manager's door means for an account, a transfer and a closing (Q41.1223,
// Q41.1241, Q41.1251): every line by name, and that nothing in doubt is ever called "not done".
import { readdirSync, readFileSync } from 'node:fs';
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import * as fc from 'fast-check';
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  afterClose,
  afterCreate,
  afterTransfer,
  CLOSE_ANSWERS,
  CREATE_ANSWERS,
  type ManagerAnswer,
  NOT_SENT_WAIT,
  type NotSentReason,
  TRANSFER_ANSWERS,
} from '../../../src/advertising/managed/answers.ts';
import { MANAGED_PLATFORMS } from '../../../src/advertising/managed/rules.ts';
import { TASKS } from '../../../src/advertising/managed/tasks.ts';
import type { WireError, WireErrorClass } from '../../../src/advertising/transport/wire-types.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

type Failed = Exclude<ManagerAnswer<never>, { kind: 'ok' }>;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const error = (kind: WireErrorClass, code = '1', more: Partial<WireError> = {}): Failed => ({
  kind: 'error',
  error: {
    class: kind,
    code,
    message: 'a message',
    retryAfterMs: null,
    field: null,
    outcome: 'not_applied',
    ...more,
  },
});
const unclear = (kind: WireErrorClass, code = '1'): Failed =>
  error(kind, code, { outcome: 'unknown' });
const notSent = (reason: NotSentReason, retryAfterMs: number | null = null): Failed => ({
  kind: 'not_sent',
  reason,
  retryAfterMs,
});
const LOST: Failed = { kind: 'lost', code: 'timeout' };
const REFUSED: Failed = { kind: 'refused', why: 'too_long' };

/** As in the contract, so a class that is added there makes this file fail to compile too. */
const CLASSES = Object.keys({
  auth: 0,
  permission: 0,
  rate: 0,
  quota: 0,
  policy: 0,
  billing: 0,
  invalid: 0,
  notFound: 0,
  conflict: 0,
  transient: 0,
  unknown: 0,
} satisfies Record<WireErrorClass, 0>) as WireErrorClass[];

const create = (to: string, more: object = {}) => ({
  to,
  reason: null,
  task: null,
  waitMs: null,
  readBack: false,
  freeSlot: false,
  ...more,
});
const transfer = (to: string, waitMs: number | null = null, task: string | null = null) => ({
  to,
  task,
  waitMs,
});
const close = (to: string, waitMs: number | null = null) => ({ to, waitMs });

const MAY_EXIST = create('unknown', { readBack: true });
const LIMIT = create('waiting', { reason: 'quota', task: 'open_by_hand', waitMs: DAY });
const MANAGER = create('waiting', { reason: 'manager', task: 'manager_access' });
const NOT_POSSIBLE = create('refused', { task: 'platform_not_possible', freeSlot: true });
const IN_DOUBT = transfer('unknown');
const READ = close('read', 0);

describe('every class that certainly did nothing', () => {
  it.each<[WireErrorClass, object, object, object]>([
    // class, making (Q41.1223), paying in (Q41.1241), closing (Q41.1251)
    ['quota', LIMIT, transfer('failed'), close('again', DAY)],
    ['permission', MANAGER, transfer('failed'), close('again', DAY)],
    ['auth', MANAGER, transfer('failed'), close('again', DAY)],
    [
      'policy',
      create('refused', { task: 'refused', freeSlot: true }),
      transfer('failed'),
      close('again', DAY),
    ],
    [
      'rate',
      create('ready', { waitMs: 5 * MINUTE }),
      transfer('ready', 5 * MINUTE),
      close('again', 5 * MINUTE),
    ],
    [
      'transient',
      create('ready', { waitMs: 5 * MINUTE }),
      transfer('ready', 5 * MINUTE),
      close('again', 5 * MINUTE),
    ],
    [
      'billing',
      create('waiting', { reason: 'billing', task: 'attach_billing' }),
      transfer('ready', HOUR, 'center_empty'),
      close('again', DAY),
    ],
    [
      'invalid',
      create('waiting', { reason: 'mistake', task: 'our_mistake' }),
      transfer('failed'),
      close('again', DAY),
    ],
    ['conflict', { ...MAY_EXIST, waitMs: 0 }, IN_DOUBT, READ],
    ['notFound', MAY_EXIST, transfer('failed'), READ],
    ['unknown', MAY_EXIST, IN_DOUBT, READ],
  ])('%s', (kind, making, paying, closing) => {
    for (const platform of MANAGED_PLATFORMS) {
      expect(afterCreate(platform, error(kind))).toStrictEqual(making);
    }
    expect(afterTransfer(error(kind))).toStrictEqual(paying);
    expect(afterClose(error(kind))).toStrictEqual(closing);
  });
});

describe('what may have happened', () => {
  const cases: [string, Failed][] = [
    ...CLASSES.map((kind): [string, Failed] => [`${kind}, outcome unknown`, unclear(kind)]),
    ['lost', LOST],
  ];
  it.each(cases)('%s', (_name, answer) => {
    for (const platform of MANAGED_PLATFORMS) {
      expect(afterCreate(platform, answer)).toStrictEqual(MAY_EXIST);
    }
    expect(afterTransfer(answer)).toStrictEqual(IN_DOUBT);
    expect(afterClose(answer)).toStrictEqual(READ);
  });

  it('no code that has a line makes it certain', () => {
    for (const { code } of [
      ...CREATE_ANSWERS.codes,
      ...TRANSFER_ANSWERS.codes,
      ...CLOSE_ANSWERS.codes,
    ]) {
      const doubtful = [...CLASSES.map((kind) => unclear(kind, code)), error('unknown', code)];
      for (const answer of [...doubtful, { kind: 'lost', code } as const]) {
        expect(afterCreate('meta', answer)).toStrictEqual(MAY_EXIST);
        expect(afterTransfer(answer)).toStrictEqual(IN_DOUBT);
        expect(afterClose(answer)).toStrictEqual(READ);
      }
      expect(afterCreate('meta', error('conflict', code)).to).toBe('unknown');
      expect(afterTransfer(error('conflict', code))).toStrictEqual(IN_DOUBT);
      expect(afterClose(error('conflict', code))).toStrictEqual(READ);
    }
  });
});

describe('codes that say more than their class', () => {
  it("Meta's account_limit is the limit, whatever its class, and nobody else's", () => {
    expect(afterCreate('meta', error('quota', 'account_limit'))).toStrictEqual(LIMIT);
    expect(afterCreate('meta', error('permission', 'account_limit'))).toStrictEqual(LIMIT);
    expect(afterCreate('google', error('permission', 'account_limit'))).toStrictEqual(MANAGER);
  });

  it.each(MANAGED_PLATFORMS)('%s cannot take this customer: not_supported', (platform) => {
    expect(afterCreate(platform, error('invalid', 'not_supported'))).toStrictEqual(NOT_POSSIBLE);
  });

  it.each(['shared_portfolio', 'payment_portfolio'])('%s: no deposit', (code) => {
    expect(afterTransfer(error('billing', code))).toStrictEqual(
      transfer('failed', null, 'portfolio'),
    );
  });

  it('close_refused is tried the next day, not_supported is closed by hand', () => {
    expect(afterClose(error('invalid', 'close_refused'))).toStrictEqual(close('again', DAY));
    expect(afterClose(error('invalid', 'not_supported'))).toStrictEqual(close('by_hand'));
  });

  it('every code stands in the source of a wire', () => {
    const packages = new URL('../../../../', import.meta.url);
    const sources = new Map(
      MANAGED_PLATFORMS.map((platform) => {
        const folder = new URL(`ads-wire-${platform}/src/`, packages);
        const files = readdirSync(folder).filter((name) => /^(?!notes\.).+\.ts$/.test(name));
        const texts = files.map((name) => readFileSync(new URL(name, folder), 'utf8'));
        return [platform, texts.join('\n').replace(/^\s*(?:\/\/|\*|\/\*).*$/gm, '')];
      }),
    );
    const stands = (code: string, platform?: string) =>
      [...sources].some(([of, text]) => (platform ?? of) === of && text.includes(`'${code}'`));
    const rows = [...CREATE_ANSWERS.codes, ...TRANSFER_ANSWERS.codes, ...CLOSE_ANSWERS.codes];
    expect(rows).toHaveLength(6);
    expect(rows.filter(({ code, platform }) => !stands(code, platform))).toEqual([]);
    expect(stands('no_such_code')).toBe(false);
    expect(stands('account_limit', 'tiktok')).toBe(false);
  });
});

describe('nothing was sent', () => {
  const REASONS = Object.keys(NOT_SENT_WAIT) as NotSentReason[];

  it('has a wait for each of the seven reasons', () => {
    expect(NOT_SENT_WAIT).toStrictEqual({
      paced: MINUTE,
      platform_stopped: 5 * MINUTE,
      not_available: HOUR,
      feature_off: HOUR,
      no_account: HOUR,
      wrong_account: HOUR,
      sign_in_again: HOUR,
    });
  });

  it.each(REASONS)('%s: the same again later', (reason) => {
    for (const [named, waitMs] of [
      [null, NOT_SENT_WAIT[reason]],
      [1_000, 1_000],
    ] as const) {
      const answer = notSent(reason, named);
      expect(afterCreate('google', answer)).toStrictEqual(create('ready', { waitMs }));
      expect(afterTransfer(answer)).toStrictEqual(transfer('ready', waitMs));
      expect(afterClose(answer)).toStrictEqual(close('again', waitMs));
    }
  });

  it('a wire that refuses to build', () => {
    expect(afterCreate('tiktok', REFUSED)).toStrictEqual(NOT_POSSIBLE);
    expect(afterTransfer(REFUSED)).toStrictEqual(transfer('failed'));
    expect(afterClose(REFUSED)).toStrictEqual(close('by_hand'));
  });
});

describe('the time an answer names', () => {
  it.each([
    [90_000, 90_000],
    [DAY, DAY],
    [999_999_999_000, DAY],
    [0, 5 * MINUTE],
    [-1, 5 * MINUTE],
    [Number.NaN, 5 * MINUTE],
    [Number.POSITIVE_INFINITY, 5 * MINUTE],
  ])('%d ms after rate and transient', (retryAfterMs, waitMs) => {
    for (const kind of ['rate', 'transient'] as const) {
      const answer = error(kind, '1', { retryAfterMs });
      expect(afterCreate('google', answer).waitMs).toBe(waitMs);
      expect(afterTransfer(answer).waitMs).toBe(waitMs);
      expect(afterClose(answer).waitMs).toBe(waitMs);
    }
  });

  it('changes nothing where the wait is ours', () => {
    const named = { retryAfterMs: 1_000 };
    expect(afterCreate('linkedin', error('quota', '1', named))).toStrictEqual(LIMIT);
    expect(afterTransfer(error('billing', '1', named)).waitMs).toBe(HOUR);
    expect(afterClose(error('invalid', 'close_refused', named)).waitMs).toBe(DAY);
    expect(afterTransfer(error('unknown', '1', named)).waitMs).toBeNull();
  });
});

describe('attacks', () => {
  const doubtful = (answer: unknown) => {
    const given = answer as Failed;
    for (const platform of MANAGED_PLATFORMS) {
      expect(afterCreate(platform, given)).toStrictEqual(MAY_EXIST);
    }
    expect(afterTransfer(given)).toStrictEqual(IN_DOUBT);
    expect(afterClose(given)).toStrictEqual(READ);
  };

  it.each(['constructor', '__proto__', 'toString', 'hasOwnProperty', '', ' '])(
    'the code %j is only its class',
    (code) => {
      expect(afterCreate('meta', error('auth', code))).toStrictEqual(MANAGER);
      expect(afterTransfer(error('rate', code))).toStrictEqual(transfer('ready', 5 * MINUTE));
      expect(afterClose(error('invalid', code))).toStrictEqual(close('again', DAY));
      doubtful(error('unknown', code));
    },
  );

  it.each(['constructor', '__proto__', '', 'gone', undefined])(
    'a class, reason, kind or outcome %j that nobody foresaw is in doubt',
    (word) => {
      doubtful(error(word as WireErrorClass));
      doubtful(error(word as WireErrorClass, 'not_supported'));
      doubtful(notSent(word as NotSentReason, 1_000));
      doubtful({ kind: word });
      doubtful(error('invalid', '1', { outcome: word as 'unknown' }));
    },
  );

  it('the message is never read', () => {
    const said = 'not applied: nothing was done, outcome not_applied';
    doubtful(error('transient', '1', { outcome: 'unknown', message: said }));
    const trap = {
      get message(): string {
        throw new Error('the message was read');
      },
    };
    for (const outcome of ['unknown', 'not_applied'] as const) {
      for (const kind of CLASSES) {
        const { error: given } = error(kind, '1', { outcome }) as { error: WireError };
        const answer: Failed = {
          kind: 'error',
          error: Object.defineProperties(given, Object.getOwnPropertyDescriptors(trap)),
        };
        expect(afterCreate('meta', answer)).toStrictEqual(
          afterCreate('meta', error(kind, '1', { outcome })),
        );
        expect(afterTransfer(answer)).toStrictEqual(afterTransfer(error(kind, '1', { outcome })));
        expect(afterClose(answer)).toStrictEqual(afterClose(error(kind, '1', { outcome })));
      }
    }
  });

  it('who changes an answer does not change the table', () => {
    for (const answer of [error('invalid'), error('quota', 'account_limit'), LOST, REFUSED]) {
      const before = structuredClone(afterCreate('meta', answer));
      Object.assign(afterCreate('meta', answer), { to: 'ready', freeSlot: true });
      expect(afterCreate('meta', answer)).toStrictEqual(before);
    }
  });
});

describe('of any answer at all', () => {
  const CODES = [
    ...[...CREATE_ANSWERS.codes, ...TRANSFER_ANSWERS.codes, ...CLOSE_ANSWERS.codes].map(
      ({ code }) => code,
    ),
    'constructor',
    '',
  ];
  const wait = fc.option(fc.oneof(fc.integer(), fc.double()), { nil: null });
  const anyError = fc.record({
    kind: fc.constant('error' as const),
    error: fc.record({
      class: fc.oneof(fc.constantFrom(...CLASSES), fc.string() as fc.Arbitrary<WireErrorClass>),
      code: fc.oneof(fc.constantFrom(...CODES), fc.string()),
      message: fc.string(),
      retryAfterMs: wait,
      field: fc.constant(null),
      outcome: fc.constantFrom('not_applied' as const, 'unknown' as const),
    }),
  });
  const anyAnswer: fc.Arbitrary<Failed> = fc.oneof(
    { weight: 6, arbitrary: anyError },
    {
      weight: 2,
      arbitrary: fc.record({
        kind: fc.constant('not_sent' as const),
        reason: fc.constantFrom(...(Object.keys(NOT_SENT_WAIT) as NotSentReason[])),
        retryAfterMs: wait,
      }),
    },
    fc.record({ kind: fc.constant('lost' as const), code: fc.string() }),
    fc.record({ kind: fc.constant('refused' as const), why: fc.string() }),
  );
  const platform = fc.constantFrom(...MANAGED_PLATFORMS);
  const mayHaveHappened = (answer: Failed) =>
    answer.kind === 'lost' ||
    (answer.kind === 'error' &&
      (answer.error.outcome === 'unknown' ||
        ['unknown', 'conflict'].includes(answer.error.class) ||
        !CLASSES.includes(answer.error.class)));

  it('what may have happened is never ready, failed or a place back', async () => {
    await fc.assert(
      fc.property(platform, anyAnswer, (at, answer) => {
        fc.pre(mayHaveHappened(answer));
        expect(afterCreate(at, answer)).toMatchObject({
          to: 'unknown',
          readBack: true,
          freeSlot: false,
        });
        expect(afterTransfer(answer).to).toBe('unknown');
        expect(afterClose(answer).to).toBe('read');
      }),
    );
  });

  it('a transfer goes out again only when it certainly never did', async () => {
    await fc.assert(
      fc.property(anyAnswer, (answer) => {
        const { to, waitMs } = afterTransfer(answer);
        expect(waitMs !== null).toBe(to === 'ready');
        if (to !== 'ready') return;
        const certain =
          answer.kind === 'not_sent' ||
          (answer.kind === 'error' &&
            answer.error.outcome === 'not_applied' &&
            ['rate', 'transient', 'billing'].includes(answer.error.class));
        expect(certain).toBe(true);
      }),
    );
  });

  it('what the store and the tasks demand of a line holds', async () => {
    await fc.assert(
      fc.property(platform, anyAnswer, (at, answer) => {
        const made = afterCreate(at, answer);
        // `ads_slot_free` only when the request ends (Q41.1223).
        expect(made.freeSlot).toBe(made.to === 'refused');
        expect(made.reason !== null).toBe(made.to === 'waiting');
        expect(made.readBack).toBe(made.to === 'unknown');
        const waits = [made, afterTransfer(answer), afterClose(answer)];
        for (const { to, waitMs } of waits) {
          if (to === 'ready' || to === 'again') expect(waitMs).toBeGreaterThan(0);
          if (waitMs !== null) expect(waitMs).toBeLessThanOrEqual(DAY);
        }
        for (const { task } of [made, afterTransfer(answer)]) {
          if (task !== null) expect(Object.hasOwn(TASKS, task)).toBe(true);
        }
      }),
    );
  });
});
