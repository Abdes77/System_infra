// The roles of design 2.3 as `standby:check` reports them (tools/standby/roles.mjs), from given rows:
// every missing attribute is one item `<pair> <side> <role>: <attribute>`, a role that does not
// exist is one item, and a complete set of rows gives none. The pure parts of `standby:init`
// (tools/standby/setup.mjs) are here too: the guard's decision and the command line.
import { describe, expect, it } from 'vitest';
import { missingItems, ROLE_REQUIREMENTS, runCheck } from '../roles.mjs';
import { StandbyConfigError, StandbyError } from '../secrets.mjs';
import { guardDecision, parseInitArgs, selectPairs } from '../setup.mjs';
import { subscriptionName } from '../sync.mjs';

const full = {
  primary: [
    {
      role: 'erp_replicator',
      exists: true,
      login: true,
      replication: true,
      bypassrls: true,
      memberOf: ['pg_read_all_data'],
      createOnDatabase: false,
    },
    {
      role: 'erp_migrator',
      exists: true,
      login: true,
      replication: false,
      bypassrls: false,
      memberOf: ['pg_signal_backend'],
      createOnDatabase: true,
    },
  ],
  standby: [
    {
      role: 'erp_replicator',
      exists: true,
      login: true,
      replication: false,
      bypassrls: true,
      memberOf: ['pg_create_subscription', 'pg_monitor', 'pg_read_all_data', 'pg_write_all_data'],
      createOnDatabase: true,
    },
  ],
};

describe('missingItems', () => {
  it('gives nothing when every attribute is there', () => {
    expect(missingItems('main', 'primary', full.primary)).toEqual([]);
    expect(missingItems('main', 'standby', full.standby)).toEqual([]);
  });

  it('lists every missing attribute of the primary by pair, side and role', () => {
    const rows = [
      {
        role: 'erp_replicator',
        exists: true,
        login: false,
        replication: false,
        bypassrls: false,
        memberOf: [],
        createOnDatabase: false,
      },
      { ...full.primary[1], memberOf: [] },
    ];
    expect(missingItems('main', 'primary', rows)).toEqual([
      'main primary erp_replicator: LOGIN',
      'main primary erp_replicator: REPLICATION',
      'main primary erp_replicator: BYPASSRLS',
      'main primary erp_replicator: member of pg_read_all_data',
      'main primary erp_migrator: member of pg_signal_backend',
    ]);
  });

  it('lists every missing attribute of the standby, REPLICATION not among them', () => {
    const rows = [
      {
        role: 'erp_replicator',
        exists: true,
        login: false,
        replication: false,
        bypassrls: false,
        memberOf: ['pg_monitor'],
        createOnDatabase: false,
      },
    ];
    expect(missingItems('b-2', 'standby', rows)).toEqual([
      'b-2 standby erp_replicator: LOGIN',
      'b-2 standby erp_replicator: BYPASSRLS',
      'b-2 standby erp_replicator: member of pg_create_subscription',
      'b-2 standby erp_replicator: member of pg_read_all_data',
      'b-2 standby erp_replicator: member of pg_write_all_data',
      'b-2 standby erp_replicator: CREATE on the database',
    ]);
  });

  it('names a role that does not exist once, also when its row is absent', () => {
    expect(
      missingItems('platform', 'primary', [
        { ...full.primary[0], exists: false },
        // erp_migrator has no row at all
      ]),
    ).toEqual([
      'platform primary erp_replicator: does not exist',
      'platform primary erp_migrator: does not exist',
    ]);
    expect(missingItems('platform', 'standby', [])).toEqual([
      'platform standby erp_replicator: does not exist',
    ]);
  });

  it('asks nothing of the standby migrator and nothing more than design 2.3', () => {
    expect(Object.keys(ROLE_REQUIREMENTS.primary).sort()).toEqual([
      'erp_migrator',
      'erp_replicator',
    ]);
    expect(Object.keys(ROLE_REQUIREMENTS.standby)).toEqual(['erp_replicator']);
    expect(() => missingItems('main', 'elsewhere', [])).toThrow(/unknown side/);
  });
});

describe('standby:check without a standby', () => {
  it('says that none is configured and exits 1; an unknown option exits 2', async () => {
    const lines: string[] = [];
    expect(await runCheck({ argv: [], env: {}, log: (l: string) => lines.push(l) })).toBe(1);
    expect(lines).toEqual(['standby:check: no standby is configured (STANDBY_URLS is empty)']);
    lines.length = 0;
    expect(await runCheck({ argv: ['--force'], env: {}, log: (l: string) => lines.push(l) })).toBe(
      2,
    );
    expect(lines[0]).toBe('unknown option "--force"');
  });
});

describe('the guard of standby:init', () => {
  const empty = { role: 'none', pair: null, subscribed: false, withRows: [] };

  it('sets up an empty database of role none, with or without --rebuild', () => {
    expect(guardDecision('main', empty)).toBe('set-up');
    expect(guardDecision('main', empty, { rebuild: true })).toBe('set-up');
  });

  it('refuses a database that holds a tenant or tenant rows, also with --rebuild', () => {
    for (const rebuild of [false, true]) {
      const d = guardDecision(
        'main',
        { ...empty, withRows: ['platform.tenants', 'tenant.records'] },
        { rebuild },
      );
      expect(d).toBeInstanceOf(StandbyError);
      expect((d as StandbyError).message).toMatch(
        /holds data \(rows in platform.tenants, tenant.records\)/,
      );
    }
  });

  it('refuses a primary, and a standby of another pair', () => {
    for (const rebuild of [false, true]) {
      expect(guardDecision('main', { ...empty, role: 'primary' }, { rebuild })).toBeInstanceOf(
        StandbyError,
      );
      const other = guardDecision(
        'main',
        { ...empty, role: 'standby', pair: 'b', subscribed: true },
        { rebuild },
      );
      expect((other as StandbyError).message).toMatch(/standby of the pair "b"/);
    }
  });

  it('leaves a streaming standby unchanged, rebuilds it with --rebuild', () => {
    const streaming = { ...empty, role: 'standby', pair: 'main', subscribed: true };
    expect(guardDecision('main', streaming)).toBe('unchanged');
    expect(guardDecision('main', streaming, { rebuild: true })).toBe('set-up');
  });

  it('refuses a standby without its subscription, naming --rebuild', () => {
    const d = guardDecision('main', { ...empty, role: 'standby', pair: 'main' });
    expect((d as StandbyError).message).toMatch(/--rebuild/);
    expect(
      guardDecision('main', { ...empty, role: 'standby', pair: 'main' }, { rebuild: true }),
    ).toBe('set-up');
  });

  it('names the subscription and slot of a pair with underscores only', () => {
    expect(subscriptionName('main')).toBe('erp_standby_main');
    expect(subscriptionName('b-2')).toBe('erp_standby_b_2');
  });
});

describe('the command line of standby:init', () => {
  it('reads --names in both forms and --rebuild', () => {
    expect(parseInitArgs([])).toEqual({ names: undefined, rebuild: false });
    expect(parseInitArgs(['--names', 'main,b-2', '--rebuild'])).toEqual({
      names: ['main', 'b-2'],
      rebuild: true,
    });
    expect(parseInitArgs(['--names=main'])).toEqual({ names: ['main'], rebuild: false });
  });

  it('refuses an unknown option and --names without a value', () => {
    const lines: string[] = [];
    expect(parseInitArgs(['--force'], (l: string) => lines.push(l))).toBeUndefined();
    expect(lines[0]).toBe('unknown option "--force"');
    lines.length = 0;
    expect(parseInitArgs(['--names', '--rebuild'], (l: string) => lines.push(l))).toBeUndefined();
    expect(lines[0]).toBe('--names needs a list of pair names');
  });

  it('selects pairs by name and refuses a name that is not a pair', () => {
    const config = { pairs: [{ name: 'main' }, { name: 'b' }] };
    expect(selectPairs(config, undefined)).toEqual(config.pairs);
    expect(selectPairs(config, ['b'])).toEqual([{ name: 'b' }]);
    expect(() => selectPairs(config, ['zz'])).toThrow(StandbyConfigError);
    expect(() => selectPairs({ pairs: [] }, undefined)).toThrow(/no standby is configured/);
  });
});
