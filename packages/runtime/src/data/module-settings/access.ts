// What `settings` of `BlockRuntime.modules` does (design part 60, 4.6), in a chunk of its own: the
// settings of a module in one shape, and the rules of writing them (TUI08), once for both ways of
// keeping them. Who may read or change is decided by the server; what is checked here keeps back a
// request it would refuse.
import type { ModuleValues, SettingsAccess, SettingsOutcome } from '@erp/blocks';
import { hashKey, useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import type { OwnCache } from '../cache.ts';
import { errorCodeOf, RuntimeDataError, toDataError } from '../errors.ts';
import { ME_KEY, moduleSettingsKey } from '../keys.ts';
import type { ModuleSettingsInput } from '../module-settings.ts';
import { holds } from '../modules/rights.ts';
import type { ModuleNames } from '../modules.ts';
import { askFor } from '../own.ts';
import type { RuntimeApi } from '../RuntimeDataProvider.tsx';
import { boundKeeping } from './bound.ts';
import { isReadOnly, knownOf, REGISTRY_RIGHTS } from './catalogue.ts';
import type { Keeping, Press, Shown, Step } from './keeping.ts';
import type { Problem } from './problems.ts';
import { registryKeeping } from './registry.ts';

export { settingsHref } from './catalogue.ts';

type Me = Awaited<ReturnType<RuntimeApi['me']['get']>>;
type Rights = Parameters<typeof holds>[1];

/** After one of these the person may do less than this browser thinks: `me` says what is left. */
const ASKS_ME: ReadonlySet<string | undefined> = new Set([
  'NOT_FOUND',
  'FORBIDDEN',
  'TENANT_READ_ONLY',
]);

const nothing = () => {};
const NOTHING_READ: Shown = {
  descriptions: [],
  values: {},
  sources: {},
  version: null,
  canEdit: false,
};
const NOT_ASKED = { queryKey: ['moduleSettings'], queryFn: () => null };
const NO_PROBLEMS: readonly Problem[] = [];

/** The refusals on screen, by setting, and the module they belong to. */
interface Refused {
  of: string;
  by: ReadonlyMap<string, readonly Problem[]>;
}
type Note = (setting: string, problems: readonly Problem[]) => void;

/** The settings one hook stands on. */
interface Subject {
  /** Undefined: nothing is asked. */
  options?: { queryKey: readonly unknown[]; queryFn(): Promise<unknown> };
  hash: string;
  access(
    data: unknown,
    error: RuntimeDataError | null,
    problems: readonly Problem[],
    note: Note,
  ): SettingsAccess;
}

/** The writes on their way, per person and kept over a new `modules`: one at a time for each name. */
type Writes = Map<string, { sent: string; end: Promise<SettingsOutcome> }>;
const underWay = new WeakMap<OwnCache, Writes>();

const refusedWith = (error: unknown): SettingsOutcome => ({
  status: 'refused',
  error: toDataError(error),
});

/** These are changed on the module's own page only, because of what that page leaves out. */
const onOwnPage = (module: string, page: string): Subject => {
  const access: SettingsAccess = {
    status: 'unavailable',
    refetch: nothing,
    ...NOTHING_READ,
    problems: NO_PROBLEMS,
    keeps: 'registry',
    page,
  };
  return { hash: module, access: () => access };
};

export function createModuleSettings(input: ModuleSettingsInput, names: ModuleNames) {
  const { api, client, cache, tenantId } = input;
  const ask = askFor(cache);
  /** As the newest answer has it, which the picture on screen may not show yet. */
  const meNow = () => cache.getQueryData<Me>(ME_KEY);
  const rereadMe = () => cache.invalidateQueries({ queryKey: ME_KEY, exact: true });
  const writes: Writes = underWay.get(cache) ?? new Map();
  underWay.set(cache, writes);

  function subjectFor<D>(
    queryKey: readonly unknown[],
    keeping: Keeping<D>,
    rights: { read: Rights; write: Rights },
  ): Subject {
    const hash = hashKey(queryKey);
    const exact = { queryKey, exact: true } as const;
    const mayRead = (): boolean => {
      const me = meNow();
      return me !== undefined && holds(me, rights.read);
    };

    const read = async (): Promise<D> => {
      if (!mayRead()) throw new RuntimeDataError('FORBIDDEN', 'Not for this person');
      try {
        return await keeping.read(ask);
      } catch (error) {
        if (ASKS_ME.has(errorCodeOf(error))) void rereadMe();
        throw toDataError(error);
      }
    };
    const options = {
      queryKey,
      queryFn: read,
      retry: false,
      // Never polled. Without a connection a read fails at once: a save must not wait for one.
      refetchInterval: false,
      refetchOnWindowFocus: false,
      networkMode: 'always',
      refetchOnReconnect: true,
    } as const;
    const reread = async (): Promise<void> => {
      if (mayRead()) await cache.invalidateQueries(exact);
    };

    /**
     * What is in force, asked now; null when it cannot be read. A read on its way was asked before the
     * write, so it is dropped. The write of another setting may drop this one from the cache in its
     * turn: its answer counts here all the same.
     */
    const newest = async (): Promise<D | null> => {
      await cache.cancelQueries(exact);
      while (mayRead()) {
        let asked: Promise<D> | undefined;
        const queryFn = () => {
          asked = read();
          return asked;
        };
        // Marked old first: after the clock of the device was set back, what is held would count as
        // just read and be given without asking, and this loop would never end.
        void cache.invalidateQueries({ ...exact, refetchType: 'none' });
        await client.fetchQuery({ ...options, queryFn, staleTime: 0 }).catch(nothing);
        if (asked) return (asked as Promise<D>).catch(() => null);
        // Somebody else's read was under way, which may have been dropped: asked once more.
      }
      return null;
    };

    async function send(step: Step<D>, note: (problems: Problem[]) => void) {
      let answer: unknown;
      try {
        answer = await ask(step.send);
      } catch (error) {
        return notAnswered(step, error, note);
      }
      // In the cache at once, so that a failed read shows no old value, nor a read asked before.
      await cache.cancelQueries(exact);
      cache.setQueryData<D>(queryKey, (data) => data && step.patch(data, answer));
      await reread();
      return { status: 'saved' } as const;
    }

    async function notAnswered(
      step: Step<D>,
      error: unknown,
      note: (problems: Problem[]) => void,
    ): Promise<SettingsOutcome> {
      const code = errorCodeOf(error);
      if (code === 'VALIDATION' || code === 'BAD_REQUEST') {
        note(step.problems(error));
        return refusedWith(error);
      }
      if (ASKS_ME.has(code)) {
        // Before the outcome, so that the picture it is shown in is that of the new `me`.
        await rereadMe();
        if (code !== 'TENANT_READ_ONLY') await reread();
        return refusedWith(error);
      }
      const now = await newest();
      if (now !== null && step.landed(now)) return { status: 'saved' };
      if (code !== 'CONFLICT') return refusedWith(error);
      return { status: 'conflict', current: now === null ? {} : keeping.show(now).values };
    }

    /** Throws what the server would say of a write, without asking it. */
    function assertMayWrite(data: D): void {
      const me = meNow();
      if (me && isReadOnly(me.stage)) {
        throw new RuntimeDataError('TENANT_READ_ONLY', 'The workspace is read-only');
      }
      if (!me || !holds(me, rights.write) || !keeping.show(data).canEdit) {
        throw new RuntimeDataError('FORBIDDEN', 'Not for this person');
      }
    }

    const pressed =
      (note: Note) =>
      async ({ of, sent: what, make }: Press<D>): Promise<SettingsOutcome> => {
        const name = `${hash} ${of}`;
        try {
          const sent = hashKey([what]);
          const other = writes.get(name);
          if (other?.sent === sent) return other.end;
          if (other) throw new RuntimeDataError('BUSY', 'Another value is being saved');
          const data = cache.getQueryData<D>(queryKey);
          if (data === undefined) throw new RuntimeDataError('UNKNOWN', 'Nothing was read');
          assertMayWrite(data);
          const step = make(data);
          if ('status' in step) return step;
          note(of, NO_PROBLEMS);
          const end = send(step, (problems) => note(of, problems))
            .catch(refusedWith)
            .finally(() => writes.delete(name));
          writes.set(name, { sent, end });
          return await end;
        } catch (error) {
          return refusedWith(error);
        }
      };

    /** The same objects while nothing changed, so a block's effects do not run again. */
    let last: { data: unknown; shown: Shown } | undefined;
    const readOnly = isReadOnly(input.stage);
    const mayWrite = !readOnly && holds(input, rights.write);
    return {
      options,
      hash,
      access(data, error, problems, note) {
        const gone = error?.code === 'NOT_FOUND';
        if (!last || last.data !== data) {
          last = { data, shown: data === undefined ? NOTHING_READ : keeping.show(data as D) };
        }
        const shown = gone ? NOTHING_READ : last.shown;
        return {
          status: gone ? 'unavailable' : data !== undefined ? 'ready' : error ? 'error' : 'loading',
          ...(error && !gone ? { error } : {}),
          refetch: () => {
            if (mayRead()) void client.refetchQueries(exact, { cancelRefetch: false });
          },
          ...shown,
          canEdit: mayWrite && shown.canEdit,
          ...keeping.writes(pressed(note)),
          problems,
          keeps: keeping.keeps,
          readOnly,
        };
      },
    };
  }

  const makeSubject = (module: string, params: ModuleValues): Subject | null => {
    const known = knownOf(names, module);
    if (!known) return null;
    const { entry } = known;
    if (entry?.keeps === 'module') {
      if (!holds(input, entry.read)) return null;
      const queryKey = moduleSettingsKey(tenantId, module, params);
      return subjectFor(queryKey, boundKeeping(api, entry, params), entry);
    }
    if (!api.settings || !holds(input, REGISTRY_RIGHTS)) return null;
    if (entry?.page) return onOwnPage(module, entry.page);
    const rights = { read: REGISTRY_RIGHTS, write: REGISTRY_RIGHTS };
    return subjectFor(
      moduleSettingsKey(tenantId, module),
      registryKeeping(api, module, entry),
      rights,
    );
  };

  const subjects = new Map<string, Subject | null>();
  /** The same subject for the same settings, so that a drawing makes nothing new. */
  const subjectOf = (module: string, params: ModuleValues = {}): Subject | null => {
    const name = hashKey([module, params]);
    let subject = subjects.get(name);
    if (subject === undefined) {
      subject = makeSubject(module, params);
      subjects.set(name, subject);
    }
    return subject;
  };

  function useSettings(module: string, params?: ModuleValues): SettingsAccess | null {
    const subject = subjectOf(module, params);
    const [refused, setRefused] = useState<Refused>({ of: '', by: new Map() });
    const { data, error } = useQuery<unknown, RuntimeDataError>(
      {
        ...(subject?.options ?? NOT_ASKED),
        enabled: subject?.options !== undefined,
      },
      client,
    );
    return useMemo(() => {
      if (!subject) return null;
      const { hash } = subject;
      const note: Note = (setting, problems) =>
        setRefused((before) => ({
          of: hash,
          by: new Map(before.of === hash ? before.by : []).set(setting, problems),
        }));
      const problems = refused.of === hash ? [...refused.by.values()].flat() : NO_PROBLEMS;
      return subject.access(data, error, problems, note);
    }, [subject, data, error, refused]);
  }

  return { settings: useSettings };
}
