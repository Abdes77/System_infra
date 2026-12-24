// The setting `voice.keep_recordings` of module `assistant` (track TAS3, autobuild/SPEC.md
// Q46.77): off until the workspace itself switches it on. Through the API and the request reader
// `moduleSettingsFor`: the administrator's value read back, a value that is no boolean refused, a
// member without `customize` refused, a staff preset refused (and one written behind the back of
// the staff API ignored), and another workspace's value never read.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type StaffTestSession, signInStaff, staffApp } from '../../../server-admin/src/testing.ts';
import * as server from '../../src/index.ts';
import { moduleSettingsFor, moduleSettingsRegistry } from '../../src/settings-module/index.ts';
import { type TestSession, testApp } from '../../src/testing.ts';
import { ASSISTANT_MODULE, VOICE_KEEP_RECORDINGS } from '../../src/voice/settings.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { answer, crmWorkspace, type Workspace } from '../procedures/support.ts';
import { assignPreset, dropPresets, putPreset, RUN, storedRow } from '../settings-module/rows.ts';

const PLAN = 'standard';
/** A named preset of this run only. */
const NAMED = `tas3-${RUN}`;

const app = testApp();
let a: Workspace;
let b: Workspace;
let staff: StaffTestSession;

interface Written {
  version: number;
  changed: boolean;
  code?: string;
  data?: { issues?: { path: string; code: string }[] };
}

const set = (w: Workspace, value: unknown, expectedVersion: number | null, as?: TestSession) =>
  answer<Written>(
    app.as(as ?? w.members.admin.session, w.host).call('settings.module.set', {
      module: ASSISTANT_MODULE,
      key: VOICE_KEEP_RECORDINGS,
      value,
      expectedVersion,
    }),
  );
/** The setting as a new request of the workspace reads it. */
const keeps = (w: Workspace) =>
  moduleSettingsFor({ db: w.db, runtime: { planKey: PLAN } }).value(
    ASSISTANT_MODULE,
    VOICE_KEEP_RECORDINGS,
  );
const stored = (w: Workspace) => storedRow(w.tenantId, ASSISTANT_MODULE, VOICE_KEEP_RECORDINGS);

beforeAll(async () => {
  [a, b] = await Promise.all([crmWorkspace(PLAN), crmWorkspace(PLAN)]);
  await Promise.all([a, b].map((w) => overrideFeatures(w.tenantId, { 'settings.module': true })));
  staff = await signInStaff('owner');
}, 180_000);

afterAll(async () => {
  vi.restoreAllMocks();
  await dropPresets([ASSISTANT_MODULE]);
});

describe('voice.keep_recordings', () => {
  it('is declared for the workspace alone, off by default, its names exported', () => {
    expect(moduleSettingsRegistry().find('assistant', 'voice.keep_recordings')).toMatchObject({
      default: false,
      scopes: ['tenant'],
      tenantEditable: true,
      labelKey: 'assistant:voice.keepRecordings',
      helpKey: 'assistant:voice.keepRecordingsHelp',
    });
    expect([server.ASSISTANT_MODULE, server.VOICE_KEEP_RECORDINGS]).toEqual([
      'assistant',
      'voice.keep_recordings',
    ]);
  });

  it('is off for a workspace that chose nothing', async () => {
    expect(await stored(a)).toBeUndefined();
    expect(await keeps(a)).toBe(false);
  });

  it('refuses a value that is no boolean, and a member who may not change settings', async () => {
    for (const value of ['true', 1, null, {}, [true]]) {
      const res = await set(a, value, null);
      expect(res.status, JSON.stringify(value)).toBe(422);
      expect(res.data.code).toBe('VALIDATION');
      expect(res.data.data?.issues?.[0]?.path).toBe('value');
    }
    expect((await set(a, true, null, a.members.sales.session)).status).toBe(403);
    expect(await stored(a)).toBeUndefined();
    expect(await keeps(a)).toBe(false);
  });

  it("answers the administrator's choice, on and off again, and never another workspace's", async () => {
    const on = await set(a, true, null);
    expect([on.status, on.data]).toEqual([200, { version: 1, changed: true }]);
    expect(await keeps(a)).toBe(true);
    expect(await keeps(b)).toBe(false);
    expect(await stored(b)).toBeUndefined();
    const off = await set(a, false, 1);
    expect([off.status, off.data]).toEqual([200, { version: 2, changed: true }]);
    expect(await keeps(a)).toBe(false);
  });

  it('is refused in a staff preset, a named one and a plan’s', async () => {
    for (const preset of [NAMED, `plan:${PLAN}`]) {
      const res = await staffApp().call(
        'staff.settingPresets.set',
        { preset, module: ASSISTANT_MODULE, key: VOICE_KEEP_RECORDINGS, value: true },
        staff.cookie,
      );
      expect(res.status, preset).toBe(422);
      expect(JSON.stringify(res.data)).toContain('scope_not_allowed');
    }
  });

  it('stays off when a preset row was written behind the staff API', async () => {
    await putPreset(NAMED, ASSISTANT_MODULE, { [VOICE_KEEP_RECORDINGS]: true });
    await assignPreset(b.tenantId, NAMED);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect(await keeps(b)).toBe(false);
      expect(warn).toHaveBeenCalledWith(
        'settings.module.invalid_value',
        expect.objectContaining({ layer: 'preset', reason: 'scope_not_allowed' }),
      );
    } finally {
      warn.mockRestore();
      await assignPreset(b.tenantId, null);
    }
  });
});
