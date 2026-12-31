// The cleanup of an old primary without a database (tools/standby/cleanup.mjs, docs/design/part-31.md
// 2.9): the arguments, the refusals that come before any connection (a name that is not a pair, no
// standby configured, no source URL), the guard's decision (`cleanupDecision`), a refused address,
// and the lines the switch's report prints about the cleanup. The cleanup on clusters is in
// switch-back.slow.test.ts.

import { afterAll, describe, expect, it, vi } from 'vitest';
import { closeConnections } from '../../../packages/db/src/testing.ts';
import { parseCleanupArgs, runCleanup } from '../cleanup.mjs';
import { cleanupDecision, describeCleanup, reportOf } from '../switch.mjs';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const url = (role: string, port: number, db: string) =>
  `postgres://${role}:pw-local@127.0.0.1:${port}/${db}?connect_timeout=2`;

/** Two pairs, `platform` and `main`, every address refused. */
function env(overrides: Record<string, string | undefined> = {}) {
  return {
    MIGRATOR_PLATFORM_DATABASE_URL: url('erp_migrator', 1, 'erp_platform'),
    MIGRATOR_TENANT_DATABASE_URL: url('erp_migrator', 1, 'erp_tenant'),
    STANDBY_URLS: `platform=${url('erp_migrator', 1, 'sp')},main=${url('erp_migrator', 1, 'st')}`,
    STANDBY_REPLICATOR_URLS: `platform=${url('erp_replicator', 1, 'sp')},main=${url('erp_replicator', 1, 'st')}`,
    STANDBY_SOURCE_URLS: `platform=${url('erp_replicator', 1, 'erp_platform')},main=${url('erp_replicator', 1, 'erp_tenant')}`,
    ...overrides,
  };
}

/** A connector that records every URL it is asked for and never connects. */
function noConnection() {
  const asked: string[] = [];
  return {
    asked,
    connect: (u: string) => {
      asked.push(u);
      throw new Error('no connection expected');
    },
  };
}

async function run(argv: string[], overrides: Record<string, string | undefined> = {}) {
  const lines: string[] = [];
  const spy = noConnection();
  const code = await runCleanup({
    argv,
    env: env(overrides),
    log: (l: string) => lines.push(l),
    connect: spy.connect,
  });
  return { code, lines, text: lines.join('\n'), asked: spy.asked };
}

describe('standby:cleanup arguments', () => {
  it('reads --old-primary <name> and --old-primary=<name>', () => {
    expect(parseCleanupArgs(['--old-primary', 'main'], () => {})).toEqual({ name: 'main' });
    expect(parseCleanupArgs(['--old-primary=b-2'], () => {})).toEqual({ name: 'b-2' });
  });

  for (const [label, argv] of [
    ['no option', []],
    ['no value', ['--old-primary']],
    ['an option for a value', ['--old-primary', '--x']],
    ['two names', ['--old-primary', 'main,platform']],
    ['--names', ['--names', 'main', '--old-primary', 'main']],
    ['an unknown option', ['--old-primary', 'main', '--force']],
    ['a plain word', ['main']],
  ] as const) {
    it(`prints the usage and exits 2 for ${label}, without a connection`, async () => {
      const r = await run([...argv]);
      expect(r.code).toBe(2);
      expect(r.text).toContain('usage: pnpm standby:cleanup --old-primary <name>');
      expect(r.asked).toEqual([]);
    });
  }
});

describe('standby:cleanup refusals before any connection', () => {
  it('refuses a name that is not a pair, naming the pairs', async () => {
    const r = await run(['--old-primary', 'zz']);
    expect(r.code).toBe(1);
    expect(r.text).toMatch(
      /^standby:cleanup refused: --old-primary names no pair of this environment \(the pairs are platform, main\); nothing was changed$/,
    );
    expect(r.asked).toEqual([]);
  });

  it('refuses when no standby is configured', async () => {
    const r = await run(['--old-primary', 'main'], { STANDBY_URLS: '' });
    expect(r.code).toBe(1);
    expect(r.text).toMatch(/no standby is configured/);
    expect(r.asked).toEqual([]);
  });

  it('refuses a pair without its STANDBY_SOURCE_URLS entry (the slot needs erp_replicator)', async () => {
    const r = await run(['--old-primary', 'main'], {
      STANDBY_SOURCE_URLS: `platform=${url('erp_replicator', 1, 'erp_platform')}`,
    });
    expect(r.code).toBe(1);
    expect(r.text).toMatch(/STANDBY_SOURCE_URLS has no entry for "main"/);
    expect(r.asked).toEqual([]);
  });

  it('refuses a configuration the standby commands refuse', async () => {
    const r = await run(['--old-primary', 'main'], { STANDBY_REPLICATOR_URLS: '' });
    expect(r.code).toBe(1);
    expect(r.text).toMatch(/^standby:cleanup refused: /);
    expect(r.asked).toEqual([]);
  });
});

describe('standby:cleanup on a refused address', () => {
  it('stops with a clean message and exits 1', async () => {
    const lines: string[] = [];
    const code = await runCleanup({
      argv: ['--old-primary', 'main'],
      env: env(),
      log: (l: string) => lines.push(l),
    });
    expect(code).toBe(1);
    expect(lines.at(-1)).toMatch(/^standby:cleanup refused: /);
    for (const line of lines) {
      expect(line).not.toContain('pw-local');
      expect(line).not.toMatch(/postgres(ql)?:\/\//);
    }
  });
});

describe('the guard of the cleanup (cleanupDecision)', () => {
  const at = (iso: string) => new Date(iso);
  const opened = { role: 'primary', pair: 'main', changedAt: at('2026-12-18T10:00:00Z') };
  const oldPrimary = { role: 'primary', pair: 'main', changedAt: at('2026-12-01T08:00:00Z') };

  it('cleans an old primary that became the primary before its standby was opened', () => {
    expect(cleanupDecision('main', oldPrimary, opened)).toBe('clean');
  });

  it('repeats on an old primary cleaned before (role standby of the pair)', () => {
    expect(
      cleanupDecision(
        'main',
        { role: 'standby', pair: 'main', changedAt: at('2026-12-18T11:00:00Z') },
        opened,
      ),
    ).toBe('clean');
  });

  const refused: [
    string,
    Record<string, unknown> | undefined,
    Record<string, unknown> | undefined,
    RegExp,
  ][] = [
    [
      'when no switch opened the standby (it is still a standby)',
      oldPrimary,
      { role: 'standby', pair: 'main', changedAt: at('2026-12-01T08:00:00Z') },
      /has not been opened as the primary of this pair \(standby\.state\.role is standby of "main"\)/,
    ],
    [
      'when the standby is the primary of another pair',
      oldPrimary,
      { ...opened, pair: 'platform' },
      /has not been opened/,
    ],
    ['when the standby has no state row', oldPrimary, undefined, /role is none/],
    [
      'the live primary: it became the primary after the standby (variables swapped too early)',
      { ...oldPrimary, changedAt: at('2026-12-18T12:00:00Z') },
      opened,
      /is the live primary; run the cleanup before the variables are swapped/,
    ],
    [
      'two primaries with the same time (one database behind both URLs)',
      { ...opened },
      opened,
      /is the live primary/,
    ],
    ['a primary without a time', { ...oldPrimary, changedAt: null }, opened, /is the live primary/],
    [
      'a database of role none',
      { role: 'none', pair: null, changedAt: null },
      opened,
      /is not this pair's old primary \(standby\.state\.role is none\)/,
    ],
    [
      'the old primary of another pair',
      { ...oldPrimary, pair: 'platform' },
      opened,
      /is not this pair's old primary \(standby\.state\.role is primary of "platform"\)/,
    ],
    [
      'an unknown role',
      { role: 'other', pair: 'main', changedAt: null },
      opened,
      /not this pair's/,
    ],
  ];
  for (const [label, own, other, why] of refused) {
    it(`refuses ${label}`, () => {
      const decision = cleanupDecision('main', own, other);
      expect(decision).toBeInstanceOf(Error);
      expect((decision as Error).message).toMatch(why);
      expect((decision as Error).message).toMatch(/nothing was changed$/);
    });
  }
});

describe('the lines of the cleanup in the switch report', () => {
  const cleaned = {
    result: 'cleaned',
    fence: 'already',
    ended: 0,
    publication: 'dropped',
    slot: 'dropped',
    role: 'standby',
    was: 'primary',
  };
  const state = (mode: string, open: Record<string, unknown>) => ({
    mode,
    names: ['main'],
    dataUpTo: {},
    stages: [
      { id: 'fence', ms: 10, result: { main: { result: 'fenced', ended: 0 } } },
      { id: 'open', ms: 10, result: { main: open } },
    ],
  });

  it('describes each outcome', () => {
    expect(describeCleanup('main', cleaned)).toBe(
      'the old primary of "main" was cleaned up: fence in place, 0 connection(s) ended, publication dropped, slot erp_standby_main dropped, role standby (was primary)',
    );
    expect(describeCleanup('main', { ...cleaned, result: 'unchanged' })).toMatch(
      /was cleaned up already .*; nothing changed$/,
    );
    expect(describeCleanup('main', { result: 'failed', reason: 'timeout' })).toBe(
      'the cleanup of the old primary of "main" failed (timeout)',
    );
  });

  it('a planned switch that cleaned its old primary reports no slot left', () => {
    const { lines } = reportOf(
      state('planned', { result: 'opened', checked: [], oldPrimary: cleaned }),
    );
    const text = lines.join('\n');
    expect(text).toContain('the old primary of "main" was cleaned up');
    expect(text).not.toContain('stays on the old primary');
  });

  it('a planned switch whose cleanup failed names the command that repeats it', () => {
    const { lines } = reportOf(
      state('planned', {
        result: 'opened',
        checked: [],
        oldPrimary: { result: 'failed', reason: 'x' },
      }),
    );
    const text = lines.join('\n');
    expect(text).toContain('the cleanup of the old primary of "main" failed (x)');
    expect(text).toContain(
      'The replication slot erp_standby_main stays on the old primary of "main" until it is cleaned up: pnpm standby:cleanup --old-primary main, before the variables are swapped.',
    );
  });

  it('a disaster switch names the cleanup for when the old primary is back', () => {
    const { lines } = reportOf(state('disaster', { result: 'opened', checked: [] }));
    expect(lines.join('\n')).toContain(
      'pnpm standby:cleanup --old-primary main once it is back, before the variables are swapped.',
    );
  });
});
