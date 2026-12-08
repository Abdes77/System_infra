// T02AS10: the contract comment at the top of `packages/db/src/queue.ts` is what later steps read
// instead of the code, so it must name what the file exports and every method of `Queue`; and
// the one job-name check the queue client and the dead consumer share agrees with the data check.
import { readFileSync } from 'node:fs';
import { describe, expect, expectTypeOf, it } from 'vitest';
import * as queueModule from '../src/queue.ts';
import {
  isQueueJobName,
  parseQueueData,
  type Queue,
  type QueueSchedule,
  SETTLE_JOB,
} from '../src/queue.ts';

const source = readFileSync(new URL('../src/queue.ts', import.meta.url), 'utf8');
const RULE =
  '// ---------------------------------------------------------------------------------------------';
// The comment: the file's header and the contract between the two rules.
const contract = source.split(RULE).slice(0, 2).join('\n');

describe('the contract comment of queue.ts', () => {
  it('names every exported value of the file', () => {
    expect(contract).toContain('The contract.');
    const missing = Object.keys(queueModule).filter((name) => !contract.includes(name));
    expect(missing).toEqual([]);
  });

  it('names every method of the interface Queue', () => {
    const body = /export interface Queue \{([\s\S]*?)\n\}/.exec(source)?.[1] ?? '';
    const methods = [...body.matchAll(/^ {2}(?:readonly )?([a-zA-Z]+)[(:?]/gm)].map((m) => m[1]);
    const failures = /export interface QueueFailures \{([\s\S]*?)\n\}/.exec(source)?.[1] ?? '';
    const failureMethods = [...failures.matchAll(/^ {2}([a-zA-Z]+)\(/gm)].map(
      (m) => `failures.${m[1]}`,
    );
    expect(methods).toContain('claimDue');
    expect(failureMethods).toContain('failures.list');
    const named = (m: string) => new RegExp(`//\\s+${m.replace('.', '\\.')}\\(`).test(contract);
    const missing = [...methods, ...failureMethods].filter(
      (m) => !['databaseId', 'schema', 'failures'].includes(m as string) && !named(m as string),
    );
    expect(missing).toEqual([]);
  });

  it('names its schedule type apart from ScheduleDef of @erp/jobs (job by name, not by definition)', () => {
    expectTypeOf<Parameters<Queue['syncSchedules']>[0][number]>().toEqualTypeOf<QueueSchedule>();
    expectTypeOf<QueueSchedule['job']>().toEqualTypeOf<string>();
    expect(source).not.toMatch(/export (interface|type) ScheduleDef\b/);
  });

  it('says what loads pg-boss as it is: @erp/db alone does not, @erp/jobs does', () => {
    expect(contract).not.toContain('a process that never opens a queue never');
    expect(contract).toContain('`@erp/db` alone never loads pg-boss');
  });
});

describe('isQueueJobName', () => {
  const data = (job: unknown) => ({
    v: 1,
    job,
    tenantId: '00000000-0000-4000-8000-000000000001',
    ref: null,
    n: 0,
    ...(job === SETTLE_JOB ? { refs: ['00000000-0000-4000-8000-000000000002'] } : {}),
  });
  const takes = (job: unknown) => {
    try {
      parseQueueData(data(job));
      return true;
    } catch {
      return false;
    }
  };

  it('takes exactly the names parseQueueData takes', () => {
    const names: unknown[] = [
      'crm.sync',
      'on.record.*',
      'staff.tenant.export',
      SETTLE_JOB,
      '@unknown',
      'Upper_case-1',
      'a'.repeat(200),
      'a'.repeat(201),
      '',
      'a:b',
      'a#b',
      '.dot',
      '@@x',
      'with space',
      7,
      null,
    ];
    for (const name of names) expect([name, isQueueJobName(name)]).toEqual([name, takes(name)]);
    expect(names.filter(isQueueJobName)).toHaveLength(7);
  });
});
