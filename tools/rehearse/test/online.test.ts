// The online-step stage of `pnpm rehearse:upgrade` (tools/rehearse/online.mjs): the rows of
// `meta.online_steps` as psql prints them, and the problems that stop the rehearsal without a
// K4 result: a step that did not run or did not finish (0400, 0401 and 1415), a tenant failed or
// skipped; and the default entities around step 1415 (none before it, one per active tenant after).
import { describe, expect, it } from 'vitest';
import {
  defaultEntityProblems,
  earlierSteps,
  onlineProblems,
  parseOnlineSteps,
  REQUIRED_STEPS,
} from '../online.mjs';

const done = (id: string, state: unknown = null) => ({ id, status: 'done', state });

describe('the online steps of the rehearsal', () => {
  it('reads the lines psql prints', () => {
    const text = [
      '0001_example|done|null',
      '0400_config_object_rows|done|{"failed": []}',
      '0401_config_overrides|running|{"failed": [{"tenantId": "t1", "reason": "a|b"}], "skipped": []}',
      '',
    ].join('\n');
    expect(parseOnlineSteps(text)).toEqual([
      done('0001_example'),
      done('0400_config_object_rows', { failed: [] }),
      {
        id: '0401_config_overrides',
        status: 'running',
        state: { failed: [{ tenantId: 't1', reason: 'a|b' }], skipped: [] },
      },
    ]);
  });

  it('requires the steps of this release (tracks T02B, T03, T11A and T14E and the configuration storage), done, with no tenant failed or skipped', () => {
    expect(REQUIRED_STEPS).toEqual([
      '0250_records_split',
      '0300_record_versions',
      '0301_record_links',
      '0400_config_object_rows',
      '0401_config_overrides',
      '1150_logs_switch',
      '1415_money_default_entity',
    ]);
    expect(onlineProblems(REQUIRED_STEPS.map((id) => done(id)))).toEqual([]);
    const t03 = [
      done('0250_records_split'),
      done('0300_record_versions'),
      done('0301_record_links'),
    ];
    expect(
      onlineProblems([
        ...t03,
        done('0400_config_object_rows', { failed: [] }),
        done('0401_config_overrides', { failed: [], skipped: [] }),
        done('1150_logs_switch', { v: 1, flippedAt: { main: null }, mismatched: 0 }),
        done('1415_money_default_entity', { failed: [] }),
      ]),
    ).toEqual([]);
    expect(onlineProblems([...t03, done('0400_config_object_rows')])).toEqual([
      '0401_config_overrides did not run',
      '1150_logs_switch did not run',
      '1415_money_default_entity did not run',
    ]);
    expect(
      onlineProblems([
        done('0400_config_object_rows'),
        done('0401_config_overrides'),
        done('1150_logs_switch'),
        done('1415_money_default_entity'),
      ]),
    ).toEqual([
      '0250_records_split did not run',
      '0300_record_versions did not run',
      '0301_record_links did not run',
    ]);
    expect(
      onlineProblems([
        ...t03,
        { id: '0400_config_object_rows', status: 'running', state: null },
        done('0401_config_overrides', {
          failed: [{ tenantId: 't1', reason: 'proof failed' }],
          skipped: [{ tenantId: 't2', reason: 'in storage 1' }],
        }),
        { id: '1150_logs_switch', status: 'running', state: null },
        {
          id: '1415_money_default_entity',
          status: 'running',
          state: { failed: [{ tenantId: 't3', reason: 'deadlock detected' }] },
        },
      ]),
    ).toEqual([
      '0400_config_object_rows is running, not done',
      '0401_config_overrides: tenant t1 failed: proof failed',
      '0401_config_overrides: tenant t2 skipped: in storage 1',
      '1150_logs_switch is running, not done',
      '1415_money_default_entity is running, not done',
      '1415_money_default_entity: tenant t3 failed: deadlock detected',
    ]);
  });

  it('runs the steps of earlier releases before the load: every step before the first required one', () => {
    const files = [
      '0401_config_overrides',
      '0301_record_links',
      '0002_search_index',
      '0300_record_versions',
      '0400_config_object_rows',
      '0101_launch_record_index_fill',
      '0250_records_split',
      '0500_later',
      '1150_logs_switch',
      '1415_money_default_entity',
    ];
    expect(earlierSteps(files)).toEqual(['0002_search_index', '0101_launch_record_index_fill']);
    expect(earlierSteps(REQUIRED_STEPS)).toEqual([]);
    expect(earlierSteps(['0002_a', '0003_b'], ['0003_b'])).toEqual(['0002_a']);
    expect(earlierSteps(['0002_a'], [])).toEqual(['0002_a']);
  });

  it('requires every active tenant to lack its default entity before step 1415 and to have one after it', () => {
    const active = ['t1', 't2'];
    // Before: none has one (the release before had no tenant.legal_entities, or its rows were deleted).
    expect(defaultEntityProblems('before', active, [])).toEqual([]);
    // A closed tenant's row does not count against the active ones.
    expect(defaultEntityProblems('before', active, ['t9'])).toEqual([]);
    expect(defaultEntityProblems('before', active, ['t2'])).toEqual([
      'active tenants with a default entity before step 1415: t2',
    ]);
    // After: every active tenant has one; a closed tenant may have none.
    expect(defaultEntityProblems('after', active, ['t2', 't1'])).toEqual([]);
    expect(defaultEntityProblems('after', active, ['t1', 't9'])).toEqual([
      'active tenants without a default entity: t2',
    ]);
    expect(defaultEntityProblems('after', active, [])).toEqual([
      'active tenants without a default entity: t1, t2',
    ]);
    // No active tenant: step 1415 would prove nothing.
    expect(defaultEntityProblems('before', [], [])).toEqual(['there is no active tenant']);
    expect(defaultEntityProblems('after', [], ['t1'])).toEqual(['there is no active tenant']);
    expect(() => defaultEntityProblems('during', active, [])).toThrow('unknown stage "during"');
  });
});
