// The websites of a company that does not pay (TWS1S08d, order 977; packages/server/src/sites/
// settings.ts and serve.ts): what each choice of staff does in each billing stage; that a closed or
// deleted company, a switch or feature that is off and a paused or stopped site win over every
// choice; where the choice comes from (the plan's preset, a named one, never a row of the tenant);
// that no choice keeps the website of a company that cancelled; when a change shows, on a clock only the
// test moves; what is asked of the database, counted; and that a failed reading is an error and no "off". `platformApi` and `getTenantDb` are wrapped to count
// and to "not answer"; everything else is real. Tenants, plans and presets of this file only.
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, type TestTenant } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { siteHostResolver } from '../../src/sites/host.ts';
import { createSiteGate, SITE_RUNTIME_TTL_MS, siteMode } from '../../src/sites/serve.ts';
import {
  chooseUnpaid,
  makeSite,
  nameSite,
  platformSql,
  removeSiteNames,
  removeUnpaidChoices,
  setFeatures,
  setOverdue,
  setStatus,
  setTenantStatus,
  tenantSql,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

type Part = 'runtime' | 'name' | 'presets' | 'end' | 'tenant';
const db = vi.hoisted(() => ({
  switchedOff: false,
  /** The parts of the database that do not answer. */
  down: new Set<string>(),
  asked: [] as string[],
}));
vi.mock('@erp/db', async (importOriginal) => {
  const original = await importOriginal<typeof import('@erp/db')>();
  const ask = (part: Part): void => {
    db.asked.push(part);
    if (db.down.has(part)) throw new Error(`no answer: ${part}`);
  };
  return {
    ...original,
    platformApi: (...args: Parameters<typeof original.platformApi>) => {
      const api = original.platformApi(...args);
      return {
        ...api,
        site_switch: async () => {
          const got = await api.site_switch();
          return db.switchedOff ? { ...got, on: false } : got;
        },
        tenant_runtime: async (tenantId: string) => {
          ask('runtime');
          return api.tenant_runtime(tenantId);
        },
        module_setting_preset_name: async (tenantId: string) => {
          ask('name');
          return api.module_setting_preset_name(tenantId);
        },
        module_setting_presets_of: async (preset: string) => {
          ask('presets');
          return api.module_setting_presets_of(preset);
        },
        workspace_end: async (tenantId: string) => {
          ask('end');
          return api.workspace_end(tenantId);
        },
      };
    },
    getTenantDb: (...args: Parameters<typeof original.getTenantDb>) => {
      const tenant = original.getTenantDb(...args);
      return {
        ...tenant,
        read: async (...read: Parameters<typeof tenant.read>) => {
          ask('tenant');
          return tenant.read(...read);
        },
      };
    },
  };
});

const run = newId().replaceAll('-', '').slice(-10);
const CHOICES = ['until_shut', 'keep', 'until_restricted'] as const;
/** Days without a payment, by the stage they lead to. */
const DAYS = { ok: null, past_due: 1, restricted: 15, shut: 31 } as const;
type Stage = keyof typeof DAYS;

interface Made {
  t: TestTenant;
  siteId: string;
  host: string;
}
const tenants: string[] = [];
async function company(planKey?: string): Promise<Made> {
  const t = await createTestTenant(planKey === undefined ? {} : { planKey });
  tenants.push(t.tenantId);
  await setFeatures(t.tenantId, { 'sites.core': true });
  const { siteId } = await makeSite(t);
  const label = `s${newId().replaceAll('-', '').slice(-12)}`;
  const host = await nameSite(t.tenantId, siteId, `${label}.unpaid${run}.example.test`);
  return { t, siteId, host };
}

const plans: string[] = [];
/** A plan of this file, with this choice in its preset. */
async function planWith(value: unknown): Promise<string> {
  const plan = `tws1-${run}-${plans.length}`;
  plans.push(plan);
  await platformSql('insert into platform.plans (key, name) values ($1, $1)', [plan]);
  await platformSql(
    `insert into platform.module_setting_presets (preset, module, key, value)
     values ($1, 'sites', 'unpaid.website', $2::jsonb)`,
    [`plan:${plan}`, JSON.stringify(value)],
  );
  return plan;
}
const setPlan = (m: Made, plan: string) =>
  platformSql('update platform.tenants set plan_key = $2 where id = $1::uuid', [
    m.t.tenantId,
    plan,
  ]);

interface Subscription {
  status: 'active' | 'canceled';
  /** The last paid day, in days from now. */
  until: number;
  /** An end was asked for; else Stripe ended it, for nobody paid. */
  asked: boolean;
}
/** The company's only subscription; null: it has none. */
async function subscribe(m: Made, s: Subscription | null): Promise<void> {
  const id = `sub_${m.t.tenantId}`;
  await platformSql('delete from auth.subscription where reference_id = $1::uuid', [m.t.tenantId]);
  await platformSql('delete from platform.billing_end_checks where stripe_subscription_id = $1', [
    id,
  ]);
  if (s === null) return;
  await platformSql(
    `insert into auth.organization (id, name, slug, created_at)
     values ($1::uuid, 'E', 'ended-' || $1::text, now()) on conflict do nothing`,
    [m.t.tenantId],
  );
  await platformSql(
    `insert into auth.subscription (id, plan, reference_id, stripe_subscription_id, status, period_end,
            cancel_at_period_end, ended_at)
     select $1::uuid, 'standard', $2::uuid, $3::text, $4::text, d.day, $5::boolean,
            case when $4::text = 'canceled' then d.day end
       from (select now() + $6::float8 * '1 day'::interval as day) d`,
    [newId(), m.t.tenantId, id, s.status, s.asked, s.until],
  );
  await platformSql(
    `insert into platform.billing_end_checks (stripe_subscription_id, end_asked)
     values ($1::text, $2::boolean)`,
    [id, s.asked],
  );
}

/** One company for the cases that put everything back. */
let one: Made;
let warned: ReturnType<typeof vi.spyOn>;
beforeAll(async () => {
  one = await company();
});
beforeEach(() => {
  warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  db.switchedOff = false;
  db.down.clear();
  db.asked.length = 0;
  vi.restoreAllMocks();
});
afterAll(async () => {
  await removeSiteNames();
  await removeUnpaidChoices();
  await platformSql('delete from platform.module_setting_presets where preset = any($1::text[])', [
    plans.map((plan) => `plan:${plan}`),
  ]);
  await platformSql('delete from auth.subscription where reference_id = any($1::uuid[])', [
    tenants,
  ]);
  await platformSql(
    `delete from platform.billing_end_checks where stripe_subscription_id = any($1::text[])`,
    [tenants.map((id) => `sub_${id}`)],
  );
  for (const id of tenants) await purgeTenant(id);
});

/** A gate and its hosts on one false clock. */
function gateOn(start = 5_000_000) {
  const clock = { now: start };
  const now = () => clock.now;
  const gate = createSiteGate({ now, resolver: siteHostResolver({ now }) });
  /** The mode of a site that is shown, else why it is off. */
  const said = async (host: string, how: 'live' | 'open' = 'live'): Promise<string> => {
    const got = await gate[how](host);
    if (got.answer === 'open') return siteMode(got.site);
    return got.answer === 'off' ? `off: ${got.why}` : got.answer;
  };
  return { clock, said };
}
/** Both ways in, with nothing kept from before. */
const now = async (host: string): Promise<string[]> => [
  await gateOn().said(host),
  await gateOn().said(host, 'open'),
];
const both = (what: string): string[] => [what, what];
/** Only what was asked about the choice and of the tenant's own database. */
const askedOf = (...parts: Part[]): string[] =>
  db.asked.filter((part) => (parts as string[]).includes(part));

describe('each choice in each stage', () => {
  const AS_TODAY = { restricted: 'presentation', shut: 'off: shut' };
  const cases: [string, unknown, Record<'restricted' | 'shut', string>][] = [
    ['no row', undefined, AS_TODAY],
    ['until_shut', 'until_shut', AS_TODAY],
    ['keep', 'keep', { restricted: 'presentation', shut: 'pages' }],
    ['until_restricted', 'until_restricted', { restricted: 'off: restricted', shut: 'off: shut' }],
    ['a word that is no choice', 'for_ever', AS_TODAY],
    ['a value that is no word', { keep: true }, AS_TODAY],
    ['null', null, AS_TODAY],
  ];

  it.each(cases)('%s', async (_name, value, at) => {
    try {
      await chooseUnpaid(one.t.tenantId, value);
      const want = { ok: 'open', past_due: 'open', ...at };
      for (const [stage, days] of Object.entries(DAYS) as [Stage, number | null][]) {
        await setOverdue(one.t.tenantId, days);
        expect(await now(one.host), stage).toEqual(both(want[stage]));
      }
    } finally {
      await setOverdue(one.t.tenantId, null);
      await chooseUnpaid(one.t.tenantId, undefined);
    }
  });

  it('a value that is no choice: one line in the log while it is kept, without the value', async () => {
    try {
      await chooseUnpaid(one.t.tenantId, `secret-word-${run}`);
      await setOverdue(one.t.tenantId, DAYS.restricted);
      const { said } = gateOn();
      for (let n = 0; n < 3; n += 1) expect(await said(one.host)).toBe('presentation');
      expect(warned.mock.calls).toEqual([
        [
          'settings.module.invalid_value',
          {
            tenantId: one.t.tenantId,
            module: 'sites',
            key: 'unpaid.website',
            reason: 'invalid_value',
          },
        ],
      ]);
      // A good one says nothing.
      warned.mockClear();
      await chooseUnpaid(one.t.tenantId, 'keep');
      expect(await now(one.host)).toEqual(both('presentation'));
      expect(warned).not.toHaveBeenCalled();
    } finally {
      await setOverdue(one.t.tenantId, null);
      await chooseUnpaid(one.t.tenantId, undefined);
    }
  });
});

describe('a company that cancelled (orders 974 and 976; workspace_end, 5990)', () => {
  const OVER: Subscription = { status: 'canceled', until: -1, asked: true };
  let m: Made;
  beforeAll(async () => {
    m = await company();
  });
  afterEach(async () => {
    await subscribe(m, null);
    await setOverdue(m.t.tenantId, null);
    await chooseUnpaid(m.t.tenantId, undefined);
  });

  it.each(CHOICES)('%s: online until its paid time is over, then offline', async (choice) => {
    await chooseUnpaid(m.t.tenantId, choice);
    await subscribe(m, { status: 'active', until: 1, asked: true });
    expect(await now(m.host)).toEqual(both('open'));
    expect(askedOf('name', 'presets', 'end')).toEqual([]);
    await subscribe(m, OVER);
    db.asked.length = 0;
    const why = choice === 'keep' ? 'off: closed' : 'off: shut';
    expect(await now(m.host)).toEqual(both(why));
    // Asked only where the choice would show the site; the tenant's own database is not woken.
    expect(askedOf('end', 'tenant')).toEqual(choice === 'keep' ? ['end', 'end'] : []);
  });

  it('also when it owes: an end was asked for, whatever became of the debt', async () => {
    await chooseUnpaid(m.t.tenantId, 'keep');
    await setOverdue(m.t.tenantId, DAYS.shut);
    await subscribe(m, { ...OVER, until: -20 });
    expect(await now(m.host)).toEqual(both('off: closed'));
  });

  it('the late end of an old subscription nobody paid for changes nothing of it', async () => {
    await chooseUnpaid(m.t.tenantId, 'keep');
    await setOverdue(m.t.tenantId, DAYS.shut);
    await subscribe(m, { ...OVER, until: -20 });
    const old = `sub_old_${m.t.tenantId}`;
    try {
      await platformSql(
        `insert into auth.subscription (id, plan, reference_id, stripe_subscription_id, status,
                period_end, cancel_at_period_end, ended_at)
         values ($1::uuid, 'standard', $2::uuid, $3::text, 'canceled',
                 now() - '200 days'::interval, false, now())`,
        [newId(), m.t.tenantId, old],
      );
      await platformSql(
        `insert into platform.billing_end_checks (stripe_subscription_id, period_unpaid)
         values ($1::text, true)`,
        [old],
      );
      expect(await now(m.host)).toEqual(both('off: closed'));
    } finally {
      await platformSql(
        'delete from platform.billing_end_checks where stripe_subscription_id = $1',
        [old],
      );
    }
  });

  it('one whose subscription ended because nobody paid did not cancel: the choice stands', async () => {
    await setOverdue(m.t.tenantId, DAYS.shut);
    await subscribe(m, { ...OVER, until: -20, asked: false });
    for (const [choice, want] of [
      ['keep', 'pages'],
      ['until_shut', 'off: shut'],
    ] as const) {
      await chooseUnpaid(m.t.tenantId, choice);
      expect(await now(m.host), choice).toEqual(both(want));
    }
  });

  it('200 requests ask once in 20 s, and one that subscribes again is back after them', async () => {
    await chooseUnpaid(m.t.tenantId, 'keep');
    await subscribe(m, OVER);
    const { clock, said } = gateOn();
    db.asked.length = 0;
    for (let n = 0; n < 200; n += 1) {
      clock.now = 5_000_000 + n * 100;
      expect(await said(m.host, n % 2 === 0 ? 'live' : 'open')).toBe('off: closed');
    }
    expect(askedOf('name', 'presets', 'end', 'tenant')).toEqual(['name', 'presets', 'end']);
    clock.now = 5_000_000 + SITE_RUNTIME_TTL_MS;
    expect(await said(m.host)).toBe('off: closed');
    expect(askedOf('end')).toEqual(['end', 'end']);
    await subscribe(m, { status: 'active', until: 30, asked: false });
    clock.now += SITE_RUNTIME_TTL_MS;
    expect(await said(m.host)).toBe('open');
  });

  it('a question that fails is an error, neither online nor off, and is not kept', async () => {
    await chooseUnpaid(m.t.tenantId, 'keep');
    for (const [asked, want] of [
      [true, 'off: closed'],
      [false, 'pages'],
    ] as const) {
      await setOverdue(m.t.tenantId, DAYS.shut);
      await subscribe(m, { ...OVER, until: -20, asked });
      const { clock, said } = gateOn();
      db.down.add('end');
      for (const how of ['live', 'open'] as const) {
        await expect(said(m.host, how)).rejects.toThrow('no answer: end');
      }
      db.down.clear();
      expect(await said(m.host)).toBe(want);
      db.down.add('end');
      clock.now += SITE_RUNTIME_TTL_MS - 1;
      expect(await said(m.host)).toBe(want);
      clock.now += 1;
      await expect(said(m.host)).rejects.toThrow('no answer: end');
      db.down.clear();
    }
  });
});

describe('what wins over every choice', () => {
  it.each(CHOICES)(
    '%s: closed by staff, paying or not, and nobody asks for the choice',
    async (choice) => {
      try {
        await chooseUnpaid(one.t.tenantId, choice);
        await setTenantStatus(one.t.tenantId, 'closed');
        for (const days of [null, DAYS.restricted, DAYS.shut]) {
          await setOverdue(one.t.tenantId, days);
          expect(await now(one.host), String(days)).toEqual(both('off: closed'));
        }
        expect(askedOf('name', 'presets', 'tenant')).toEqual([]);
      } finally {
        await setTenantStatus(one.t.tenantId, 'active');
        await setOverdue(one.t.tenantId, null);
        await chooseUnpaid(one.t.tenantId, undefined);
      }
    },
  );

  it('closed at the end of a trial nobody paid; while that trial is read-only the choice counts', async () => {
    const m = await company();
    const ended = (days: number) =>
      platformSql(
        `insert into platform.tenant_billing (tenant_id, trial_ends_at, updated_at)
         values ($1::uuid, now() - $2::int * '1 day'::interval, now())
         on conflict (tenant_id) do update set trial_ends_at = excluded.trial_ends_at`,
        [m.t.tenantId, days],
      );
    for (const choice of CHOICES) {
      await chooseUnpaid(m.t.tenantId, choice);
      await ended(31);
      expect(await now(m.host), choice).toEqual(both('off: closed'));
      await ended(1);
      const readOnly = choice === 'until_restricted' ? 'off: restricted' : 'presentation';
      expect(await now(m.host), choice).toEqual(both(readOnly));
    }
  });

  it('opened again by staff (TUI08): the website is back, with what its stage and the choice say', async () => {
    const m = await company();
    await chooseUnpaid(m.t.tenantId, 'keep');
    const { clock, said } = gateOn();
    for (const [days, mode] of [
      [null, 'open'],
      [DAYS.restricted, 'presentation'],
      [DAYS.shut, 'pages'],
    ] as const) {
      await setOverdue(m.t.tenantId, days);
      await setTenantStatus(m.t.tenantId, 'closed');
      clock.now += SITE_RUNTIME_TTL_MS;
      expect(await said(m.host), mode).toBe('off: closed');
      await setTenantStatus(m.t.tenantId, 'active');
      clock.now += SITE_RUNTIME_TTL_MS;
      expect(await said(m.host)).toBe(mode);
    }
  });

  it('a shut date staff gave ends with its debt (5985): the next debt has its own days', async () => {
    const m = await company();
    await setOverdue(m.t.tenantId, DAYS.restricted);
    expect(await now(m.host)).toEqual(both('presentation'));
    await platformSql(
      `insert into platform.tenant_overrides (tenant_id, shut_until)
       values ($1::uuid, now() - '1 hour'::interval)
       on conflict (tenant_id) do update set shut_until = excluded.shut_until`,
      [m.t.tenantId],
    );
    expect(await now(m.host)).toEqual(both('off: shut'));
    await setOverdue(m.t.tenantId, null);
    expect(await now(m.host)).toEqual(both('open'));
    await setOverdue(m.t.tenantId, DAYS.restricted);
    expect(await now(m.host)).toEqual(both('presentation'));
  });

  it('a deleted company, whose name a gate still keeps', async () => {
    const m = await company();
    await chooseUnpaid(m.t.tenantId, 'keep');
    await setOverdue(m.t.tenantId, DAYS.shut);
    const { clock, said } = gateOn();
    expect(await said(m.host)).toBe('pages');
    for (const table of ['site_domains', 'tenant_domains', 'tenant_overrides', 'tenant_billing']) {
      await platformSql(`delete from platform.${table} where tenant_id = $1::uuid`, [m.t.tenantId]);
    }
    await platformSql('delete from platform.tenants where id = $1::uuid', [m.t.tenantId]);
    clock.now += SITE_RUNTIME_TTL_MS;
    expect([await said(m.host), await said(m.host, 'open')]).toEqual(both('off: closed'));
    expect(await now(m.host)).toEqual(both('unknown'));
  });

  it('the switch, the feature, a paused and a stopped site, in both stages', async () => {
    const { t, siteId, host } = one;
    const offs: [string, string[], (off: boolean) => Promise<unknown>][] = [
      [
        'the switch',
        both('off: switch'),
        async (off) => {
          db.switchedOff = off;
        },
      ],
      [
        'the feature',
        both('off: feature'),
        (off) => setFeatures(t.tenantId, { 'sites.core': !off }),
      ],
      ['stopped', both('off: stopped'), (off) => setStatus(t, siteId, off ? 'stopped' : 'live')],
      // Its private preview is shown as today.
      [
        'paused',
        ['off: paused', 'the mode'],
        (off) => setStatus(t, siteId, off ? 'paused' : 'live'),
      ],
    ];
    try {
      await chooseUnpaid(t.tenantId, 'keep');
      for (const [stage, mode] of [
        ['restricted', 'presentation'],
        ['shut', 'pages'],
      ] as const) {
        await setOverdue(t.tenantId, DAYS[stage]);
        for (const [name, want, set] of offs) {
          await set(true);
          const expected = want.map((word) => (word === 'the mode' ? mode : word));
          expect(await now(host), `${name}, ${stage}`).toEqual(expected);
          await set(false);
          expect(await now(host), `${name} undone, ${stage}`).toEqual(both(mode));
        }
      }
    } finally {
      await setOverdue(t.tenantId, null);
      await chooseUnpaid(t.tenantId, undefined);
    }
  });
});

describe('where the choice comes from', () => {
  it("the plan's preset, a named one that wins over it whole, and the plan again", async () => {
    const m = await company(await planWith('keep'));
    await setOverdue(m.t.tenantId, DAYS.shut);
    expect(await now(m.host)).toEqual(both('pages'));
    await chooseUnpaid(m.t.tenantId, 'until_shut');
    expect(await now(m.host)).toEqual(both('off: shut'));
    // A named preset without the setting takes the place of the plan's whole preset.
    await platformSql(
      `delete from platform.module_setting_presets p using platform.tenant_overrides o
        where o.tenant_id = $1::uuid and p.preset = o.setting_preset`,
      [m.t.tenantId],
    );
    expect(await now(m.host)).toEqual(both('off: shut'));
    await chooseUnpaid(m.t.tenantId, undefined);
    expect(await now(m.host)).toEqual(both('pages'));
  });

  it('another plan: its choice as soon as the plan itself is seen, and never a second wait', async () => {
    const [keeps, ends] = [await planWith('keep'), await planWith('until_restricted')];
    const m = await company(keeps);
    await setOverdue(m.t.tenantId, DAYS.shut);
    const { clock, said } = gateOn();
    // The plan is kept from here, the choice only from 15 s later.
    db.down.add('presets');
    await expect(said(m.host)).rejects.toThrow('no answer: presets');
    db.down.clear();
    clock.now += 15_000;
    expect(await said(m.host)).toBe('pages');
    await setPlan(m, ends);
    clock.now += SITE_RUNTIME_TTL_MS - 15_000 - 1;
    expect(await said(m.host)).toBe('pages');
    clock.now += 1;
    expect(await said(m.host)).toBe('off: shut');
    await setPlan(m, keeps);
    expect(await now(m.host)).toEqual(both('pages'));
  });

  it("a row in the tenant's own settings changes nothing, and is not read", async () => {
    const m = await company();
    await tenantSql(m.t, 'migrator', [
      [
        `insert into tenant.module_settings (tenant_id, module, key, value)
         values ($1::uuid, 'sites', 'unpaid.website', '"keep"'::jsonb)`,
        [m.t.tenantId],
      ],
    ]);
    await setOverdue(m.t.tenantId, DAYS.shut);
    expect(await now(m.host)).toEqual(both('off: shut'));
    expect(askedOf('tenant')).toEqual([]);
    await chooseUnpaid(m.t.tenantId, 'until_restricted');
    await setOverdue(m.t.tenantId, DAYS.restricted);
    expect(await now(m.host)).toEqual(both('off: restricted'));
    expect(warned).not.toHaveBeenCalled();
  });
});

describe('how long the choice is kept', () => {
  it('a change is seen at 20 s and not before, both ways: within 90 s with the 60 s of the network', async () => {
    expect(SITE_RUNTIME_TTL_MS + 60_000).toBeLessThan(90_000);
    try {
      await setOverdue(one.t.tenantId, DAYS.shut);
      const { clock, said } = gateOn();
      expect(await said(one.host)).toBe('off: shut');
      for (const [value, before, after] of [
        ['keep', 'off: shut', 'pages'],
        [undefined, 'pages', 'off: shut'],
      ] as const) {
        await chooseUnpaid(one.t.tenantId, value);
        clock.now += SITE_RUNTIME_TTL_MS - 1;
        // Asked just before the end does not make it last longer.
        expect(await said(one.host)).toBe(before);
        clock.now += 1;
        expect(await said(one.host)).toBe(after);
      }
    } finally {
      await setOverdue(one.t.tenantId, null);
      await chooseUnpaid(one.t.tenantId, undefined);
    }
  });

  it('a site whose company pays, or is late by less than 14 days, asks for no preset', async () => {
    try {
      await chooseUnpaid(one.t.tenantId, 'until_restricted');
      for (const days of [DAYS.ok, DAYS.past_due]) {
        await setOverdue(one.t.tenantId, days);
        db.asked.length = 0;
        expect(await gateOn().said(one.host)).toBe('open');
        expect(db.asked).toEqual(['runtime', 'tenant']);
      }
    } finally {
      await setOverdue(one.t.tenantId, null);
      await chooseUnpaid(one.t.tenantId, undefined);
    }
  });

  it.each([
    ['restricted', 'keep', 'presentation'],
    ['restricted', 'until_restricted', 'off: restricted'],
    ['shut', 'keep', 'pages'],
    ['shut', undefined, 'off: shut'],
  ] as const)('200 requests in %s with %s ask once in 20 s', async (stage, choice, want) => {
    try {
      await chooseUnpaid(one.t.tenantId, choice);
      await setOverdue(one.t.tenantId, DAYS[stage]);
      const { clock, said } = gateOn();
      db.asked.length = 0;
      for (let n = 0; n < 200; n += 1) {
        clock.now = 5_000_000 + n * 100;
        expect(await said(one.host, n % 2 === 0 ? 'live' : 'open')).toBe(want);
      }
      expect(askedOf('name', 'presets')).toEqual(['name', 'presets']);
      // One that is off reads nothing of the tenant's own database.
      if (want.startsWith('off')) expect(askedOf('tenant')).toEqual([]);
      clock.now = 5_000_000 + SITE_RUNTIME_TTL_MS;
      expect(await said(one.host)).toBe(want);
      expect(askedOf('name', 'presets')).toEqual(['name', 'presets', 'name', 'presets']);
    } finally {
      await setOverdue(one.t.tenantId, null);
      await chooseUnpaid(one.t.tenantId, undefined);
    }
  });

  it('a reading that fails throws, is not kept, and the next one works', async () => {
    try {
      await chooseUnpaid(one.t.tenantId, 'keep');
      await setOverdue(one.t.tenantId, DAYS.shut);
      const { clock, said } = gateOn();
      for (const part of ['name', 'presets'] satisfies Part[]) {
        db.down.add(part);
        for (const how of ['live', 'open'] as const) {
          await expect(said(one.host, how), part).rejects.toThrow(`no answer: ${part}`);
        }
        db.down.clear();
      }
      expect(await said(one.host)).toBe('pages');
      // What is kept goes on being answered; after its time the error shows, and it is no "off".
      db.down.add('presets');
      clock.now += SITE_RUNTIME_TTL_MS - 1;
      expect(await said(one.host)).toBe('pages');
      clock.now += 1;
      await expect(said(one.host)).rejects.toThrow('no answer: presets');
      db.down.clear();
      expect(await said(one.host)).toBe('pages');
    } finally {
      await setOverdue(one.t.tenantId, null);
      await chooseUnpaid(one.t.tenantId, undefined);
    }
  });
});
