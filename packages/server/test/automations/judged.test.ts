// A content is judged once in a process: when it arrives, and never again while it is the same row
// (TSI1S12a, docs/design/part-44.md section 5.6). The versions are rows of the platform; the judging
// is counted by the texts the kernel looks at, one for each judging of a content of `automation`.
import type { AutomationDef, Content } from '@erp/automations';
import { newTenantId, withConn } from '@erp/db/testing';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  automationHooks,
  contentSha256,
  resetAutomationMemoryForTests,
  resetAutomationsForTests,
} from '../../src/automations/index.ts';
import { addVersion, automation, pointTo, runUnit, secretError } from './support.ts';

const looked = vi.hoisted(() => ({ texts: [] as string[] }));
vi.mock('../../../automations/src/text.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../automations/src/text.ts')>();
  return {
    ...real,
    textProblems: (...args: Parameters<typeof real.textProblems>) => {
      looked.texts.push(args[0]);
      return real.textProblems(...args);
    },
  };
});

const REFUSED = 'see www.firma';
let logged: string[] = [];
let def: AutomationDef;
let tenantId: string;

beforeEach(() => {
  logged = [];
  vi.spyOn(console, 'warn').mockImplementation((...args) => {
    logged.push(args.join(' '));
  });
  def = automation('own');
  tenantId = newTenantId();
  looked.texts = [];
});
afterEach(() => {
  vi.restoreAllMocks();
  automationHooks.platform = null;
  resetAutomationMemoryForTests();
  resetAutomationsForTests();
});

const OWN = { number: 0, content: { prompt: 'own' } };
/** What a run is given; it notes nothing, so nothing is written for this tenant. */
const pick = (tenant = tenantId) =>
  runUnit(def.key, tenant, async ({ number, content }) => ({ number, content }));

/** Writes the row of a version anew, as a platform restored from a copy may hold it. */
const rewrite = (number: number, content: Content, sha256 = contentSha256(content)) =>
  withConn('migrator', 'platform', (c) =>
    c.query(
      `update platform.automation_versions set content = $3::text::jsonb, sha256 = $4
        where key = $1 and number = $2::int`,
      [def.key, number, JSON.stringify(content), sha256],
    ),
  );

it('a content is judged when it arrives, and in no run after it, of any tenant', async () => {
  await pointTo(def.key, 2, 1);
  await addVersion(def.key, 1, { prompt: 'one' });
  await addVersion(def.key, 2, { prompt: 'two' }, { state: 'in_use' });
  for (let i = 0; i < 20; i++) {
    expect(await pick()).toEqual({ number: 2, content: { prompt: 'two' } });
    expect(await pick(newTenantId())).toEqual({ number: 2, content: { prompt: 'two' } });
  }
  expect([...looked.texts].sort()).toEqual(['one', 'two']);
  // The remembered state holds the judged one too.
  const away = () => Promise.reject(secretError());
  automationHooks.platform = {
    automation_state: away,
    automation_content: away,
    automation_totals_put: away,
  };
  expect(await pick()).toEqual({ number: 2, content: { prompt: 'two' } });
  expect(looked.texts).toHaveLength(2);
});

it('a run cannot change what the next one gets', async () => {
  await pointTo(def.key, 2);
  await addVersion(def.key, 2, { prompt: 'two' }, { state: 'in_use' });
  await runUnit(def.key, tenantId, async (v) => {
    expect(() => {
      (v.content as Record<string, unknown>).prompt = REFUSED;
    }).toThrow(TypeError);
  });
  expect(await pick()).toEqual({ number: 2, content: { prompt: 'two' } });
});

it('a content that is refused is refused in every run, the hundredth as the first', async () => {
  await pointTo(def.key, 2);
  await addVersion(def.key, 2, { prompt: REFUSED }, { state: 'in_use' });
  for (let i = 1; i <= 100; i++) {
    expect(await pick()).toEqual(OWN);
    // Once when it arrived, then by the kernel in every run.
    expect(looked.texts).toEqual(Array(1 + i).fill(REFUSED));
  }
  // The version before it runs in its place, judged once.
  await addVersion(def.key, 1, { prompt: 'one' });
  await pointTo(def.key, 2, 1);
  for (let i = 0; i < 3; i++) {
    expect(await pick()).toEqual({ number: 1, content: { prompt: 'one' } });
  }
  expect(looked.texts.filter((text) => text === 'one')).toHaveLength(1);
  expect(logged).toEqual([]);
});

it('a content written anew under the same number with another hash is judged anew', async () => {
  await pointTo(def.key, 2);
  await addVersion(def.key, 2, { prompt: 'two' }, { state: 'in_use' });
  expect(await pick()).toEqual({ number: 2, content: { prompt: 'two' } });
  await rewrite(2, { prompt: REFUSED });
  for (let i = 0; i < 3; i++) expect(await pick()).toEqual(OWN);
  await rewrite(2, { prompt: 'two again' });
  for (let i = 0; i < 3; i++) {
    expect(await pick()).toEqual({ number: 2, content: { prompt: 'two again' } });
  }
  expect(looked.texts).toEqual(['two', ...Array(4).fill(REFUSED), 'two again']);
  expect(logged).toEqual([]);
});

it('another definition with the same key judges what this process has', async () => {
  const { key } = def;
  await pointTo(key, 2);
  await addVersion(key, 2, { prompt: 'two' }, { state: 'in_use' });
  await pick();
  await pick();
  resetAutomationsForTests();
  automation('own', key);
  looked.texts = [];
  expect(await pick()).toEqual({ number: 2, content: { prompt: 'two' } });
  expect(looked.texts).toEqual(['two']);
});
