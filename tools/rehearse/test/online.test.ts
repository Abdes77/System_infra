// The online-step stage of `pnpm rehearse:upgrade` (tools/rehearse/online.mjs): the rows of
// `meta.online_steps` as psql prints them, and the problems that stop the rehearsal without a
// K4 result: a step that did not run or did not finish, a tenant failed or skipped.
import { describe, expect, it } from 'vitest';
import { onlineProblems, parseOnlineSteps, REQUIRED_STEPS } from '../online.mjs';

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

  it('requires both steps of the configuration storage, done, with no tenant failed or skipped', () => {
    expect(REQUIRED_STEPS).toEqual(['0400_config_object_rows', '0401_config_overrides']);
    expect(
      onlineProblems([done(REQUIRED_STEPS[0] as string), done(REQUIRED_STEPS[1] as string)]),
    ).toEqual([]);
    expect(
      onlineProblems([
        done('0400_config_object_rows', { failed: [] }),
        done('0401_config_overrides', { failed: [], skipped: [] }),
      ]),
    ).toEqual([]);
    expect(onlineProblems([done('0400_config_object_rows')])).toEqual([
      '0401_config_overrides did not run',
    ]);
    expect(
      onlineProblems([
        { id: '0400_config_object_rows', status: 'running', state: null },
        done('0401_config_overrides', {
          failed: [{ tenantId: 't1', reason: 'proof failed' }],
          skipped: [{ tenantId: 't2', reason: 'in storage 1' }],
        }),
      ]),
    ).toEqual([
      '0400_config_object_rows is running, not done',
      '0401_config_overrides: tenant t1 failed: proof failed',
      '0401_config_overrides: tenant t2 skipped: in storage 1',
    ]);
  });
});
