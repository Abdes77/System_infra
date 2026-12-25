// The features `me.get` tells a browser under the stop of the personal layer (TUP5S05a, docs/design/
// part-47.md section 8): each of the four keys leaves the answer with its own part of the stop,
// everything else of the answer stays, and `device.open`, which answers the same `me`, says the same.
// A tenant without the keys costs what it did. The stop is given with `usePersonalSwitch`, never
// written: its row is one for every test file.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PersonalSwitch } from '../../src/personal/switch.ts';
import { buildMe } from '../../src/procedures/me.ts';
import { type TestApp, testApp, usePersonalSwitch } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, type Workspace } from '../procedures/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import { countStatements } from '../support/statements.ts';
import { ALL_ON, createPersonalWorld, PARTS, type PersonalWorld } from './support.ts';

// The stored stop, with its reads counted; with `fails` set a read is refused as a database would.
const stored = vi.hoisted(() => ({ reads: 0, fails: false }));
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    platformApi: (...args: Parameters<typeof real.platformApi>) => {
      const api = real.platformApi(...args);
      return {
        ...api,
        async personal_switch() {
          stored.reads += 1;
          if (stored.fails) throw new Error('no platform database');
          return api.personal_switch();
        },
      };
    },
  };
});

afterEach(() => usePersonalSwitch(null));
afterEach(() => {
  vi.useRealTimers();
  stored.fails = false;
});
afterAll(removeSupportStaff);

const ALL_OFF: PersonalSwitch = { layout: false, fields: false, pages: false, share: false };
const KEYS = PARTS.map((part) => `personal.${part}`);
const personalOf = (features: readonly string[]) =>
  features.filter((key) => key.startsWith('personal.')).sort();
const othersOf = (features: readonly string[]) =>
  features.filter((key) => !key.startsWith('personal.'));

type Me = { features: string[] } & Record<string, unknown>;

let w: PersonalWorld;
/** A workspace with none of the four keys. */
let plain: Workspace;
/** The real procedures (the world's own app puts a probe in the place of `me.get`). */
let app: TestApp;
beforeAll(async () => {
  w = await createPersonalWorld(['device.copy']);
  plain = await crmWorkspace();
  app = testApp({ now: () => 0 });
}, 240_000);

async function meOf(ws: Workspace): Promise<Me> {
  const { status, data } = await app.as(ws.members.admin.session, ws.host).call('me.get');
  expect(status).toBe(200);
  return data as Me;
}

describe('me.get under the stop of the personal layer', () => {
  it('me personal: each part of the stop takes its own key out, and nothing else of the answer changes', async () => {
    usePersonalSwitch(ALL_ON);
    const whole = await meOf(w.a);
    expect(personalOf(whole.features)).toEqual([...KEYS].sort());
    expect(othersOf(whole.features).length).toBeGreaterThan(0);
    for (const part of PARTS) {
      usePersonalSwitch({ ...ALL_ON, [part]: false });
      const me = await meOf(w.a);
      const features = whole.features.filter((key) => key !== `personal.${part}`);
      // The rest is the same, `permissionsVersion` and the order of the features too.
      expect(me, part).toEqual({ ...whole, features });
    }
  });

  it('me personal: the whole stop takes the four keys out and leaves the other keys', async () => {
    usePersonalSwitch(ALL_ON);
    const whole = await meOf(w.a);
    usePersonalSwitch(ALL_OFF);
    const stopped = await meOf(w.a);
    expect(stopped).toEqual({ ...whole, features: othersOf(whole.features) });
    expect(personalOf(stopped.features)).toEqual([]);
    // Switched on again, every key is back at the next reading.
    usePersonalSwitch(ALL_ON);
    expect(await meOf(w.a)).toEqual(whole);
  });

  it('me personal: a key the tenant does not have is not told, whatever the stop says, and the context keeps its own', async () => {
    const one = await crmWorkspace();
    await overrideFeatures(one.tenantId, { 'personal.pages': true });
    for (const [works, keys] of [
      [ALL_ON, ['personal.pages']],
      [{ ...ALL_OFF, pages: true }, ['personal.pages']],
      [{ ...ALL_ON, pages: false }, []],
    ] as const) {
      usePersonalSwitch(works);
      expect(personalOf((await meOf(one)).features)).toEqual(keys);
    }
    // `ctx.features` decides which procedures exist: the answer never changes it.
    usePersonalSwitch(ALL_OFF);
    const ctx = await w.contextOf(w.owner);
    const before = [...ctx.features];
    expect(personalOf((await buildMe(ctx)).features)).toEqual([]);
    expect(ctx.features).toEqual(before);
    expect(personalOf(ctx.features)).toEqual([...KEYS].sort());
  }, 60_000);

  it('me personal: with settings.module the stop takes the entry of the page out beside the features, and nothing else', async () => {
    const one = await crmWorkspace();
    await overrideFeatures(one.tenantId, { 'settings.module': true, 'personal.fields': true });
    usePersonalSwitch(ALL_ON);
    const whole = await meOf(one);
    const { settings } = whole.shell as { settings: { key: string }[] };
    expect(settings.map((e) => e.key)).toContain('personal');
    // A part the company does not have changes nothing.
    usePersonalSwitch({ ...ALL_OFF, fields: true });
    expect(await meOf(one)).toEqual(whole);
    usePersonalSwitch({ ...ALL_ON, fields: false });
    expect(await meOf(one)).toEqual({
      ...whole,
      features: whole.features.filter((key) => key !== 'personal.fields'),
      shell: { ...(whole.shell as object), settings: settings.filter((e) => e.key !== 'personal') },
    });
  });

  it('me personal: a tenant without the four keys never asks for the stop and sends the statements it did', async () => {
    const call = (ws: Workspace) => app.as(ws.members.admin.session, ws.host).call('me.get');
    const count = (ws: Workspace) =>
      countStatements(async () => {
        expect((await call(ws)).status).toBe(200);
      });
    await call(plain);
    await call(w.a);
    // What `me.get` costs without the stop: the answer is given, so nothing is read for it.
    usePersonalSwitch(ALL_ON);
    const cost = await count(w.a);
    usePersonalSwitch(null);
    // Later than anything this process may remember of the stop.
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 6_000 });
    stored.reads = 0;
    expect(await count(plain)).toBe(cost);
    expect(stored.reads).toBe(0);
    // The control: with the keys the stop is read once, one statement, and then not again for 5 s.
    expect(await count(w.a)).toBe(cost + 1);
    expect(stored.reads).toBe(1);
    vi.setSystemTime(Date.now() + 4_900);
    expect(await count(w.a)).toBe(cost);
    expect(stored.reads).toBe(1);
  });

  it('me personal: device.open answers the same me, without the stopped keys', async () => {
    const client = app.as(w.a.members.admin.session, w.a.host);
    for (const works of [ALL_ON, { ...ALL_ON, fields: false }, ALL_OFF]) {
      usePersonalSwitch(works);
      const { status, data } = await client.call('device.open', { storeId: null, index: null });
      expect(status).toBe(200);
      const { me } = data as { me: Me };
      expect(personalOf(me.features)).toEqual(
        PARTS.filter((part) => works[part])
          .map((part) => `personal.${part}`)
          .sort(),
      );
      expect(me).toEqual(await meOf(w.a));
    }
  });

  it('me personal: a stop that cannot be read takes the four keys out, and me.get still answers', async () => {
    usePersonalSwitch(ALL_ON);
    const ctx = await w.contextOf(w.owner);
    const whole = await buildMe(ctx);
    usePersonalSwitch(null);
    stored.fails = true;
    stored.reads = 0;
    // Values read by an earlier test stand in for a failed read for a minute: past them.
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 600_000 });
    const me = await buildMe(ctx);
    expect(stored.reads).toBe(1);
    expect(me).toEqual({ ...whole, features: othersOf(whole.features) });
  });
});
