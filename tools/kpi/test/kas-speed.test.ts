// biome-ignore-all lint/suspicious/noTemplateCurlyInString: these are texts of the source, not templates
// KAS6, KAS8 and KAS10 on small numbers (TAS1S10b): each measurement can fail. The faults are lines changed
// in the bundle of the child processes, never in the product: a statement that sleeps, a query that no
// index serves, a stop that is not looked at. The databases are this file's own, copies of the scratch
// template of the global setup.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createFromScratchTemplate } from '../../../packages/db/src/testing.ts';
import { psql } from '../../db/lib.mjs';
import { bundleChild, dropDatabase, makeDatabase, stopAll } from '../assistant/database.mjs';
import { readingOf as kas6, sendsOf } from '../assistant/kas6.mjs';
import { readingOf as kas8, runOn, timeOf, wholeReads } from '../assistant/kas8.mjs';
import { fill, LEFT_ALONE } from '../assistant/kas8-fill.mjs';
import {
  readingOf as kas10,
  lateness,
  makeStopBase,
  measuredRun,
  runOne,
} from '../assistant/kas10.mjs';
import { quantile, TURNS_CHILD } from '../assistant/turns.mjs';

const TURNS = 'packages/server/src/assistant/turns';
/** The user's own turn is found with half a tenth of a second of sleep. */
const SLOWED = {
  file: `${TURNS}/store.ts`,
  from: "      where t.tenant_id = $1::uuid and t.id = $2::uuid and t.user_id = $3::uuid\n      ${lock ?? ''}`",
  to: "      where t.tenant_id = $1::uuid and t.id = $2::uuid and t.user_id = $3::uuid\n      and pg_sleep(0.05) is not null ${lock ?? ''}`",
};
/** The turns that were left are looked for without an index, as if there were none for them. */
const NO_INDEX = {
  file: `${TURNS}/store.ts`,
  from: 'const rows = await db.read((tx) =>\n    send<RawTurn>(',
  to: `const rows = await db.read(async (tx) => (await tx.query("select set_config('enable_indexscan', 'off', true), set_config('enable_bitmapscan', 'off', true)", [])) &&
    send<RawTurn>(`,
};
/** Nobody asks whether the assistant is still on: not before a request, nor a permit, nor a save. */
const NOT_STOPPED = [
  {
    file: `${TURNS}/call.ts`,
    from: "if (mode === 'off' || !featuresOn) run.end('off');",
    to: '',
  },
  {
    file: 'packages/server/src/assistant/state.ts',
    from: 'return { mode: await mode(), featuresOn, autosave };',
    to: "await mode(); return { mode: 'on' as const, featuresOn: true, autosave: true };",
  },
  {
    file: 'packages/server/src/procedures/assistant.ts',
    from: "if ((await assistantMode()) === 'off') throw refusal(errors, '', 'assistant_off');",
    to: '',
  },
  {
    file: 'packages/server/src/ai/actions.ts',
    from: "if (mode !== 'on' && mode !== 'ask_always') throw new ProposalRefusal('assistant_off');",
    to: '',
  },
];

const name = `erp_assistant_kpi_speed_${process.pid}`;
const make = async (of: string) => {
  dropDatabase(of);
  if (!createFromScratchTemplate(of, psql)) await makeDatabase(of);
};
const SIZE = { tenants: 40, turns: 6005, ofOne: 2000, ofUser: 50, due: 600 };
const FEW = { sends: 6, ofOne: 3 };
/** The limits of a real run take a minute and more; the stop of staff is seen within 5 s. */
const SHORT = { limitMs: 9_000, forMs: 16_000 };

let folder: string;
let base: Awaited<ReturnType<typeof makeStopBase>>;
let filled: Awaited<ReturnType<typeof fill>>;
const stopBase = `${name}_stop`;

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), 'kas-speed-'));
  base = await makeStopBase(stopBase, folder, { deals: 40, cards: 25, make });
  const own = `${name}_fill`;
  await make(own);
  psql(`drop database ${own}`);
  psql(`create database ${own} template ${stopBase} owner erp_migrator`);
  filled = await fill(own, base.world, SIZE);
}, 300_000);
afterAll(async () => {
  await stopAll();
  for (const each of [stopBase, `${name}_fill`]) {
    for (const copy of ['', '_send', '_clean', '_a', '_b']) dropDatabase(`${each}${copy}`);
  }
  rmSync(folder, { recursive: true, force: true });
}, 60_000);

const faulty = async (file: string, faults: object[]) => {
  const bundle = join(folder, file);
  await bundleChild(TURNS_CHILD, bundle, faults as never);
  return bundle;
};

describe('KAS8 on a few thousand turns', () => {
  const onFill = (bundle = base.bundle) => ({ ...base, name: `${name}_fill`, bundle });

  it('has all it asks for, and reads no large table whole', async () => {
    const run = await runOn(onFill(), filled, FEW);
    const reading = kas8(run, SIZE, FEW);
    expect(reading.value).toMatchObject({ wholeReads: 0, auditRows: 6 });
    expect(run.clean).toMatchObject({ left: 1, poisonedStays: true });
    // The plans of both statements that read all turns of one user are among them.
    expect(run.onePlans.length).toBeGreaterThanOrEqual(2);
    expect(filled).toMatchObject({ tenants: 40, ofOne: 2000, due: 600 });
    expect(filled.turns).toBeGreaterThanOrEqual(6000);
    expect(LEFT_ALONE).toBe(50);
    // Too few rows, old statistics, or a poisoned turn that went are no reading.
    for (const wrong of [
      { filled: { ...filled, turns: 5999 } },
      { filled: { ...filled, changedSince: 1 } },
      { filled: { ...filled, believed: 0 } },
      { clean: { ...run.clean, poisonedStays: false } },
      { plans: [] },
      { audit: [] },
    ]) {
      expect(kas8({ ...run, ...wrong }, SIZE, FEW).value).toBeNull();
    }
    const more = { ...run, audit: [7], seconds: 1 };
    expect(kas8(more, SIZE, FEW)).toMatchObject({ value: { auditRows: 7 }, pass: false });
  }, 240_000);

  it('a slowed statement is in the time, a sequential scan is named', async () => {
    const bundle = await faulty('slow.mjs', [SLOWED, NO_INDEX]);
    const run = await runOn(onFill(bundle), filled, FEW);
    // At least five reads of the turn in a send.
    expect(quantile(run.sends.map(timeOf), 0)).toBeGreaterThan(250);
    const reading = kas8(run, SIZE, FEW);
    expect(reading.pass).toBe(false);
    expect(reading.value).not.toMatchObject({ wholeReads: 0 });
    expect(reading.detail).toMatch(/; read whole: [a-z_, ]*assistant_turns/);
  }, 240_000);

  it('a table is large when nobody knows how many rows it has', () => {
    const plans = [{ Plan: { 'Node Type': 'Seq Scan', 'Relation Name': 'x' } }];
    expect(wholeReads(plans, new Map([['x', 1000]]))).toEqual({ big: [], small: ['x'] });
    expect(wholeReads(plans, new Map([['x', 1001]])).big).toEqual(['x']);
    expect(wholeReads(plans, new Map()).big).toEqual(['x']);
  });
});

describe('KAS6 on a few sends', () => {
  it('counts all but the time of the stand-in; too few sends are no reading', async () => {
    const own = `${stopBase}_a`;
    psql(`create database ${own} template ${stopBase} owner erp_migrator`);
    const sends = await sendsOf(own, base, { n: 6 });
    dropDatabase(own);
    for (const { ms, model, steps, statements } of sends) {
      expect(steps).toBe(4);
      // The stand-in answers at once: what is left out is next to nothing.
      expect(model).toBeLessThan(ms / 2);
      expect(statements.length).toBeGreaterThan(50);
    }
    expect(kas6({ sends }, 6).value).toBeGreaterThan(0);
    expect(kas6({ sends }, 7).value).toBeNull();
    const slow = sends.map((each) => ({ ...each, ms: each.model + 401 }));
    expect(kas6({ sends: slow }, 6)).toMatchObject({ value: 401, pass: false });
    expect(kas6({ sends: sends.map((s) => ({ ...s, steps: 3 })) }, 6).value).toBeNull();
  }, 120_000);
});

describe('KAS10 with the stop of staff', () => {
  it('nothing begins after the stop; without the question it does, and is reported', async () => {
    const run = { scope: 'all', way: 'permit', ...SHORT };
    const asIs = await measuredRun(`${stopBase}_a`, base, run);
    expect(asIs).toMatchObject({ why: [], limitMs: SHORT.limitMs });
    expect(asIs.requestMs).toBeLessThanOrEqual(SHORT.limitMs);
    expect(asIs.saveMs).toBeLessThanOrEqual(SHORT.limitMs);
    expect(asIs.saves).toBeGreaterThan(0);

    const bundle = await faulty('no-stop.mjs', NOT_STOPPED);
    const broken = await runOne(`${stopBase}_b`, { ...base, bundle }, run);
    for (const late of [broken.requestMs, broken.permitMs, broken.saveMs]) {
      expect(late).toBeGreaterThan(SHORT.limitMs);
    }
  }, 300_000);

  const at = 1_000_000;
  const tried = ['send', 'press'].flatMap((what) =>
    Array.from({ length: 5 }, () => ({ at: at + 31_000, what, got: 'x' })),
  );
  const one = (
    scope: string,
    way: string,
    { asked = [] as object[], saves = [at + 100], filledAt = at - 500, tries = tried } = {},
  ) => {
    const before = { at: at - 100, ms: 4000, permit: way === 'permit' };
    const children = [{ filledAt, asked: [before, ...asked], tried: tries }];
    return lateness({ scope, way, offAt: at, children, saves } as never);
  };
  const all = (over: object = {}) =>
    ['tenant', 'all'].flatMap((scope) =>
      ['plain', 'busy', 'permit'].map((way) =>
        scope === 'tenant' && way === 'permit' ? one(scope, way, over) : one(scope, way),
      ),
    );

  it('one late save, request or permit of one run is a miss', () => {
    expect(kas10(all())).toMatchObject({
      pass: true,
      value: { tenant: { requestS: 0, saveS: 0.1 } },
    });
    const late = [{ at: at + 30_001, ms: 1, permit: true }];
    expect(kas10(all({ asked: late }))).toMatchObject({
      pass: false,
      value: { tenant: { requestS: 30.01 } },
    });
    expect(kas10(all({ saves: [at + 30_001] })).pass).toBe(false);
  });

  it('a run that proves nothing is no reading', () => {
    expect(kas10(all().slice(1)).value).toBeNull();
    expect(kas10(all({ filledAt: at - 1001 })).value).toBeNull();
    expect(kas10(all({ filledAt: at + 1 })).value).toBeNull();
    expect(kas10(all({ tries: tried.slice(1) })).value).toBeNull();
  });
});
