// A page with the block `settings` over a stand-in `ModulesAccess`. Behind it stands a small server
// that keeps values and versions (the one of apps/client/test/module-settings.test.tsx), before it a
// reader that says of a write what the runtime says (`packages/runtime/src/data/module-settings`):
// saved, refused with its problems, or a conflict after the newest values were read.
import type { BlockNode } from '@erp/config';
import { act, type ReactNode, useEffect, useSyncExternalStore } from 'react';
import { vi } from 'vitest';
import {
  BlockBoundary,
  type BlockDataError,
  BlockRuntimeContext,
  createRegistry,
  type EventPayload,
  MODULE_ROW_UNAVAILABLE,
  MODULE_ROWS_UNAVAILABLE,
  type ModuleField,
  type ModulesAccess,
  type ModuleValues,
  registerStandardBlocks,
  type SettingInfo,
  type SettingsAccess,
  type SettingsOutcome,
} from '../../src';
import { fakeRuntime, mount } from '../contract/helpers.tsx';

export { accessProblems } from '../../../../apps/client/test/access-problems.ts';

type Doc = Record<string, unknown>;

// ---------- the server ----------

export const TEXT = {
  kind: 'text',
  format: 'plain',
  multiline: false,
  minLength: 0,
  maxLength: 200,
} as const;
export const NUMBER = {
  kind: 'number',
  integer: true,
  min: 0,
  max: 5000,
  step: null,
  unitKey: null,
} as const;

/** A setting of the registry as the server holds it. */
export interface Row {
  key: string;
  labelKey: string;
  field: unknown;
  value: unknown;
  helpKey?: string;
  elsewhere?: SettingInfo['elsewhere'];
  editable: boolean;
  source: 'default' | 'preset' | 'tenant';
  inherited: { value: unknown; source: 'default' | 'preset' };
  own: boolean;
  skipped: ('preset' | 'tenant')[];
  version: number | null;
}
export function row(
  key: string,
  labelKey: string,
  field: unknown,
  over: Partial<Row> & { value: unknown },
): Row {
  return {
    key,
    labelKey,
    field,
    editable: true,
    source: 'default',
    inherited: { value: over.value, source: 'default' },
    own: false,
    skipped: [],
    version: null,
    ...over,
  };
}

/** What a module keeps. `rows` is the registry's way, `whole` a module's own. */
interface Stored {
  rows: Row[];
  unknownKeys: string[];
  whole?: { settings: SettingInfo[]; values: Doc; version: number | null; canEdit?: boolean };
}

export const fail = (code: string, data?: unknown) =>
  Object.assign(new Error(code), { code, data });

export interface SetInput {
  module: string;
  key: string;
  value: unknown;
  expectedVersion: number | null;
}
export interface SetAllInput {
  module: string;
  values: Doc;
  expectedVersion: number | null;
}

const stored = new Map<string, Stored>();
export const shop = (module = 'shell'): Stored => stored.get(module) as Stored;
export const keep = (module: string, what: Partial<Stored>) =>
  void stored.set(module, { rows: [], unknownKeys: [], ...what });
export const find = (key: string) => shop().rows.find((one) => one.key === key) as Row;

/** A colleague stores a value. */
export function colleague(key: string, value: unknown, version: number) {
  Object.assign(find(key), { value, source: 'tenant', own: true, version });
}

export const serverGet = async (module: string): Promise<Stored> => {
  if (!stored.has(module)) throw fail('NOT_FOUND');
  return structuredClone(shop(module));
};
export const serverSet = async ({ key, value, expectedVersion }: SetInput) => {
  if (find(key).version !== expectedVersion) throw fail('CONFLICT', { reason: 'version' });
  const version = (expectedVersion ?? 0) + 1;
  colleague(key, value, version);
  find(key).skipped = find(key).skipped.filter((layer) => layer !== 'tenant');
  return { version };
};
export const serverReset = async ({ key, expectedVersion }: Omit<SetInput, 'value'>) => {
  const one = find(key);
  if (one.version !== expectedVersion) throw fail('CONFLICT', { reason: 'version' });
  const { value, source } = one.inherited;
  Object.assign(one, { value, source, own: false, version: (expectedVersion ?? 0) + 1 });
};
export const serverSetAll = async ({ module, values, expectedVersion }: SetAllInput) => {
  const whole = shop(module).whole as NonNullable<Stored['whole']>;
  if (whole.version !== null && whole.version !== expectedVersion) throw fail('CONFLICT');
  whole.values = { ...whole.values, ...structuredClone(values) };
  if (whole.version !== null) whole.version += 1;
};

export const stub = {
  get: vi.fn(serverGet),
  set: vi.fn(serverSet),
  reset: vi.fn(serverReset),
  setAll: vi.fn(serverSetAll),
  /** Who is signed in: what they may do, and the stage of the workspace. */
  person: { reads: true, writes: true, readOnly: false },
  /** The module's own page, for one that is changed only there. */
  page: undefined as string | undefined,
};

// ---------- the reader ----------

interface Held {
  data?: Stored;
  error?: BlockDataError;
  problems: Map<string, { path: string; code: string }[]>;
  asked: boolean;
}
let held = new Map<string, Held>();
let listeners = new Set<() => void>();
let drawing = 0;
const tell = () => {
  drawing += 1;
  for (const listener of [...listeners]) listener();
};
/** The person's rights changed, or another `me` arrived. */
export const redraw = () => act(async () => tell());

const codeOf = (error: unknown) => (error as { code?: string }).code ?? 'UNKNOWN';
const issuesOf = (error: unknown) =>
  (error as { data?: { issues?: { path: unknown; code?: string }[] } }).data?.issues ?? [];
const dataError = (error: unknown): BlockDataError => {
  const issues = issuesOf(error).filter(
    (one): one is { path: string; code: string } =>
      typeof one.path === 'string' && one.code !== undefined,
  );
  return {
    code: codeOf(error),
    message: 'refused',
    ...(codeOf(error) === 'VALIDATION' && issues.length > 0 ? { issues } : {}),
  };
};
const trimmed = (value: unknown) =>
  JSON.stringify(value, (_, part) => (typeof part === 'string' ? part.trim() : part));
const sameStored = (a: unknown, b: unknown) => trimmed(a) === trimmed(b);

const heldOf = (module: string): Held => {
  const there = held.get(module) ?? { problems: new Map(), asked: false };
  held.set(module, there);
  return there;
};

/** Reads the module, or reads it again. */
export async function readModule(module: string): Promise<Stored | null> {
  const mine = heldOf(module);
  mine.asked = true;
  try {
    mine.data = await stub.get(module);
    delete mine.error;
    return mine.data;
  } catch (error) {
    mine.error = dataError(error);
    return null;
  } finally {
    tell();
  }
}

/** One write and what it ended with. */
async function write(
  module: string,
  of: string,
  ask: () => Promise<unknown>,
  patch: (data: Stored, answer: unknown) => void,
  landed: (now: Stored) => boolean,
): Promise<SettingsOutcome> {
  const mine = heldOf(module);
  mine.problems.delete(of);
  tell();
  try {
    const answer = await ask();
    mine.data = structuredClone(mine.data as Stored);
    patch(mine.data, answer);
    await readModule(module);
    return { status: 'saved' };
  } catch (error) {
    const code = codeOf(error);
    const refused: SettingsOutcome = { status: 'refused', error: dataError(error) };
    if (code === 'VALIDATION' || code === 'BAD_REQUEST') {
      mine.problems.set(of, problemsOf(error, of));
      tell();
      return refused;
    }
    if (['NOT_FOUND', 'FORBIDDEN', 'TENANT_READ_ONLY'].includes(code)) {
      if (code === 'NOT_FOUND') mine.error = dataError(error);
      tell();
      return refused;
    }
    const now = await readModule(module);
    if (now && landed(now)) return { status: 'saved' };
    if (code !== 'CONFLICT') return refused;
    return { status: 'conflict', current: now ? valuesOf(now) : {} };
  }
}

/** Of one setting the issues name `value.<path>`; of a form (`of` empty) they name the key itself. */
function problemsOf(error: unknown, of: string) {
  return issuesOf(error).map(({ path, code = 'invalid_value' }) => {
    const [root, ...inside] = Array.isArray(path) ? path.map(String) : String(path).split('.');
    if (of === '') return { path: String(path), code };
    if (root !== 'value') return { path: of, code: 'invalid_value' };
    if (codeOf(error) === 'BAD_REQUEST') return { path: of, code: 'too_large' };
    return { path: [of, ...inside].join('.'), code };
  });
}

const valuesOf = (data: Stored): ModuleValues =>
  data.whole?.values ?? Object.fromEntries(data.rows.map((one) => [one.key, one.value]));

function registryAccess(module: string, data: Stored): Partial<SettingsAccess> {
  const now = (key: string) => heldOf(module).data?.rows.find((one) => one.key === key) as Row;
  return {
    keeps: 'registry',
    descriptions: data.rows.map(({ value: _, source: __, field, ...one }) => ({
      ...one,
      field: field as ModuleField,
    })),
    values: valuesOf(data),
    sources: Object.fromEntries(data.rows.map((one) => [one.key, one.source])),
    unknownKeys: data.unknownKeys,
    saveOne: (key, value, options) => {
      const expectedVersion = options ? options.version : now(key).version;
      return write(
        module,
        key,
        () => stub.set({ module, key, value, expectedVersion }),
        (after, answer) => {
          const one = after.rows.find((other) => other.key === key) as Row;
          const { version } = answer as { version: number };
          Object.assign(one, { value, source: 'tenant', own: true, version, skipped: [] });
        },
        (after) => {
          const one = after.rows.find((other) => other.key === key) as Row;
          return one.version !== expectedVersion && one.own && sameStored(one.value, value);
        },
      );
    },
    reset: async (key, options) => {
      const expectedVersion = options ? options.version : now(key).version;
      if (expectedVersion === null) {
        return now(key).own ? { status: 'conflict', current: valuesOf(data) } : { status: 'saved' };
      }
      return write(
        module,
        key,
        () => stub.reset({ module, key, expectedVersion }),
        (after) => {
          const one = after.rows.find((other) => other.key === key) as Row;
          Object.assign(one, { ...one.inherited, own: false });
        },
        (after) => after.rows.find((other) => other.key === key)?.own === false,
      );
    },
  };
}

function wholeAccess(
  module: string,
  { settings, values, version }: NonNullable<Stored['whole']>,
): Partial<SettingsAccess> {
  return {
    keeps: 'module',
    descriptions: settings,
    values,
    version,
    saveAll: (sent, options) => {
      const expectedVersion = options ? options.version : version;
      return write(
        module,
        '',
        () => stub.setAll({ module, values: sent, expectedVersion }),
        (after) => Object.assign((after.whole as { values: Doc }).values, sent),
        (after) =>
          after.whole?.version !== expectedVersion &&
          // The whole form, as the runtime has it: what was not typed is sent as it was read.
          Object.entries({ ...values, ...sent }).every(([key, one]) =>
            sameStored(after.whole?.values[key], one),
          ),
      );
    },
  };
}

const NOTHING_READ = { descriptions: [], values: {}, sources: {}, version: null };
/** The same object while nothing changed, as the runtime gives it. */
let given = new Map<string, { drawing: number; access: SettingsAccess }>();
function accessOf(module: string): SettingsAccess {
  const last = given.get(module);
  if (last?.drawing === drawing) return last.access;
  const { data, error, problems } = heldOf(module);
  const gone = error?.code === 'NOT_FOUND';
  const { writes, readOnly } = stub.person;
  const access: SettingsAccess = {
    ...NOTHING_READ,
    status: gone ? 'unavailable' : data ? 'ready' : error ? 'error' : 'loading',
    ...(error && !gone ? { error } : {}),
    refetch: () => {
      const mine = heldOf(module);
      if (!mine.data) delete mine.error;
      tell();
      void readModule(module);
    },
    ...(data && !gone
      ? data.whole
        ? wholeAccess(module, data.whole)
        : registryAccess(module, data)
      : {}),
    canEdit: writes && !readOnly && data?.whole?.canEdit !== false,
    readOnly,
    problems: [...problems.values()].flat(),
  };
  given.set(module, { drawing, access });
  return access;
}

const unused = () => {
  throw new Error('the block asks for settings alone');
};
export const modules: ModulesAccess = {
  view: unused,
  useRows: () => MODULE_ROWS_UNAVAILABLE,
  useOne: () => MODULE_ROW_UNAVAILABLE,
  operation: unused,
  run: unused,
  settingsHref: () => null,
  settings: vi.fn((module: string) => {
    // biome-ignore-start lint/correctness/useHookAtTopLevel: called by `useModuleSettings` alone.
    useSyncExternalStore(
      (listener) => {
        listeners.add(listener);
        return () => void listeners.delete(listener);
      },
      () => drawing,
    );
    const { reads } = stub.person;
    useEffect(() => {
      if (reads && !stub.page && !heldOf(module).asked) void readModule(module);
    }, [module, reads]);
    // biome-ignore-end lint/correctness/useHookAtTopLevel: see above.
    if (!reads) return null;
    if (stub.page) {
      const none = { ...NOTHING_READ, refetch() {}, canEdit: false, problems: [] };
      return { ...none, status: 'unavailable' as const, page: stub.page };
    }
    return accessOf(module);
  }),
};

// ---------- the page ----------

/** What the block emitted, and the addresses a link opened. */
export const emitted = vi.fn<(event: string, payload?: EventPayload) => void>();
export const opened = vi.fn<(href: string) => void>();
const registry = createRegistry();
registerStandardBlocks(registry);
let view: ReturnType<typeof mount> | undefined;
export let pageParams: Record<string, string> = {};

const NODE = '0190a2c4-0000-7000-8000-0000000000c1';
export const block = (settings: Doc, id = NODE): ReactNode => (
  <BlockBoundary
    key={id}
    registry={registry}
    node={{ id, type: 'settings', v: 1, settings } as BlockNode}
    emit={emitted}
  />
);

/** Draws `node` inside a page; drawn again it is the same page. */
export async function draw(node: ReactNode, params: Record<string, string> = {}) {
  pageParams = params;
  view ??= mount();
  const runtime = {
    ...fakeRuntime(['blocks.general']),
    modules,
    useAddressOpener: () => opened,
    usePageScope: () => ({
      pageId: 'p1',
      scope: { user: { id: 'u1' }, now: '2026-12-01T08:00:00.000Z', page: pageParams, vars: {} },
      recordTypes: [],
      setVariable() {},
    }),
  };
  await view.render(
    <BlockRuntimeContext.Provider value={runtime as never}>{node}</BlockRuntimeContext.Provider>,
  );
  await settle();
}
/** The block on a module. */
export const open = (module = 'shell', settings: Doc = {}) =>
  draw(block({ module: { value: module }, ...settings }));
export const leave = () => {
  view?.unmount();
  view = undefined;
};

/** Each test begins with these values, rights and answers. */
export function begin() {
  stored.clear();
  held = new Map();
  given = new Map();
  listeners = new Set();
  drawing += 1;
  stub.person = { reads: true, writes: true, readOnly: false };
  stub.page = undefined;
  stub.get.mockReset().mockImplementation(serverGet);
  stub.set.mockReset().mockImplementation(serverSet);
  stub.reset.mockReset().mockImplementation(serverReset);
  stub.setAll.mockReset().mockImplementation(serverSetAll);
  emitted.mockReset();
  opened.mockReset();
}

// ---------- what a person sees and does ----------

export async function settle(turns = 4) {
  for (let i = 0; i < turns; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
}
export const host = () => view?.host as HTMLElement;
export const card = (key: string) => host().querySelector(`[data-setting="${key}"]`) as HTMLElement;
export const input = (key: string, suffix = '') =>
  host().querySelector(`#module-setting-${key}${suffix}`) as HTMLInputElement;
export const button = (name: string, within: ParentNode = host()) =>
  [...within.querySelectorAll('button')].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent) === name,
  ) as HTMLButtonElement;
export const note = (within: ParentNode = host()) =>
  within.querySelector('[data-slot="setting-note"]')?.textContent;
export const refusal = (within: ParentNode = host()) =>
  within.querySelector('[data-slot="setting-refusal"]')?.textContent ?? '';

export async function type(element: HTMLInputElement, text: string) {
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    set?.call(element, text);
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await settle();
}
export async function click(element: HTMLElement | null | undefined) {
  await act(async () => element?.click());
  await settle();
}
const press = (element: HTMLElement | undefined) =>
  act(async () => {
    element?.focus();
    element?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    );
  });
/** Opens a select from the keyboard and takes the option of that name. */
export async function pick(trigger: HTMLElement, option: string) {
  await press(trigger);
  await settle();
  await press(
    [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
      (one) => one.textContent === option,
    ),
  );
  await settle();
}
/** A promise the test ends when it likes. */
export function pending<T>() {
  let resolve: (value: T) => void = () => {};
  let reject: (error: unknown) => void = () => {};
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

/**
 * The controls a keyboard reaches with Tab, in their order: what is drawn, not disabled and not
 * taken out of the order.
 */
export const tabStops = (within: ParentNode = host()): HTMLElement[] =>
  [...within.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea')].filter(
    (one) => !(one as HTMLButtonElement).disabled && one.tabIndex >= 0 && !one.closest('[hidden]'),
  );
