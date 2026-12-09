// The online-step stage of `pnpm rehearse:upgrade` (tools/rehearse/online.mjs): the rows of
// `meta.online_steps` as psql prints them, and the problems that stop the rehearsal without a
// K4 result: a step that did not run or did not finish (0400, 0401 and 1415), a tenant failed or
// skipped.
import { describe, expect, it } from 'vitest';
import { earlierSteps, onlineProblems, parseOnlineSteps, REQUIRED_STEPS } from '../online.mjs';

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

  it('requires the steps of this release, done, with no tenant failed or skipped', () => {
    expect(REQUIRED_STEPS).toEqual([
      '0400_config_object_rows',
      '0401_config_overrides',
      '1415_money_default_entity',
    ]);
    expect(onlineProblems(REQUIRED_STEPS.map((id) => done(id)))).toEqual([]);
    expect(
      onlineProblems([
        done('0400_config_object_rows', { failed: [] }),
        done('0401_config_overrides', { failed: [], skipped: [] }),
        done('1415_money_default_entity', { failed: [] }),
      ]),
    ).toEqual([]);
    expect(onlineProblems([done('0400_config_object_rows')])).toEqual([
      '0401_config_overrides did not run',
      '1415_money_default_entity did not run',
    ]);
    expect(
      onlineProblems([
        { id: '0400_config_object_rows', status: 'running', state: null },
        done('0401_config_overrides', {
          failed: [{ tenantId: 't1', reason: 'proof failed' }],
          skipped: [{ tenantId: 't2', reason: 'in storage 1' }],
        }),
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
      '1415_money_default_entity is running, not done',
      '1415_money_default_entity: tenant t3 failed: deadlock detected',
    ]);
  });

  it('runs the steps of earlier releases before the load: every step before the first required one', () => {
    const files = [
      '0401_config_overrides',
      '0002_search_index',
      '0400_config_object_rows',
      '0101_launch_record_index_fill',
      '0500_later',
      '1415_money_default_entity',
    ];
    expect(earlierSteps(files)).toEqual(['0002_search_index', '0101_launch_record_index_fill']);
    expect(earlierSteps(REQUIRED_STEPS)).toEqual([]);
    expect(earlierSteps(['0002_a', '0003_b'], ['0003_b'])).toEqual(['0002_a']);
    expect(earlierSteps(['0002_a'], [])).toEqual(['0002_a']);
  });
});
