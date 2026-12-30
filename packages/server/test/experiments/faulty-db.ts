// `@erp/db` with faults a test switches on: a process that dies in a move, a platform that takes no
// index row. A test file wires it, before its imports:
//   vi.mock('@erp/db', async (importOriginal) =>
//     (await import('./faulty-db.ts')).faultyDb(await importOriginal<typeof import('@erp/db')>()));
// Everything is as in the real module until a switch is thrown.
import type { Change, PlatformApi, SqlRunner, TenantDb } from '@erp/db';

const WRITE = /^\s*(insert|update|delete)\b/i;

/** The process dies before its second write statement. */
export function dying<T extends SqlRunner>(tx: T): T {
  let writes = 0;
  const query: SqlRunner['query'] = (text, params) => {
    if (WRITE.test(text)) writes += 1;
    if (writes > 1) throw new Error('the process died after its first write');
    return tx.query(text, params);
  };
  return { ...tx, query };
}

type Work<T> = (tx: SqlRunner) => Promise<T>;

export const dbFaults: {
  /** `apply` of every change dies before its second write statement. */
  killing: boolean;
  /** Is asked before every change, and may throw what the database would. */
  commit: ((action: string) => void) | null;
  /** Puts another change in the place of every one: a process that dies after a write of its choice. */
  change: (<T>(change: Change<T>) => Change<T>) | null;
  /** Makes every transaction of `authDb`, with the real one as `run`. */
  move: (<T>(run: (work: Work<T>) => Promise<T>, work: Work<T>) => Promise<T>) | null;
  /** The process died: nothing it asks through `authDb` reaches the database any more. */
  dead: boolean;
  /** Answers instead of the platform when an index row is written. */
  indexPut: PlatformApi['experiment_index_put'] | null;
  /** Answers instead of the platform when a touch is counted. */
  touch: PlatformApi['experiment_touch'] | null;
  /** Answers instead of the platform when somebody asks what it counted for a test. */
  counts: PlatformApi['experiment_touch_counts'] | null;
  /** Answers instead of the platform when somebody asks whether the account of a tenant is open. */
  stage: PlatformApi['billing_stage'] | null;
  /** Answers instead of the platform when a unit of a platform test is noted. */
  note: PlatformApi['experiment_unit_note'] | null;
  /** The platform cannot be read, no test, list, switch or company: a read fails, or never answers. */
  unreadable: false | 'fails' | 'hangs';
  /** The functions of the platform that were called, each one statement; null: nobody counts. */
  asked: string[] | null;
} = {
  killing: false,
  commit: null,
  change: null,
  move: null,
  dead: false,
  indexPut: null,
  touch: null,
  counts: null,
  stage: null,
  note: null,
  unreadable: false,
  asked: null,
};

/** What an act reads of the platform. */
const READS = [
  'experiments_open',
  'experiment_policy',
  'experiment_off',
  'tenant_runtime',
  'billing_stage',
] as const;
const unread = (how: 'fails' | 'hangs') => (): Promise<never> =>
  how === 'hangs'
    ? new Promise(() => {})
    : Promise.reject(Object.assign(new Error('the platform is away'), { code: 'ECONNREFUSED' }));

/** `api`, which writes the name of each function that is called into `asked`. */
const counted = (api: PlatformApi, asked: string[]): PlatformApi =>
  new Proxy(api, {
    get(of, name, receiver) {
      const found = Reflect.get(of, name, receiver);
      if (typeof found !== 'function') return found;
      return (...given: unknown[]) => {
        asked.push(String(name));
        return found.apply(of, given);
      };
    },
  });

export function faultyDb(real: typeof import('@erp/db')): typeof import('@erp/db') {
  return {
    ...real,
    authDb: (...args) => {
      const db = real.authDb(...args);
      const alive = () => {
        if (dbFaults.dead) throw new Error('the process is dead');
      };
      return {
        ...db,
        query: async (text, params) => {
          alive();
          return db.query(text, params);
        },
        transaction: async (work) => {
          alive();
          return dbFaults.move
            ? dbFaults.move((fn) => db.transaction(fn), work)
            : db.transaction(work);
        },
      };
    },
    commitChange: async <T>(db: TenantDb, given: Change<T>) => {
      dbFaults.commit?.(given.action);
      const change = dbFaults.change?.(given) ?? given;
      return real.commitChange(
        db,
        dbFaults.killing ? { ...change, apply: (tx) => change.apply(dying(tx)) } : change,
      );
    },
    platformApi: (...args) => {
      const api = real.platformApi(...args);
      const { indexPut, touch, counts, stage, note, unreadable, asked } = dbFaults;
      const faulty: PlatformApi = {
        ...api,
        ...(indexPut ? { experiment_index_put: indexPut } : {}),
        ...(touch ? { experiment_touch: touch } : {}),
        ...(counts ? { experiment_touch_counts: counts } : {}),
        ...(stage ? { billing_stage: stage } : {}),
        ...(note ? { experiment_unit_note: note } : {}),
        ...(unreadable ? Object.fromEntries(READS.map((name) => [name, unread(unreadable)])) : {}),
      };
      return asked ? counted(faulty, asked) : faulty;
    },
  };
}
