// The permission matrix of checklists (track TPREP1, step TPREP1S03; KPI K2): the six procedures
// `checklists.templates.*` as each of three roles, in a member's and in a support session, with the
// feature on and off, in each stage of a workspace that does not pay the platform. What each must
// answer is ./part-50-oracle.ts. The calls go through the whole client app with real sessions.
//
// One workspace: everybody signs in once. For each setting (stage, feature) its 36 calls are made
// and every case judges the answer to its own. Each change has a template to itself, written before
// by the store, so afterwards the tables show for each case whether it changed anything: exactly the
// allowed ones did. `takeOrigin` has one template for all, its version read before each call.
import { newId } from '@erp/db/id';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  publishTemplate,
  readTemplate,
  saveTemplate,
} from '../../../server/src/checklists/index.ts';
import { testApp } from '../../../server/src/testing.ts';
import {
  type ChecklistOffice,
  checklistOffice,
  docOf,
  newTemplate,
  point,
  setChecklists,
} from '../../../server/test/checklists/support.ts';
import { supportSession } from '../../../server/test/device/support.ts';
import type { Workspace } from '../../../server/test/procedures/support.ts';
import { removeSupportStaff } from '../../../server/test/support/staff-member.ts';
import { setStage } from '../../../server/test/tenant-payments/support.ts';
import { GRANT_KEYS } from '../../src/index.ts';
import {
  casesOf,
  expectedAnswer,
  GRANTS,
  type GrantOf,
  isChange,
  SETTINGS,
  type TemplateCase,
} from './part-50-oracle.ts';

const ORIGIN = 'neutral.arrival';

let office: ChecklistOffice<GrantOf>;
const support = {} as Record<GrantOf, { cookie: string }>;

const keyOf = (c: TemplateCase) => `${c.procedure} ${c.grant} ${c.session}`;
const admin = () => ({
  ...{ db: office.db, schema: { types: [] }, limits: { 'checklists.templates': 10_000 } },
  actor: { userId: null, staffId: null, requestId: 'k2-checklists' },
});

/** A template with a published version 1 and a draft; its version is 3. */
async function ownTemplate(): Promise<string> {
  const input = newTemplate();
  await saveTemplate(admin(), input);
  await publishTemplate(admin(), { commandId: newId(), id: input.id, expectedVersion: 1 });
  const doc = docOf(point('damage'), point('keys'));
  await saveTemplate(admin(), { ...input, commandId: newId(), expectedVersion: 2, doc });
  return input.id;
}
const originNow = async () => (await readTemplate(office.db, { originKey: ORIGIN })).template;

beforeAll(async () => {
  const others = GRANT_KEYS.filter((key) => key !== 'customize');
  office = await checklistOffice({
    customize: { customize: true },
    builder: Object.fromEntries(others.map((key) => [key, true])),
    none: {},
  });
  const app = testApp();
  for (const grant of GRANTS) {
    support[grant] = await supportSession(app, office.users[grant], office as unknown as Workspace);
  }
}, 30_000);
// One place removes the staff members `supportSession` made for this file.
afterAll(removeSupportStaff);

it('has at least 216 cases', () => {
  const cases = SETTINGS.flatMap(casesOf);
  expect(cases.length).toBeGreaterThanOrEqual(216);
  // The model says yes and each kind of no.
  expect(new Set(cases.map(expectedAnswer)).size).toBe(5);
});

describe.each(SETTINGS)('stage $stage, feature $feature', (setting) => {
  const cases = casesOf(setting);
  const answers = new Map<string, string>();
  /** By case: whether the template it was about is another one than before. */
  const changed = new Map<string, boolean>();

  beforeAll(async () => {
    await setChecklists(office.tenantId, setting.feature === 'on');
    const templates = new Map<string, string>();
    for (const c of cases) templates.set(keyOf(c), await ownTemplate());
    await setStage(office.tenantId, setting.stage === 'open' ? 'ok' : setting.stage);
    // A new app: one keeps the state of a tenant for half a minute.
    const app = testApp();
    for (const c of cases) {
      const id = templates.get(keyOf(c)) as string;
      const stateOf = async () =>
        c.procedure === 'takeOrigin'
          ? originNow()
          : (await readTemplate(office.db, { id })).template;
      const before = await stateOf();
      const change = { commandId: newId(), id, expectedVersion: 3 };
      const input = {
        list: undefined,
        get: { id },
        save: { ...newTemplate({ name: { en: 'Renamed' } }), ...change },
        publish: change,
        archive: { ...change, archived: true },
        takeOrigin: {
          ...{ commandId: newId(), originKey: ORIGIN, expectedVersion: before.version },
        },
      }[c.procedure];
      const session = c.session === 'member' ? office.sessions[c.grant] : support[c.grant];
      const res = await app
        .as(session, office.host)
        .call(`checklists.templates.${c.procedure}`, input);
      const { code } = (res.data ?? {}) as { code?: string };
      answers.set(keyOf(c), res.status === 200 ? 'ok' : (code ?? String(res.status)));
      changed.set(keyOf(c), (await stateOf()).version !== before.version);
    }
  }, 60_000);

  it.each(cases)('$procedure as $grant in a $session session', (c) => {
    expect(answers.get(keyOf(c))).toBe(expectedAnswer(c));
    expect(changed.get(keyOf(c))).toBe(isChange(c.procedure) && expectedAnswer(c) === 'ok');
  });
});
