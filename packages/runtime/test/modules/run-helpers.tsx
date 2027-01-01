// What run.test.ts stands on: a catalogue of its own, one tab of the browser with a person in it (the
// press and the run as `OperationsProvider` gives them, over a client that is followed), the messages
// the person is shown, and a page with a button and a block that run the same operation.
import {
  BlockRuntimeContext,
  type EventPayload,
  type ModulesAccess,
  type ModuleValues,
  type OperationRunOptions,
  useBlockRuntime,
} from '@erp/blocks';
import type { PageVariable, ResolvedRole } from '@erp/config';
import type { CatalogueEntry, CatalogueOperation } from '@erp/module-registry/catalogue';
import { toast } from '@erp/ui';
import { QueryClient } from '@tanstack/react-query';
import type { MouseEvent, ReactNode } from 'react';
import { vi } from 'vitest';
import { z } from 'zod';
import { followOwner } from '../../src/data/cache.ts';
import { operationsStore } from '../../src/data/modules-operations.ts';
import type { RunParts } from '../../src/data/modules-run.ts';
import type { RuntimeApi } from '../../src/index.ts';
import { RuntimeCtx, type RuntimeShared, useRuntime } from '../../src/render/context.tsx';
import {
  type Around,
  createRunFor,
  OperationsProvider,
  type PageRun,
} from '../../src/render/OperationsProvider.tsx';
import { PageView } from '../../src/render/PageView.tsx';
import type { PageFacts } from '../../src/render/page-of.ts';
import { type Fn, fakeApi, meOf } from '../data/helpers.tsx';
import {
  config,
  i18n,
  type MountedApp,
  mountApp,
  nav,
  node,
  page,
  testRegistry,
} from '../render/helpers.tsx';

export const TEXT = {
  preview: 'This is a preview. Nothing was run.',
  offline: 'This needs a connection. Nothing was sent.',
  unavailable: 'This is not available.',
  unknown:
    'There is no answer, so nobody knows whether this was done. With “Try again” it is not done twice.',
  unknownLook:
    'There is no answer, so nobody knows whether this was done. Look before you do it again.',
  forbidden: 'You are not allowed to do this.',
  conflict: 'This was changed in the meantime. It is read again now: look at it, then decide anew.',
  generic: 'This could not be done.',
  done: 'Workflow started',
} as const;

// ---------- the catalogue ----------

/** An arg as the catalogue has it; `null` may stand for no value when it is `optional`. */
export const arg = (optional = false) => {
  const field = { kind: 'boolean' } as const;
  return {
    field: optional
      ? ({ kind: 'nullable', inner: field, nullLabelKey: 'common:none' } as const)
      : field,
    labelKey: 'test:arg',
  };
};

/** `things.<name>` with a required `id` and an optional `note`; quiet, so that nothing asks. */
export const operation = (
  name: string,
  more: Partial<CatalogueOperation> = {},
): CatalogueOperation => ({
  name: `things.${name}`,
  kind: 'operation',
  procedure: `things.${name}.procedure`,
  labelKey: 'test:label',
  feature: 'core',
  effect: 'change',
  scope: 'tenant',
  args: { id: arg(), note: arg(true) },
  quiet: true,
  refresh: [],
  doneKey: 'workflows:started',
  ...more,
});
export const ROW = { row: { idArg: 'id', version: true } } as const;
export const COMMAND = { commandId: true } as const;

// ---------- the messages ----------

export interface Message {
  kind: 'success' | 'error';
  text: string;
  id?: string | number;
  /** The label of its button. */
  offers?: unknown;
  /** Presses its button; true when the message stays. */
  press(): boolean;
}

/** Every message from now on; put back by `vi.restoreAllMocks()`. */
export function messages(): Message[] {
  const shown: Message[] = [];
  for (const kind of ['success', 'error'] as const) {
    vi.spyOn(toast, kind).mockImplementation((text, options) => {
      const action = options?.action as
        | { label: unknown; onClick(event: MouseEvent<HTMLButtonElement>): void }
        | undefined;
      shown.push({
        kind,
        text,
        ...(options?.id === undefined ? {} : { id: options.id }),
        ...(action ? { offers: action.label } : {}),
        press() {
          let stays = false;
          const event = { preventDefault: () => (stays = true) };
          action?.onClick(event as unknown as MouseEvent<HTMLButtonElement>);
          return stays;
        },
      });
    });
  }
  return shown;
}
export const texts = (shown: readonly Message[]) => shown.map(({ text }) => text);

// ---------- a tab ----------

/** A page of a company that has the key, and a page of ours. */
export const COMPANY: PageFacts = { ours: false, general: true };
export const OURS: PageFacts = { ours: true, general: true };

export type Call = NonNullable<RuntimeApi['call']>;
export interface Tab {
  client: QueryClient;
  around: { -readonly [Name in keyof Around]: Around[Name] };
  run: PageRun;
  /** The run for another page than `COMPANY`. */
  on(page: PageFacts): PageRun;
  /** `me` is read again and says this. */
  says(me: Partial<ReturnType<typeof meOf>> | { user: { id: string } }): void;
}

/** A tab in which `u1` of `t1` is signed in; nobody with `me: null`. */
export function tabOf(
  call: Call,
  entries: readonly CatalogueEntry[],
  { me = {}, parts = {} }: { me?: object | null; parts?: RunParts } = {},
): Tab {
  const client = new QueryClient();
  followOwner(client);
  const says = (over: object) => void client.setQueryData(['me'], { ...meOf(), ...over });
  if (me) says(me);
  const around: Tab['around'] = {
    api: { ...fakeApi().api, call },
    i18n,
    preview: false,
    recordTypes: [{ id: 'type-thing', key: 'thing' }],
    operations: operationsStore(async () => entries),
    modules: undefined,
    parts,
  };
  const on = createRunFor(client, () => around);
  return { client, around, run: on(COMPANY), on, says };
}

// ---------- a page ----------

const runs = z.object({ run: z.string() });
/** What a block on the page was given, by the name in its settings. */
export const blocks = new Map<string, ModulesAccess | undefined>();
function Runs({ name }: { name: string }) {
  blocks.set(name, useBlockRuntime('Runs').modules);
  return null;
}
const registry = testRegistry();
registry.register({
  type: 'runs',
  version: 1,
  feature: 'core',
  settings: runs,
  migrate: (s: unknown) => runs.parse(s),
  component: async () => ({ default: ({ settings }) => <Runs name={settings.run} /> }),
});

/** What a page of ours does for its own tree (TBLK4). */
function Ours({ children }: { children: ReactNode }) {
  const value = { ...useRuntime('Ours'), ours: true };
  return <RuntimeCtx.Provider value={value as RuntimeShared}>{children}</RuntimeCtx.Provider>;
}
/** What the page's other parts put into `modules`. */
function With({ modules, children }: { modules: object; children: ReactNode }) {
  const value = { ...useBlockRuntime('With'), modules: modules as ModulesAccess };
  return <BlockRuntimeContext.Provider value={value}>{children}</BlockRuntimeContext.Provider>;
}

export interface Drawn {
  app: MountedApp;
  call: Fn;
  /** Runs it as a block of the page does. */
  block(name: string, args: ModuleValues, opts?: OperationRunOptions): ReturnType<PageRun>;
}

/** The page `home` with a button ("Run") bound to `action`, a block, and a page `beside` without them. */
export async function drawPage(
  entries: readonly CatalogueEntry[],
  action: object,
  {
    payload,
    ours = false,
    features = ['core', 'blocks.general'],
    parts,
    modules,
    call = vi.fn(async () => null),
    vars = [],
    beside = [],
    label = 'Run',
    grants = {},
    roles = [],
    api = {},
  }: {
    payload?: EventPayload;
    ours?: boolean;
    features?: string[];
    parts?: RunParts;
    modules?: object;
    call?: Fn;
    vars?: PageVariable[];
    /** More blocks of the page `home`. */
    beside?: ReturnType<typeof node>[];
    label?: string;
    grants?: Record<string, boolean>;
    roles?: ResolvedRole[];
    /** More of the client, or other answers of it. */
    api?: object;
  } = {},
): Promise<Drawn> {
  const fake = fakeApi();
  fake.me.mockImplementation(async () => ({ ...meOf(), features, grants }));
  const children = [
    node('button', { label, ...(payload && { payload }) }, { on: { press: action as never } }),
    node('runs', { run: 'home' }),
    node('scope', {}, { id: 's' }),
    ...beside,
  ];
  const cfg = config(
    [
      page('home', 'Home', node('stack', { testId: 'root' }, { children }), { vars }),
      page('beside', 'Beside', node('scope', {}, { id: 'b' })),
    ],
    [nav('n1', 'Home', 'home'), nav('n2', 'Beside', 'beside')],
  );
  cfg.roles = roles;
  const catalogue = async () => entries;
  const inside = (
    <OperationsProvider catalogue={catalogue} {...(parts && { parts })}>
      {ours ? (
        <Ours>
          <PageView />
        </Ours>
      ) : (
        <PageView />
      )}
    </OperationsProvider>
  );
  const app = await mountApp(cfg, '/p/home', {
    api: { ...fake.api, ...api, call } as RuntimeApi,
    registry,
    children: modules ? <With modules={modules}>{inside}</With> : inside,
  });
  return {
    app,
    call,
    block(name, args, opts) {
      const there = blocks.get('home');
      if (!there) throw new Error('the block has no modules');
      return there.run(name, args, opts);
    },
  };
}
