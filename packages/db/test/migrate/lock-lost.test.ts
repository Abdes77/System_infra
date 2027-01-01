// A run whose connection is cut at an exact place, between two statements: the driver opens a new
// one without an error, and the advisory lock is gone. The driver is wrapped, so a case names the
// statement after which the session ends; the run goes on once the driver has seen it.
import postgres from 'postgres';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import type { OnlineStep } from '../../src/contract.ts';
import { LockLostError, migrate } from '../../src/migrate.ts';
import { runOnline } from '../../src/online.ts';
import { closeConnections } from '../../src/testing.ts';
import { cutHolder, dbEnv, dbUrl, ownDatabase, scratch } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

ownDatabase();

const cut = vi.hoisted(() => ({
  /** Cuts after a statement that holds `text`, `times` times. */
  text: '',
  times: 0,
  end: async () => {},
}));

vi.mock('postgres', async (original) => {
  const real = (await original<{ default: typeof postgres }>()).default;
  type Pending = Promise<unknown> & { simple(): Pending };
  const wrapped = (url: string, options: Record<string, unknown>) => {
    let closed = () => {};
    const sql = real(url, { ...options, onclose: () => closed() });
    return new Proxy(sql, {
      get(target, key) {
        if (key !== 'unsafe') return Reflect.get(target, key);
        return (text: string, params?: never[]) => {
          const query = target.unsafe(text, params) as unknown as Pending;
          if (cut.times === 0 || !text.includes(cut.text)) return query;
          cut.times--;
          const cutAfter = async (rows: Promise<unknown>) => {
            const answer = await rows;
            const seen = new Promise<void>((r) => {
              closed = r;
            });
            await cut.end();
            await seen;
            return answer;
          };
          return {
            simple: () => cutAfter(query.simple()),
            // biome-ignore lint/suspicious/noThenProperty: it stands for the driver's own query
            then: (...on: Parameters<Promise<unknown>['then']>) => cutAfter(query).then(...on),
          };
        };
      },
    });
  };
  return { default: Object.assign(wrapped, real) };
});

let current: ReturnType<typeof scratch> | undefined;
afterEach(async () => {
  cut.times = 0;
  await current?.cleanup();
  current = undefined;
});

/** A scratch place whose run is cut `times` times after a statement that holds `text`. */
function make(lock: 'migrate' | 'online', text: string, times = 1) {
  const s = scratch();
  current = s;
  cut.text = text;
  cut.times = times;
  cut.end = () => cutHolder(s, `erp:${lock}:${s.meta}`);
  const lines: string[] = [];
  const options = {
    env: dbEnv(),
    schema: s.meta,
    log: (line: string) => lines.push(line),
  };
  const lost = () => lines.filter((l) => l.includes('was lost')).length;
  return {
    s,
    lines,
    lost,
    options,
    files: { ...options, migrationsDir: s.dir, generated: 'skip' as const },
  };
}
const RECORDED = 'select kind, name, checksum';

describe('a migration run that is cut between two statements', () => {
  it('records no statement of a no-transaction file without the lock: it runs again under it', async () => {
    const { s, lines, lost, files } = make('migrate', 'reset lock_timeout');
    await s.sql.unsafe(`create schema ${s.schema}; create table ${s.schema}.t (a int)`).simple();
    s.write(
      'platform',
      '0001_index.sql',
      '-- erp:no-transaction\ncreate index concurrently if not exists t_a on $S.t (a);\n',
    );
    expect((await migrate(files)).applied.map((a) => a.name)).toEqual(['0001_index.sql']);
    expect(lost()).toBe(1);
    // Applied is what is recorded: only after the lock was taken again.
    const at = (text: string) => lines.findIndex((l) => l.includes(text));
    expect(at('applied platform/0001_index.sql')).toBeGreaterThan(at('was lost'));
  });

  it('does the work after the files only with the lock', async () => {
    const { s, lost, files } = make('migrate', RECORDED);
    s.write('platform', '0001_schema.sql', 'create schema $S;');
    cut.times = 0;
    await migrate(files);
    // Nothing is left to apply: the next look at the lock is the one before the database's own id.
    cut.times = 1;
    expect((await migrate(files)).applied).toEqual([]);
    expect(lost()).toBe(1);
  });

  it('takes the lock again as often as a file is tried again, and then gives up', async () => {
    const { lost, files } = make('migrate', RECORDED, 20);
    await expect(migrate({ ...files, retries: 2 })).rejects.toBeInstanceOf(LockLostError);
    expect(lost()).toBe(2);
    expect(cut.times).toBe(17);
  });

  it('records what a database has only with the lock, also when it was cut during its dated parts', async () => {
    const { s, lost, files } = make('migrate', "to_regclass('lifecycle.dated_tables')");
    s.write('tenant', '0001_schema.sql', 'create schema $S;');
    expect((await migrate({ ...files, all: true })).failed).toEqual([]);
    expect(lost()).toBe(1);
    const [row] = await s.sql.unsafe(
      `select applied, latest from platform.database_versions where database_id = 'main'`,
    );
    expect({ ...row }).toEqual({ applied: 1, latest: '0001_schema.sql' });
  });

  it('waits for the lock within one limit, however often it loses it', async () => {
    const { s, lost, files } = make('migrate', RECORDED, 2);
    s.write('platform', '0001_schema.sql', 'create schema $S;');
    // Each time another run takes the lock at once and holds it for three quarters of the limit.
    const other = postgres(dbUrl(), { max: 1, onnotice: () => {} });
    const key = 'hashtextextended($1, 0)';
    const lock = `erp:migrate:${s.meta}`;
    const freed: Promise<unknown>[] = [];
    const end = cut.end;
    cut.end = async () => {
      await end();
      await other.unsafe(`select pg_advisory_lock(${key})`, [lock]);
      freed.push(
        new Promise((r) => setTimeout(r, 1500)).then(() =>
          other.unsafe(`select pg_advisory_unlock(${key})`, [lock]),
        ),
      );
    };
    try {
      await expect(migrate({ ...files, all: true, lockWaitMs: 2000 })).rejects.toThrow(
        'another run held its migration lock too long',
      );
      expect(lost()).toBe(2);
    } finally {
      await Promise.all(freed);
      await other.end({ timeout: 5 });
    }
  }, 15_000);
});

describe('an online run that is cut between two steps', () => {
  it('does not begin the next step', async () => {
    const { options } = make('online', "set status = 'done'");
    const ran: string[] = [];
    const step = (id: string): OnlineStep => ({
      id,
      async run() {
        ran.push(id);
      },
    });
    const steps = [step('0001_a'), step('0002_b')];
    await expect(runOnline({ ...options, steps })).rejects.toBeInstanceOf(LockLostError);
    expect(ran).toEqual(['0001_a']);
    expect((await runOnline({ ...options, steps })).ran).toEqual(['0002_b']);
  });
});
