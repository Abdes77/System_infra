// Test support of `RECORD_TYPE_MOVING` (TS10BS02): the record store as it will refuse the writes of
// a type that is being moved (docs/design/part-33.md, "Writes in the window"). Nothing in the
// product throws the error yet, so each test file mocks `@erp/records` with `movingRecords`: every
// store the server makes is the real one, but `create`, `update` and `remove` of a type in
// `moving` throw before anything is written; reads and the other types are untouched.
import type { RecordStore } from '@erp/records';

type Records = typeof import('@erp/records');
const WRITES: ReadonlySet<string | symbol> = new Set(['create', 'update', 'remove']);

/** `moving.has` is asked once per write, so a test can let a move start after some of them. */
export function movingRecords(real: Records, moving: Pick<ReadonlySet<string>, 'has'>): Records {
  const createRecordStore: Records['createRecordStore'] = (deps) =>
    new Proxy(real.createRecordStore(deps), {
      get(target: RecordStore, prop) {
        const value = Reflect.get(target, prop, target);
        if (typeof value !== 'function') return value;
        return (...args: unknown[]) => {
          if (WRITES.has(prop) && moving.has(args[0] as string)) {
            return Promise.reject(new real.RecordTypeMovingError(args[0] as string));
          }
          return (value as (...a: unknown[]) => unknown).apply(target, args);
        };
      },
    });
  return { ...real, createRecordStore };
}

/** A call of a procedure as a browser sends it, for the raw answer (status and headers). */
export const rpcRequest = (
  host: string,
  path: string,
  cookie: string,
  input: unknown = undefined,
): Request =>
  new Request(`https://${host}/api/rpc/${path}`, {
    method: 'POST',
    headers: { origin: `https://${host}`, 'content-type': 'application/json', cookie },
    body: JSON.stringify(input === undefined ? {} : { json: input }),
  });

/** The `json` part of an answer in the oRPC protocol. */
export const jsonOf = async (res: Response) => ((await res.json()) as { json: unknown }).json;

/** What both APIs answer to a write of the moving type `typeId`. */
export const movingAnswer = (typeId: string) => ({
  defined: true,
  code: 'RECORD_TYPE_MOVING',
  status: 503,
  message: 'Saving is paused for a few seconds',
  data: { typeId, retryAfterSeconds: 5 },
});
