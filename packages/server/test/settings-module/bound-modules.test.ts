// The modules that keep their settings themselves (design part 60, 4.6; autobuild/SPEC.md Q60.63) beside
// what they are bound to: limits, steps, options and defaults are those of the contract's schemas;
// 500 answers each, made by the modules' own code, go through `pick` and `input` and come out as the
// same document; and against the real procedures a form saved unchanged leaves the row as it was,
// while a refusal comes back at its setting. The server's own reader refuses the three.
import { contract, schemas } from '@erp/api-contract';
import { closeConnections } from '@erp/db/testing';
import { type NumberDescription, validateSetting } from '@erp/settings-registry';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { documents, freeze, unchanged } from '../../../module-registry/test/bound-documents.ts';
import { problemsOfForm } from '../../../runtime/src/data/module-settings/problems.ts';
import { readDeviceSetting } from '../../src/device/mode.ts';
import { cleanReplyTo } from '../../src/email/senders.ts';
import { readScheduleSettings } from '../../src/schedule/settings.ts';
import { moduleSettingsFor } from '../../src/settings-module/index.ts';
import { testApp } from '../../src/testing.ts';
import { grantFeatures } from '../inbox/support.ts';
import { answer, crmWorkspace, type Workspace } from '../procedures/support.ts';
import {
  BOUND_NAMES,
  type BoundName,
  BY_HAND,
  CALLABLE,
  type Doc,
  declaredOf,
  entryOf,
  FEATURES,
  rowOf,
  stateOf,
} from './bound-support.ts';
import { asMigrator, failure, freshTenant } from './fixtures.ts';

/** The schemas and the rights of a procedure, by its path. */
const procedureOf = (path: string) => {
  const node = path
    .split('.')
    .reduce<unknown>((at, name) => (at as Record<string, unknown>)[name], contract);
  const { inputSchema, outputSchema, meta } = (node as { '~orpc': Record<string, unknown> })[
    '~orpc'
  ];
  return { input: inputSchema as z.ZodType, output: outputSchema as z.ZodType, meta };
};
const describedAs = <D>(name: BoundName, key: string) =>
  declaredOf(name).find(key)?.field.description as D;

describe('the declarations beside the contract', () => {
  it('the catalogue: the two procedures of each, with the feature and the grant of their meta', () => {
    for (const name of BOUND_NAMES) {
      const { read, write } = entryOf(name);
      expect([read.procedure, write.procedure]).toEqual(Object.values(BY_HAND[name]));
      for (const { procedure, ...rights } of [read, write]) {
        expect(CALLABLE.has(procedure), procedure).toBe(true);
        expect(procedureOf(procedure).meta, procedure).toEqual(rights);
      }
    }
  });

  it('device: the modes of the contract, and the one in force without a row', async () => {
    const { options } = describedAs<{ options: { value: string }[] }>('device', 'mode');
    const { shape } = procedureOf(BY_HAND.device.write).input as z.ZodObject<{
      mode: z.ZodEnum;
    }>;
    expect(options.map(({ value }) => value)).toEqual(shape.mode.options);
    expect(declaredOf('device').find('mode')?.default).toBe(await storedMode(undefined));
  });

  it('email: the longest address the server takes, and none by default', () => {
    for (const key of ['reply_to', 'alert_email']) {
      const { maxLength } = describedAs<{ maxLength: number }>('email', key);
      expect(cleanReplyTo(`a@${'b'.repeat(maxLength - 2)}`)).toHaveLength(maxLength);
      expect(() => cleanReplyTo(`a@${'b'.repeat(maxLength - 1)}`)).toThrow();
    }
    const { settings, spec } = declaredOf('email');
    const defaults = Object.fromEntries(settings.map((one) => [one.key, one.default]));
    expect(spec.write.input(defaults, 0, {}, {})).toEqual({
      replyTo: null,
      alertEmail: null,
      expectedVersion: 0,
    });
  });

  const { shape } = schemas.scheduleRulesSchema;
  const ruleOf = (key: string) =>
    declaredOf('schedule').spec.write.paths[key]?.replace('rules.', '') as schemas.ScheduleRulesKey;
  const keys = declaredOf('schedule').settings.map(({ key }) => key);

  it('schedule: a setting for every rule of the contract, and each default', () => {
    expect(keys.map(ruleOf).sort()).toEqual(Object.keys(shape).sort());
    const defaults = schemas.scheduleRulesSchema.parse({});
    for (const key of keys) {
      expect(declaredOf('schedule').find(key)?.default, key).toEqual(defaults[ruleOf(key)]);
    }
  });

  it('schedule: each number has the limits and the step of the contract, number by number', () => {
    const numbers = keys.filter((key) => key !== 'time_zone' && key !== 'weekly');
    expect(numbers).toHaveLength(7);
    for (const key of numbers) {
      const described = describedAs<NumberDescription | { inner: NumberDescription }>(
        'schedule',
        key,
      );
      const { min, max, step, integer } = 'inner' in described ? described.inner : described;
      expect(integer, key).toBe(true);
      for (let n = -10; n <= 1000; n++) {
        const inStep = n >= min && n <= max && n % (step ?? 1) === 0;
        expect(shape[ruleOf(key)].safeParse(n).success, `${key} ${n}`).toBe(inStep);
      }
      expect(shape[ruleOf(key)].safeParse(min + 0.5).success, key).toBe(false);
      const nullable = shape[ruleOf(key)].safeParse(null).success;
      expect('inner' in described, key).toBe(nullable);
    }
  });

  it('schedule: the days, the most spans of a day and the longest zone', () => {
    const weekly = describedAs<{ properties: { name: string; field: { maxItems: number } }[] }>(
      'schedule',
      'weekly',
    );
    expect(weekly.properties.map(({ name }) => name)).toEqual([...schemas.WEEKDAYS]);
    for (const { field } of weekly.properties) {
      expect(field.maxItems).toBe(schemas.SCHEDULE_INTERVALS_MAX);
    }
    const field = declaredOf('schedule').find('time_zone')?.field;
    const known = Intl.supportedValuesOf('timeZone');
    for (const zone of [...known, 'UTC', 'utc', 'Etc/GMT+12', 'EST5EDT', 'US/Pacific']) {
      expect(shape.timeZone.safeParse(zone).success, zone).toBe(true);
      expect(field?.schema.safeParse(zone), zone).toEqual({ success: true, data: zone });
    }
  });
});

// ---------- 500 answers each, as the modules' own code makes them ----------

type Reads = Parameters<typeof readScheduleSettings>[0];
/** A tenant database that holds `row` and nothing else. */
const holding = (row: Doc | undefined) =>
  ({
    read: (run: (tx: unknown) => Promise<unknown>) =>
      run({ tenantId: 't', query: async () => (row ? [row] : []) }),
  }) as unknown as Reads;
const storedMode = (mode: string | undefined) =>
  readDeviceSetting({ db: holding(mode === undefined ? undefined : { mode }) });

const SEED = 60_63;
const made = documents(SEED);
/** Values no rule takes, which the module's reader replaces. */
const JUNK = [null, '', 'Mars/Base', -5, 7.5, 9999, [], {}, [{ open: '9', close: '8' }], true];
/** Rules as they may lie in the table: some missing, some of an older or a newer server. */
const storedRules = (): Doc => {
  const rules: Doc = { ...made.rules(), ...made.added() };
  for (const key of Object.keys(rules)) {
    const fate = made.random();
    if (fate < 0.1) delete rules[key];
    else if (fate < 0.25) rules[key] = made.oneOf(JUNK);
  }
  return JSON.parse(JSON.stringify(rules)) as Doc;
};
/** An address as somebody types it, through the server's own check. */
const cleaned = (): string | null => {
  if (made.random() < 0.3) return cleanReplyTo(null);
  return cleanReplyTo(`${made.oneOf(['', ' ', '\t'])}${made.address()}${made.oneOf(['', '  '])}`);
};
const ANSWER: Record<BoundName, () => Promise<Doc>> = {
  device: async () => ({
    mode: await storedMode(made.oneOf([undefined, 'device', 'memory', 'later'])),
  }),
  email: async () => ({ ...made.answers.email(), replyTo: cleaned(), alertEmail: cleaned() }),
  schedule: async () => {
    const row = made.random() < 0.05 ? undefined : { rules: storedRules(), version: 1 };
    return { ...made.answers.schedule(), ...(await readScheduleSettings(holding(row))) };
  },
};

describe.each(BOUND_NAMES)('%s: 500 answers of its own code', (name) => {
  const { settings, spec } = declaredOf(name);
  let answers: Doc[];
  beforeAll(async () => {
    answers = [];
    for (let i = 0; i < 500; i++) answers.push(freeze(await ANSWER[name]()));
  });

  it('are answers of the contract', () => {
    const { output } = procedureOf(spec.read.procedure);
    for (const one of answers) expect(output.safeParse(one)).toEqual({ success: true, data: one });
  });

  it('pick gives each setting a value its field takes, as it is', () => {
    for (const one of answers) {
      const { values } = spec.read.pick(one);
      expect(Object.keys(values).sort()).toEqual(settings.map(({ key }) => key).sort());
      for (const setting of settings) {
        const value = values[setting.key];
        expect(validateSetting(setting, value), `${setting.key} of ${JSON.stringify(one)}`).toEqual(
          {
            ok: true,
            value,
          },
        );
      }
    }
  });

  it('input of the untouched values: the contract takes it, and it is the same document', () => {
    const { input } = procedureOf(spec.write.procedure);
    for (const one of answers) {
      const { values, version } = spec.read.pick(one);
      const sent = spec.write.input(values, version, {}, one);
      expect(input.safeParse(sent), JSON.stringify(one)).toEqual({ success: true, data: sent });
      expect(sent).toEqual(unchanged(name, one));
    }
  });
});

it('a character only half there is stored as another one, and that one the field takes', () => {
  const stored = cleanReplyTo('a\ud800b@example.test')?.toWellFormed();
  const setting = declaredOf('email').find('reply_to');
  expect(setting && validateSetting(setting, stored)).toEqual({ ok: true, value: stored });
});

// ---------- the real procedures ----------

const app = testApp();
let ws: Workspace;
beforeAll(async () => {
  ws = await crmWorkspace();
  await grantFeatures(ws.tenantId, FEATURES);
}, 120_000);
afterAll(() => closeConnections());

const call = <T = Doc>(path: string, input?: unknown) =>
  answer<T>(app.as(ws.members.admin.session, ws.host).call(path, input));
const readNow = async (name: BoundName): Promise<Doc> => {
  const res = await call(BY_HAND[name].read);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
};
/** What a form sends after `changes` to the values of `read`. */
const formOf = (name: BoundName, read: Doc, changes: Doc = {}) => {
  const { spec } = declaredOf(name);
  const { values, version } = spec.read.pick(read);
  return spec.write.input({ ...values, ...changes }, version, {}, read);
};
/** The row without what every write moves. */
const kept = async (name: BoundName) => {
  const {
    version: _v,
    updated_at: _at,
    updated_by: _by,
    ...row
  } = (await rowOf(ws.tenantId, name)) as Doc;
  return row;
};

describe.each(BOUND_NAMES)('%s against its procedures', (name) => {
  it('before anything is saved, the values are the defaults', async () => {
    expect(await rowOf(ws.tenantId, name)).toBeUndefined();
    const { values } = declaredOf(name).spec.read.pick(await readNow(name));
    for (const { key, default: value } of declaredOf(name).settings) {
      expect(values[key], key).toEqual(value);
    }
  });

  it('written by hand, read through pick, saved unchanged: the row holds the same values', async () => {
    for (let i = 0; i < 12; i++) {
      const before = await readNow(name);
      const written = unchanged(name, { ...made.answers[name](), version: before.version });
      const byHand = await call(BY_HAND[name].write, written);
      expect(byHand.status, JSON.stringify(byHand.data)).toBe(200);
      const row = await kept(name);
      const read = await readNow(name);
      const saved = await call(entryOf(name).write.procedure, formOf(name, read));
      expect(saved.status, JSON.stringify(saved.data)).toBe(200);
      expect(await kept(name)).toEqual(row);
      const { version: _v, ...values } = unchanged(name, await readNow(name));
      const { version: _w, expectedVersion: _e, ...first } = written;
      expect(values).toMatchObject(first);
    }
  });
});

it('schedule: a stored rule nobody here knows survives a form saved unchanged', async () => {
  await asMigrator(
    ws.tenantId,
    `update tenant.schedule_settings set rules = rules || '{"later": {"x": 1}}'::jsonb
      where tenant_id = $1::uuid`,
    [ws.tenantId],
  );
  const row = await kept('schedule');
  const saved = await call('schedule.settings.set', formOf('schedule', await readNow('schedule')));
  expect(saved.status).toBe(200);
  expect(await kept('schedule')).toEqual(row);
});

describe('what the procedures refuse', () => {
  it.each(['email', 'schedule'] as const)(
    '%s: an old version is a CONFLICT, and nothing is written',
    async (name) => {
      const old = await readNow(name);
      expect((await call(BY_HAND[name].write, formOf(name, old))).status).toBe(200);
      const before = await stateOf(ws.tenantId);
      const res = await call<{ code: string }>(BY_HAND[name].write, formOf(name, old));
      expect([res.status, res.data.code]).toEqual([409, 'CONFLICT']);
      expect(await stateOf(ws.tenantId)).toEqual(before);
    },
  );

  const monday = (...spans: [string, string][]) => ({
    weekly: {
      ...(declaredOf('schedule').find('weekly')?.default as Doc),
      monday: spans.map(([open, close]) => ({ open, close })),
    },
  });
  it.each<[string, BoundName, Doc, string[]]>([
    ['a wrong reply address', 'email', { reply_to: 'no address' }, ['reply_to']],
    ['a wrong alert address', 'email', { alert_email: 'a@b@c' }, ['alert_email']],
    ['a zone nobody knows', 'schedule', { time_zone: 'Mars/Base' }, ['time_zone']],
    ['no zone', 'schedule', { time_zone: '' }, ['time_zone']],
    ['a length out of step', 'schedule', { meeting_minutes: 12 }, ['meeting_minutes']],
    ['too many a day', 'schedule', { max_per_day: 51 }, ['max_per_day']],
    [
      'an end before its start',
      'schedule',
      monday(['08:00', '09:00'], ['12:00', '11:00']),
      ['weekly.monday.1.close'],
    ],
    [
      'two spans that overlap',
      'schedule',
      monday(['08:00', '12:00'], ['11:00', '13:00']),
      ['weekly.monday.1.open'],
    ],
  ])(
    '%s comes back at its setting and place, and nothing is written',
    async (_n, name, typed, at) => {
      const read = await readNow(name);
      const before = await stateOf(ws.tenantId);
      const { procedure } = entryOf(name).write;
      const res = await call<{ code: string; data: unknown }>(procedure, formOf(name, read, typed));
      expect(res.status, JSON.stringify(res.data)).toBeGreaterThanOrEqual(400);
      expect(res.status).toBeLessThan(500);
      const problems = problemsOfForm(res.data, declaredOf(name).spec.write.paths);
      expect(problems.map(({ path }) => path)).toEqual(at);
      expect(await stateOf(ws.tenantId)).toEqual(before);
    },
  );
});

it('the reader of the registry refuses each of the three: their own code reads them', async () => {
  const { db, planKey } = await freshTenant();
  const reader = moduleSettingsFor({ db, runtime: { planKey } });
  for (const name of BOUND_NAMES) {
    const key = declaredOf(name).settings[0]?.key as string;
    for (const read of [reader.resolve(name), reader.view(name), reader.value(name, key)]) {
      expect(await failure(read), name).toMatchObject({
        name: 'SettingKeptByModuleError',
        message: expect.stringContaining(BY_HAND[name].read),
      });
    }
  }
});
