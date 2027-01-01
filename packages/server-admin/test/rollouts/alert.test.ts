// T11ES02a (autobuild/steps/T11E-contract.md sections 4 and 9, design part 11 2.21 and 2.23): the
// alert `rollout_paused`. One set of this file's own template and one rollout, made once; its state
// and `pause_reason` are written directly for each case; every evaluation is restricted to this
// file's `rolloutIds` (or to ids of no rollout), so no other file's alert is reconciled. No email:
// `deps.env` has no `ALERT_EMAILS`. Everything written is deleted.
import type { DraftOp } from '@erp/config';
import type { SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createTemplate,
  publishTemplateVersion,
  saveTemplateDraft,
} from '../../src/config/template-store.ts';
import { evaluateRules, raiseAlert } from '../../src/fleet/alerts.ts';
import en from '../../src/fleet/locales/en.json' with { type: 'json' };
import { createRollout, ROLLOUT_PAUSED_RULE } from '../../src/fleet/rollouts/index.ts';
import { alertText } from '../../src/fleet/text.ts';
import { addRolloutStaff } from './staff.ts';

const SUFFIX = newId().replaceAll('-', '').slice(-10);
const staff = { userId: null, staffId: newId(), requestId: 't11e-alert-test' };
const NOW = new Date('2026-12-18T12:00:00.000Z');
const at = (seconds: number): Date => new Date(NOW.getTime() + seconds * 1000);
const deps = { env: {} };

const platform = <R extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

let templateId = '';
let rolloutId = '';
const key = (): string => `rollout_paused:${rolloutId}`;

beforeAll(async () => {
  await addRolloutStaff(staff.staffId);
  await withConn('admin', 'platform', async (conn: SqlRunner) => {
    const made = await createTemplate(conn, staff, { key: `t11e_alert_${SUFFIX}`, name: 'Alert' });
    templateId = made.id;
    await saveTemplateDraft(conn, staff, templateId, [
      {
        op: 'add',
        object: {
          id: newId(),
          kind: 'record_type',
          key: 'thing',
          body: { name: { en: 'Thing' }, pluralName: { en: 'Things' }, storage: 'json' },
        },
      } as DraftOp,
    ]);
    await publishTemplateVersion(conn, staff, templateId);
  });
  rolloutId = (
    await createRollout({ templateId, version: 1, selector: { tenantIds: [newId()] } }, staff)
  ).id;
}, 30_000);

afterAll(async () => {
  if (!rolloutId) return;
  await platform('delete from platform.alerts where key = $1', [key()]);
  await platform('delete from platform.rollout_targets where rollout_id = $1::uuid', [rolloutId]);
  await platform('delete from platform.rollouts where id = $1::uuid', [rolloutId]);
}, 30_000);

/** Sets the rollout's state, `pause_reason` and `current_wave`. */
const setState = (state: string, reason: string | null = null, wave: number | null = 2) =>
  platform(
    `update platform.rollouts set state = $2, pause_reason = $3, current_wave = $4
      where id = $1::uuid`,
    [rolloutId, state, reason, wave],
  );

/** The open alerts of this file's rollout. */
const openAlerts = () =>
  platform<{ id: string; params: Record<string, unknown> }>(
    'select id::text as id, params from platform.alerts where key = $1 and resolved_at is null',
    [key()],
  );

const evaluate = (now: Date, rolloutIds: readonly string[] = [rolloutId]) =>
  evaluateRules({ rules: [ROLLOUT_PAUSED_RULE], now, rolloutIds, deps });

describe('ROLLOUT_PAUSED_RULE', () => {
  it('is the warning rule of subject kind rollout the contract names', () => {
    expect(ROLLOUT_PAUSED_RULE).toMatchObject({
      code: 'rollout_paused',
      severity: 'warning',
      subjectKind: 'rollout',
      everySeconds: 60,
      params: {
        rolloutId: 'uuid',
        reason: ['wave_failures', 'job_failures', 'errors'],
        wave: 'count',
      },
    });
  });

  it('raiseAlert opens one alert with its params and the catalog text', async () => {
    await setState('paused', 'job_failures', 2);
    const params = { rolloutId, reason: 'job_failures', wave: 2 };
    const raised = await raiseAlert(
      ROLLOUT_PAUSED_RULE,
      { key: key(), subjectId: rolloutId, params },
      { now: NOW },
    );
    expect(raised.opened).toBe(true);
    expect(raised.alert).toMatchObject({
      key: key(),
      rule: 'rollout_paused',
      code: 'rollout_paused',
      severity: 'warning',
      subjectKind: 'rollout',
      subjectId: rolloutId,
      params,
      resolvedAt: null,
    });
    expect(raised.alert.title).toBe(en.alerts.rollout_paused.title.replaceAll('{{wave}}', '2'));
    expect(raised.alert).toMatchObject(alertText('rollout_paused', params));
    expect(raised.alert.body).toContain(rolloutId);
    expect(raised.alert.body).toContain('job_failures');
    expect(raised.alert.title).not.toBe(alertText('no_such_rule').title);
    // Raised again: the same open alert.
    const again = await raiseAlert(
      ROLLOUT_PAUSED_RULE,
      { key: key(), subjectId: rolloutId, params },
      { now: at(1) },
    );
    expect(again.opened).toBe(false);
    expect(again.alert.id).toBe(raised.alert.id);
    expect(await openAlerts()).toHaveLength(1);
  });

  it('stays open while paused by the gate and resolves once running or cancelled', async () => {
    await setState('paused', 'job_failures', 2);
    expect(await evaluate(at(60))).toMatchObject({ opened: 0, resolved: 0 });
    expect(await openAlerts()).toHaveLength(1);

    // Resumed: running, no reason.
    await setState('running', null, 2);
    expect(await evaluate(at(120))).toMatchObject({ opened: 0, resolved: 1 });
    expect(await openAlerts()).toHaveLength(0);

    // Paused by the gate again, on another wave: a new alert from the evaluation.
    await setState('paused', 'errors', 3);
    expect(await evaluate(at(180))).toMatchObject({ opened: 1, resolved: 0 });
    const [open] = await openAlerts();
    expect(open?.params).toEqual({ rolloutId, reason: 'errors', wave: 3 });

    // Cancelled.
    await setState('cancelled', 'errors', 3);
    expect(await evaluate(at(240))).toMatchObject({ opened: 0, resolved: 1 });
    expect(await openAlerts()).toHaveLength(0);
  });

  it('opens none for a staff pause', async () => {
    for (const reason of ['staff', 'Waiting for the release notes']) {
      await setState('paused', reason, 1);
      expect(await evaluate(at(300))).toMatchObject({ opened: 0 });
      expect(await openAlerts()).toHaveLength(0);
    }
  });

  it('an evaluation restricted to other rollouts touches none of these alerts', async () => {
    await setState('paused', 'wave_failures', 0);
    expect(await evaluate(at(360))).toMatchObject({ opened: 1 });
    const [before] = await openAlerts();
    // Other ids, an empty list, or a restriction without rollout ids: the rule reconciles nothing here.
    expect(await evaluate(at(420), [newId()])).toEqual({
      opened: 0,
      updated: 0,
      resolved: 0,
      emailed: 0,
    });
    expect(await evaluate(at(420), [])).toEqual({ opened: 0, updated: 0, resolved: 0, emailed: 0 });
    expect(
      await evaluateRules({
        rules: [ROLLOUT_PAUSED_RULE],
        now: at(420),
        tenantIds: [newId()],
        deps,
      }),
    ).toEqual({ opened: 0, updated: 0, resolved: 0, emailed: 0 });
    // Even with the rollout no longer paused, a restriction to other ids leaves its alert open.
    await setState('running', null, 0);
    await evaluate(at(480), [newId()]);
    const after = await openAlerts();
    expect(after.map((a) => a.id)).toEqual([before?.id]);
    // Its own evaluation resolves it.
    expect(await evaluate(at(540))).toMatchObject({ resolved: 1 });
    expect(await openAlerts()).toHaveLength(0);
  });
});
