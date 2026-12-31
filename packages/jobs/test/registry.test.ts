import type { OutboxDelivery } from '@erp/db';
import { WORK_QUEUES, type WorkQueueName } from '@erp/db/queue';
import { afterAll, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import {
  configureJobs,
  defineJob,
  defineSchedule,
  jobByName,
  jobEvent,
  onEvent,
  type QueueName,
  registeredJobs,
  registeredSchedules,
  registerOutboxHandlers,
  scrubMessage,
  subscribersOf,
} from '../src/index.ts';
import { JOB_QUEUES } from '../src/registry.ts';
import { resetJobs } from '../src/testing.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  resetJobs();
  configureJobs({});
});

const noop = async () => {};
const job = (name: string, queue: 'interactive' | 'staff' | 'bulk' = 'interactive') =>
  defineJob({ name, queue, feature: 'core', handler: noop });
const names = (topic: string) => subscribersOf(topic).map((j) => j.name);

beforeEach(() => {
  resetJobs();
  configureJobs({});
});

describe('defineJob', () => {
  it('registers a job and returns it', () => {
    const def = job('crm.sync');
    expect(def).toMatchObject({ name: 'crm.sync', queue: 'interactive', feature: 'core' });
    expect(jobByName('crm.sync')).toBe(def);
    expect(jobByName('nope')).toBeUndefined();
    expect(registeredJobs()).toEqual([def]);
  });

  it('refuses a name used twice', () => {
    job('x');
    expect(() => job('x')).toThrow(/job "x" is already defined/);
  });

  it('takes a name with capitals inside, as a work group is named, and an event for it', () => {
    expect(job('someMoves.watch').name).toBe('someMoves.watch');
    expect(jobEvent('someMoves.watch', {}).topic).toBe('job.someMoves.watch');
  });

  it('refuses a name that does not match the pattern', () => {
    expect(() => job('Upper')).toThrow(/job "Upper"/);
    expect(() => job('-a')).toThrow(/job "-a"/);
    expect(() => job('a b')).toThrow(/job "a b"/);
  });

  it('refuses a staff. name on another queue, and queue staff for another name', () => {
    expect(() => job('staff.x', 'bulk')).toThrow(/job "staff\.x".*queue "staff"/);
    expect(() => job('plain', 'staff')).toThrow(/job "plain".*staff\./);
    expect(job('staff.ok', 'staff').queue).toBe('staff');
  });

  it('refuses the reserved names on. and @', () => {
    expect(() => job('on.x')).toThrow(/job "on\.x".*reserved/);
    expect(() => job('@settle')).toThrow(/job "@settle".*reserved/);
  });
});

describe('onEvent', () => {
  it('refuses a staff job', () => {
    const staff = job('staff.x', 'staff');
    expect(() => onEvent('a.b', staff)).toThrow(/job "staff\.x".*staff job/);
  });

  it('refuses a topic that is neither exact nor <prefix>.*', () => {
    const j = job('a');
    expect(() => onEvent('a*', j)).toThrow(/job "a"/);
    expect(() => onEvent('*', j)).toThrow(/job "a"/);
    expect(() => onEvent('', j)).toThrow(/job "a"/);
  });

  it('refuses a job that is not registered', () => {
    const j = job('a');
    resetJobs();
    expect(() => onEvent('x.y', j)).toThrow(/job "a" is not defined/);
  });
});

describe('defineSchedule', () => {
  it('registers a schedule of 60 seconds or more', () => {
    const j = job('a');
    defineSchedule({ name: 'a.every', job: j, everySeconds: 60 });
    expect(registeredSchedules()).toEqual([{ name: 'a.every', job: j, everySeconds: 60 }]);
  });

  it('may-wait: kept when it is true, absent otherwise', () => {
    const j = job('a');
    defineSchedule({ name: 'a.waits', job: j, everySeconds: 60, mayWait: true });
    defineSchedule({ name: 'a.wakes', job: j, everySeconds: 60, mayWait: false });
    defineSchedule({ name: 'a.unsaid', job: j, everySeconds: 60 });
    expect(registeredSchedules()).toStrictEqual([
      { name: 'a.waits', job: j, everySeconds: 60, mayWait: true },
      { name: 'a.wakes', job: j, everySeconds: 60 },
      { name: 'a.unsaid', job: j, everySeconds: 60 },
    ]);
  });

  it('refuses under 60 seconds', () => {
    const j = job('a');
    expect(() => defineSchedule({ name: 'a.s', job: j, everySeconds: 59 })).toThrow(
      /schedule "a\.s".*60/,
    );
    expect(() => defineSchedule({ name: 'a.s', job: j, everySeconds: Number.NaN })).toThrow(
      /schedule "a\.s"/,
    );
  });

  it('refuses a name used twice', () => {
    const j = job('a');
    defineSchedule({ name: 'a.s', job: j, everySeconds: 60 });
    expect(() => defineSchedule({ name: 'a.s', job: j, everySeconds: 120 })).toThrow(
      /schedule "a\.s" is already defined/,
    );
  });

  it('refuses a staff job', () => {
    const staff = job('staff.x', 'staff');
    expect(() => defineSchedule({ name: 'x.s', job: staff, everySeconds: 60 })).toThrow(
      /schedule "x\.s".*staff job/,
    );
  });
});

describe('subscribersOf', () => {
  it('returns the jobs of an exact topic in registration order, each once', () => {
    const a = job('a');
    const b = job('b');
    onEvent('record.created', a);
    onEvent('record.created', b);
    onEvent('record.created', a);
    expect(names('record.created')).toEqual(['a', 'b']);
  });

  it('puts the longest prefix first, then the shorter ones, after the exact topic', () => {
    const exact = job('exact');
    const deep = job('deep');
    const shallow = job('shallow');
    onEvent('a.*', shallow);
    onEvent('a.b.*', deep);
    onEvent('a.b.c', exact);
    expect(names('a.b.c')).toEqual(['exact', 'deep', 'shallow']);
    expect(names('a.b.d')).toEqual(['deep', 'shallow']);
    expect(names('a.x')).toEqual(['shallow']);
  });

  it('does not let <prefix>.* take the prefix itself', () => {
    onEvent('a.*', job('p'));
    expect(names('a')).toEqual([]);
  });

  it('returns nothing for a topic nobody takes', () => {
    onEvent('a.*', job('p'));
    expect(subscribersOf('zzz.q')).toEqual([]);
  });

  it('returns the job x for job.x', () => {
    job('x');
    expect(names('job.x')).toEqual(['x']);
  });

  it('returns the handler job for job.x when only the handler key exists', () => {
    registerOutboxHandlers({ 'job.x': vi.fn(async () => {}) });
    expect(names('job.x')).toEqual(['on.job.x']);
  });

  it('returns job x first, then on.job.x, when both exist', () => {
    registerOutboxHandlers({ 'job.x': vi.fn(async () => {}) });
    job('x');
    expect(names('job.x')).toEqual(['x', 'on.job.x']);
  });
});

describe('registerOutboxHandlers', () => {
  const ctxFor = (topic: string, attempt: number) =>
    ({
      job: 'on',
      tenantId: 'tenant-1',
      attempt,
      event: { id: 'event-1', topic, payload: { n: 1 }, createdAt: new Date() },
    }) as never;

  it('makes a job on.<key> for a topic key, a prefix key and a job.<name> key', () => {
    const map = {
      'invitation.create': vi.fn(async () => {}),
      'billing.*': vi.fn(async () => {}),
      'job.send': vi.fn(async () => {}),
    };
    registerOutboxHandlers(map);
    expect(registeredJobs().map((j) => [j.name, j.queue, j.feature])).toEqual([
      ['on.invitation.create', 'interactive', 'core'],
      ['on.billing.*', 'interactive', 'core'],
      ['on.job.send', 'interactive', 'core'],
    ]);
    expect(names('invitation.create')).toEqual(['on.invitation.create']);
    expect(names('billing.invoice.paid')).toEqual(['on.billing.*']);
    expect(names('job.send')).toEqual(['on.job.send']);
  });

  it('calls the entry with { id, tenantId, topic, payload, attempts }', async () => {
    const seen: OutboxDelivery[] = [];
    registerOutboxHandlers({
      'billing.*': async (d) => {
        seen.push(d);
      },
    });
    await jobByName('on.billing.*')?.handler(ctxFor('billing.paid', 3));
    expect(seen).toEqual([
      {
        id: 'event-1',
        tenantId: 'tenant-1',
        topic: 'billing.paid',
        payload: { n: 1 },
        attempts: 2,
      },
    ]);
  });

  it('lets the error of the entry reach the runner', async () => {
    registerOutboxHandlers({
      'a.b': async () => {
        throw new Error('boom');
      },
    });
    await expect(jobByName('on.a.b')?.handler(ctxFor('a.b', 1))).rejects.toThrow('boom');
  });

  it('registers nothing twice for the same map', () => {
    const map = { 'a.b': vi.fn(async () => {}), 'c.*': vi.fn(async () => {}) };
    registerOutboxHandlers(map);
    registerOutboxHandlers(map);
    expect(registeredJobs()).toHaveLength(2);
    expect(names('a.b')).toEqual(['on.a.b']);
  });

  it('refuses a key held by another function, and a malformed key', () => {
    registerOutboxHandlers({ 'a.b': async () => {} });
    expect(() => registerOutboxHandlers({ 'a.b': async () => {} })).toThrow(/job "on\.a\.b"/);
    expect(() => registerOutboxHandlers({ 'a*': async () => {} })).toThrow(/job "on\.a\*"/);
  });
});

describe('scrubMessage', () => {
  it('returns a fixed text without a scrubber and uses the configured one', () => {
    expect(scrubMessage('secret')).toBe('error message withheld');
    configureJobs({ scrub: (t) => t.replace('secret', '***') });
    expect(scrubMessage('a secret')).toBe('a ***');
  });
});

describe('QueueName', () => {
  it('is the work queues of @erp/db/queue: the same names, and never dead', () => {
    expectTypeOf<QueueName>().toEqualTypeOf<WorkQueueName>();
    expect(JOB_QUEUES).toEqual(WORK_QUEUES);
    expect(() =>
      defineJob({ name: 'x.dead', queue: 'dead' as QueueName, feature: 'core', handler: noop }),
    ).toThrow('unknown queue "dead"');
  });
});
