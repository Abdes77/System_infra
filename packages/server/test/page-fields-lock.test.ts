// The lock per Facebook Page. The Page is a stand-in in this process (one list of fields, a write
// replaces it); its writers are two processes of their own (`page-fields-lock.child.ts`), one as
// each role, that reach it through messages. The rules of the lock itself (places, connection,
// roles) are in packages/db/test/platform-lock.test.ts.
import { type ChildProcess, fork } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { join } from 'node:path';
import { platformApi } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  type HeldPage,
  PAGE_FIELDS_LOCK_PREFIX,
  PAGE_WRITE_LEFT_MS,
  PageLockLostError,
  pageFieldsLockTimed,
  withPageFieldsLock,
} from '../src/page-fields-lock.ts';
import type { FromChild, ToChild } from './page-fields-lock.child.ts';

const ROUNDS = 10;
/**
 * How long the Page keeps a read back to see whether a second reader comes before it answers. With
 * the lock none comes, so each read takes this long; without it the Page waits until one is there,
 * however busy the machine.
 */
const SECOND_READER_MS = { locked: 100, unlocked: 30_000 };
const WRITE_MS = 10;
/** A cold `tsx` start on a busy machine takes seconds. */
const SPAWN_TIMEOUT = 60_000;
const BUSY = { got: false, why: 'busy' };

const newPage = (): string =>
  `9${Array.from({ length: 3 }, () => String(randomInt(1e9)).padStart(9, '0')).join('')}`;

class Child {
  readonly process: ChildProcess;
  private readonly seen: FromChild[] = [];
  private wake: () => void = () => {};
  /** Answers a request to the Page; set while a round runs. */
  page: ((message: FromChild) => Promise<string[]>) | null = null;

  constructor(role: 'client' | 'admin') {
    this.process = fork(join(import.meta.dirname, 'page-fields-lock.child.ts'), [role], {
      execArgv: ['--import', 'tsx'],
      stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    });
    this.process.on('message', (message: FromChild) => {
      if (message.say === 'read' || message.say === 'write') {
        void this.page?.(message).then((fields) => this.tell({ do: 'answer', fields }));
        return;
      }
      this.seen.push(message);
      this.wake();
    });
    this.process.on('exit', (code) => {
      this.seen.push({ say: 'failed', why: `exited (${code})` });
      this.wake();
    });
  }

  tell(message: ToChild): void {
    this.process.send(message);
  }

  /** Waits for the next message that is no request to the Page. */
  async next(): Promise<FromChild> {
    while (this.seen.length === 0) {
      await new Promise<void>((resolve) => {
        this.wake = resolve;
      });
    }
    return this.seen.shift() as FromChild;
  }

  kill(): void {
    this.process.kill('SIGKILL');
  }
}

/**
 * The Page: one list, a write replaces it. A read is answered as soon as a second reader has come
 * too, else after `secondReaderMs`. So two writers that nothing keeps apart always both read
 * before either writes: the barrier forces the lost field, it is not left to luck.
 */
class Page {
  fields = ['messages'];
  /** The most writers that stood between their read and the end of their write at once. */
  together = 0;
  private inside = 0;
  private second: (() => void) | null = null;
  private readonly secondReaderMs: number;

  constructor(secondReaderMs: number) {
    this.secondReaderMs = secondReaderMs;
  }

  readonly answer = async (message: FromChild): Promise<string[]> => {
    if (message.say === 'write') {
      await new Promise((done) => setTimeout(done, WRITE_MS));
      this.fields = message.fields;
      this.inside -= 1;
      return this.fields;
    }
    this.inside += 1;
    this.together = Math.max(this.together, this.inside);
    if (this.second) {
      this.second();
    } else {
      await new Promise<void>((done) => {
        const timer = setTimeout(done, this.secondReaderMs);
        this.second = () => {
          clearTimeout(timer);
          done();
        };
      });
      this.second = null;
    }
    return this.fields;
  };
}

let leads: Child;
let comments: Child;
const children: Child[] = [];
async function started(role: 'client' | 'admin'): Promise<Child> {
  const child = new Child(role);
  children.push(child);
  expect(await child.next()).toEqual({ say: 'ready' });
  return child;
}

beforeAll(async () => {
  [leads, comments] = await Promise.all([started('client'), started('admin')]);
}, SPAWN_TIMEOUT);
afterAll(() => {
  for (const child of children) child.kill();
});

/** Both processes add their field to a fresh Page at once; the Page afterwards. */
async function round(pageId: string, locked: boolean): Promise<Page> {
  const page = new Page(SECOND_READER_MS[locked ? 'locked' : 'unlocked']);
  leads.page = page.answer;
  comments.page = page.answer;
  leads.tell({ do: 'add', pageId, field: 'leadgen', locked });
  comments.tell({ do: 'add', pageId, field: 'feed', locked });
  expect(await Promise.all([leads.next(), comments.next()])).toEqual([
    { say: 'added' },
    { say: 'added' },
  ]);
  return page;
}

describe('two writers of one Page in two processes', () => {
  it(
    `with the lock no field is lost, in ${ROUNDS} rounds`,
    async () => {
      const pageId = newPage();
      for (let i = 0; i < ROUNDS; i += 1) {
        const page = await round(pageId, true);
        expect([...page.fields].sort()).toEqual(['feed', 'leadgen', 'messages']);
        expect(page.together).toBe(1);
      }
    },
    SPAWN_TIMEOUT,
  );

  it(
    'without the lock one of them loses its field, every time',
    async () => {
      for (let i = 0; i < 3; i += 1) {
        const page = await round(newPage(), false);
        expect(page.together).toBe(2);
        expect(page.fields).toHaveLength(2);
        expect(page.fields).toContain('messages');
      }
    },
    SPAWN_TIMEOUT,
  );
});

describe('a process that does not give the lock back', () => {
  it(
    'killed: the next one gets the lock at once',
    async () => {
      const pageId = newPage();
      const holder = await started('client');
      holder.tell({ do: 'hold', pageId });
      expect(await holder.next()).toEqual({ say: 'held' });
      expect(await withPageFieldsLock(pageId, async () => 'ran', { waitMs: 200 })).toEqual(BUSY);
      holder.kill();
      expect(await withPageFieldsLock(pageId, async () => 'ran', { waitMs: 5000 })).toEqual({
        got: true,
        value: 'ran',
      });
    },
    SPAWN_TIMEOUT,
  );

  it(
    'stopped, with its connection open: the database frees the lock a little after the hold',
    async () => {
      const pageId = newPage();
      const holder = await started('client');
      holder.tell({ do: 'hold', pageId, holdMs: 500 });
      expect(await holder.next()).toEqual({ say: 'held' });
      holder.process.kill('SIGSTOP');
      const from = performance.now();
      expect(await withPageFieldsLock(pageId, async () => 'ran')).toEqual({
        got: true,
        value: 'ran',
      });
      expect(performance.now() - from).toBeLessThan(6000);
      holder.kill();
    },
    SPAWN_TIMEOUT,
  );
});

describe('confirm', () => {
  it('passes while the lock stands with 20 s left', async () => {
    const run = async (held: HeldPage) => {
      await held.confirm();
      await held.confirm();
      return held.signal.aborted;
    };
    expect(await withPageFieldsLock(newPage(), run)).toEqual({ got: true, value: false });
    expect(PAGE_WRITE_LEFT_MS).toBe(20_000);
  });

  it('throws when less than 20 s are left', async () => {
    const run = (held: HeldPage) => held.confirm();
    await expect(pageFieldsLockTimed(newPage(), run, { holdMs: 19_900 })).rejects.toThrow(
      PageLockLostError,
    );
    // The time goes by: enough at first, too little later.
    const steps: string[] = [];
    const late = pageFieldsLockTimed(
      newPage(),
      async (held) => {
        await held.confirm();
        steps.push('confirmed');
        await new Promise((done) => setTimeout(done, 2600));
        await held.confirm();
        steps.push('written');
      },
      { holdMs: 4000, writeLeftMs: 1500 },
    );
    await expect(late).rejects.toThrow(PageLockLostError);
    expect(steps).toEqual(['confirmed']);
  });

  it('throws once the connection of the lock was ended, and the lock is free', async () => {
    const pageId = newPage();
    let error: unknown;
    const done = await withPageFieldsLock(pageId, async (held) => {
      await held.confirm();
      await withConn('client', 'platform', async (c) => {
        const [row] = await c.query(
          `select pg_terminate_backend(pid, 5000) as ended from pg_locks
            where locktype = 'advisory' and objsubid = 1 and granted
              and ((classid::int8 << 32) | objid::int8) = hashtextextended($1, 0)`,
          [PAGE_FIELDS_LOCK_PREFIX + pageId],
        );
        expect(row?.ended).toBe(true);
      });
      error = await held.confirm().catch((e: unknown) => e);
      return 'ran';
    });
    expect(error).toBeInstanceOf(PageLockLostError);
    expect(String((error as Error).stack)).not.toContain(pageId);
    expect(done).toEqual({ got: true, value: 'ran' });
    expect(await withPageFieldsLock(pageId, async () => 'next')).toEqual({
      got: true,
      value: 'next',
    });
  });

  it('throws after the hold, when signal has ended the requests', async () => {
    const run = async (held: HeldPage) => {
      await new Promise((done) => held.signal.addEventListener('abort', done));
      await held.confirm();
    };
    await expect(
      pageFieldsLockTimed(newPage(), run, { holdMs: 200, writeLeftMs: 0 }),
    ).rejects.toThrow(PageLockLostError);
  });
});

describe('what a caller sees', () => {
  it('two Pages side by side, and the platform API under the lock', async () => {
    const inner = () => withPageFieldsLock(newPage(), async () => 'inner', { waitMs: 3000 });
    const outer = await withPageFieldsLock(newPage(), async () => {
      await platformApi().plans_public();
      return inner();
    });
    expect(outer).toEqual({ got: true, value: { got: true, value: 'inner' } });
  });

  it('a call inside a call for the same Page is busy', async () => {
    const pageId = newPage();
    const inner = vi.fn(async () => 'inner');
    const outer = await withPageFieldsLock(pageId, () =>
      withPageFieldsLock(pageId, inner, { waitMs: 200 }),
    );
    expect(outer).toEqual({ got: true, value: BUSY });
    expect(inner).not.toHaveBeenCalled();
  });

  it('an error of run comes out unchanged, and the lock is free', async () => {
    const pageId = newPage();
    const mine = new Error('mine');
    await expect(withPageFieldsLock(pageId, () => Promise.reject(mine))).rejects.toBe(mine);
    expect(await withPageFieldsLock(pageId, async () => 'ran', { waitMs: 2000 })).toEqual({
      got: true,
      value: 'ran',
    });
  });

  it('a bad id is a TypeError without the id in it, and run is not called', async () => {
    const run = vi.fn(async () => 'ran');
    const bad: unknown[] = ['', '12a4', ' 1234', '1234\n', '-1234', '1'.repeat(31), '١٢٣٤', 1234];
    for (const pageId of [...bad, null, undefined]) {
      const error = await withPageFieldsLock(pageId as string, run).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(TypeError);
      expect((error as Error).message).toBe('the id of a Page is 1 to 30 digits');
    }
    expect(run).not.toHaveBeenCalled();
  });
});
