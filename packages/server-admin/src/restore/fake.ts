// The fake restore source (docs/design/part-38.md §2.3 `fake`; track TRST1): a run's snapshot is
// a local copy of each database made from a capture (`tools/tenant-restore/capture.ts`, or
// `pnpm tenant:restore capture`) with `create database ... template`. The database work is in
// `@erp/db/snapshot-fake`; this file picks the captures and keeps the ref. Every call sees only
// the captures and copies of its own caller tag (`default` for `restoreSource()`), so the
// captures of parallel test files never mix. Refused outside a local server and in production.
import { closeSnapshot, type SnapshotOverride } from '@erp/db';
import {
  dropFakeDatabases,
  FakeSnapshotError,
  fakeSnapshotDatabases,
  listFakeCaptures,
  listFakeLeftovers,
  openFakeSnapshot,
} from '@erp/db/snapshot-fake';
import {
  PLATFORM_DATABASE,
  type RestoreSource,
  RestoreSourceError,
  type RestoreSourceRef,
} from './source.ts';

type Env = Record<string, string | undefined>;

const CAPTURE_KEY = /^capture:(p|t_[a-z0-9_]{1,24})$/;
const CAPTURE = /^erp_rstcap_\d{13}_(p|t_[a-z0-9_]{1,24})$/;
const RUN_COPY = /^erp_rstrun_([0-9a-f]{12})_(p|t_[a-z0-9_]{1,24})$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Runs `fn`, turning a failure of the fake source into a `RestoreSourceError` of its code. */
async function mapped<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof RestoreSourceError) throw error;
    if (error instanceof FakeSnapshotError) {
      throw new RestoreSourceError(error.code, error.message, { cause: error });
    }
    const message = error instanceof Error ? error.message : String(error);
    throw new RestoreSourceError('source_failed', message, { cause: error });
  }
}

/** The fake source of one caller tag (`env` defaults to the process environment). */
export function fakeSource(opts: { tag: string; env?: Env }): RestoreSource {
  const { tag } = opts;
  const env = opts.env ?? process.env;

  /**
   * The captures of `ref` and the overrides it names, checked to be this source's: its tag, a run
   * id, and per database id exactly the run copy `open` makes for that run from one of the ref's
   * captures. A ref naming any other database (a live one, another run's copy) is refused, so
   * `reopen` never answers it and `close` never drops it.
   */
  function checkedRef(ref: RestoreSourceRef): {
    captures: string[];
    overrides: Record<string, SnapshotOverride>;
  } {
    const notMine = () =>
      new RestoreSourceError('source_failed', 'the ref is not one of this fake source');
    if (ref?.kind !== 'fake' || ref.ids?.tag !== tag) throw notMine();
    if (typeof ref.runId !== 'string' || !UUID.test(ref.runId)) throw notMine();
    const run = ref.runId.replaceAll('-', '').toLowerCase().slice(-12);
    const captures = new Map<string, string>();
    for (const [key, name] of Object.entries(ref.ids)) {
      const m = CAPTURE_KEY.exec(key);
      if (!m?.[1]) continue;
      if (typeof name !== 'string' || CAPTURE.exec(name)?.[1] !== m[1]) throw notMine();
      captures.set(m[1], name);
    }
    const overrides: Record<string, SnapshotOverride> = {};
    for (const [id, d] of Object.entries(ref.databases ?? {})) {
      const m = typeof d?.database === 'string' ? RUN_COPY.exec(d.database) : null;
      if (!m?.[2] || m[1] !== run || !captures.has(m[2]) || d.hostId !== undefined) {
        throw notMine();
      }
      overrides[id] = { database: d.database };
    }
    return { captures: [...captures.values()], overrides };
  }

  return {
    kind: 'fake',

    window: () =>
      mapped(async () => {
        const databases = fakeSnapshotDatabases(env);
        const captures = await listFakeCaptures({ tag, env });
        // The earliest moment every database has a capture at or before.
        let window: number | null = null;
        for (const db of databases) {
          const oldest = captures.find((c) => c.dbTag === db.dbTag);
          if (!oldest) return null;
          window = Math.max(window ?? 0, oldest.takenAt.getTime());
        }
        return window === null ? null : new Date(window);
      }),

    open: ({ runId, at, databaseIds }) =>
      mapped(async () => {
        const time = at instanceof Date ? at.getTime() : Number.NaN;
        if (!Number.isFinite(time)) {
          throw new RestoreSourceError('source_failed', 'the restore point is not a time');
        }
        const databases = fakeSnapshotDatabases(env);
        const ids = [PLATFORM_DATABASE, ...databaseIds.map((id) => String(id).toLowerCase())];
        const dbOf = new Map<string, string>();
        for (const id of ids) {
          const db = databases.find((d) => d.ids.includes(id));
          if (!db) {
            throw new RestoreSourceError(
              'source_unavailable',
              `no database "${id}" is configured for the fake source`,
            );
          }
          dbOf.set(id, db.dbTag);
        }
        const captures = await listFakeCaptures({ tag, env });
        const chosen: string[] = [];
        for (const dbTag of new Set(dbOf.values())) {
          const latest = captures
            .filter((c) => c.dbTag === dbTag && c.takenAt.getTime() <= time)
            .at(-1);
          if (!latest) {
            throw new RestoreSourceError(
              'source_unavailable',
              `no capture of database "${dbTag}" at or before ${new Date(time).toISOString()}`,
            );
          }
          chosen.push(latest.name);
        }
        const copies = await openFakeSnapshot({ tag, runId, captures: chosen, env });
        const copyOf = new Map(copies.map((c) => [c.dbTag, c]));
        const ref: RestoreSourceRef = { kind: 'fake', runId, databases: {}, ids: { tag } };
        for (const c of copies) ref.ids[`capture:${c.dbTag}`] = c.capture;
        for (const [id, dbTag] of dbOf) {
          ref.databases[id] = { database: copyOf.get(dbTag)?.database as string };
        }
        return { ref, overrides: checkedRef(ref).overrides };
      }),

    reopen: (ref) =>
      mapped(async () => {
        // A copy that is gone is made again from the same capture: the same content.
        const { captures, overrides } = checkedRef(ref);
        await openFakeSnapshot({ tag, runId: ref.runId, captures, env });
        return overrides;
      }),

    close: (ref) =>
      mapped(async () => {
        const overrides = Object.values(checkedRef(ref).overrides);
        for (const override of overrides) await closeSnapshot(override);
        const names = [...new Set(overrides.map((o) => o.database as string))];
        await dropFakeDatabases(names, { tag, env });
      }),

    sweep: (olderThan) =>
      mapped(async () => {
        const names = await listFakeLeftovers({ tag, olderThan, env });
        for (const database of names) await closeSnapshot({ database });
        return dropFakeDatabases(names, { tag, env });
      }),
  };
}
