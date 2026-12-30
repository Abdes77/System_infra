// One block on its own, as a page draws it: `BlockBoundary` inside `RuntimeDataProvider` (the real
// data layer over the test's API), with the scope of one open page and the record types of
// `templates/crm`. Works with fake timers and with real ones.
import { readdirSync, readFileSync } from 'node:fs';
import {
  BlockBoundary,
  createRegistry,
  type EventPayload,
  loadBlock,
  type PageScope,
  registerStandardBlocks,
} from '@erp/blocks';
import type { BlockNode, ResolvedAccess, ResolvedRecordType } from '@erp/config';
import { I18nextProvider, initI18n } from '@erp/i18n';
import type { Scope, ScopeValue } from '@erp/records/expr';
import { type QueryClient, useQuery } from '@tanstack/react-query';
import { act, createContext, type ReactNode, useContext, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { vi } from 'vitest';
import { createActionRunner } from '../src/actions.ts';
import { ME_KEY } from '../src/data/keys.ts';
import {
  createRuntimeQueryClient,
  type RuntimeApi,
  RuntimeDataProvider,
  type RuntimeExtension,
  useRecordChanges,
} from '../src/index.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** The `en` catalog at first; `i18n.changeLanguage('ar-XB')` loads the test language. */
export const i18n = await initI18n({
  fetcher: async (url) => ({
    ok: true,
    json: async () => JSON.parse(readFileSync(`packages/i18n${url}`, 'utf8')) as unknown,
  }),
});

// ---------- the record types of the template ----------

interface TemplateObject {
  id: string;
  kind: string;
  key: string;
  body: Record<string, unknown> & { typeId?: string; order?: number; labelFieldId?: string };
}

const TEMPLATE = 'templates/crm/objects';
const objects: readonly TemplateObject[] = readdirSync(TEMPLATE)
  .filter((file) => file.endsWith('.json'))
  .flatMap((file) => {
    const read = JSON.parse(readFileSync(`${TEMPLATE}/${file}`, 'utf8')) as {
      objects?: TemplateObject[];
    };
    return read.objects ?? [];
  });
const templateTypes = objects.filter((o) => o.kind === 'record_type');
const fieldsOf = (typeId: string) =>
  objects
    .filter((o) => o.kind === 'field' && o.body.typeId === typeId)
    .sort((a, b) => (a.body.order ?? 0) - (b.body.order ?? 0) || (a.id < b.id ? -1 : 1));

function templateType(typeKey: string): TemplateObject {
  const found = templateTypes.find((t) => t.key === typeKey);
  if (!found) throw new Error(`templates/crm has no record type "${typeKey}"`);
  return found;
}

/** The id of a record type of the template, for settings, rows and conditions. */
export const typeIdOf = (typeKey: string): string => templateType(typeKey).id;

/** The id of a field of the template; throws for a key the template does not have. */
export function fieldIdOf(typeKey: string, fieldKey: string): string {
  const found = fieldsOf(typeIdOf(typeKey)).find((f) => f.key === fieldKey);
  if (!found) throw new Error(`templates/crm has no field "${typeKey}.${fieldKey}"`);
  return found.id;
}

const ACTIONS = ['read', 'create', 'update', 'delete'] as const;

/** What one member gets of one type: `false` hides it; else its hidden fields and its rights. */
export type TypeAccess =
  | false
  | (Partial<Record<(typeof ACTIONS)[number] | 'export', ResolvedAccess>> & {
      /** Field keys the member may not see. */
      hide?: readonly string[];
      /** Field keys the member may not change. */
      readonly?: readonly string[];
    });
export type Access = Readonly<Record<string, TypeAccess>>;

/**
 * The record types of the template as `resolveConfig` would give them: every type and field
 * visible and every action allowed, unless `access` (by type key) says otherwise.
 */
export function templateRecordTypes(access: Access = {}): ResolvedRecordType[] {
  // A misspelt key would hide nothing and let a test pass for the wrong reason.
  for (const [typeKey, rights] of Object.entries(access)) {
    templateType(typeKey);
    if (rights === false) continue;
    for (const key of [...(rights.hide ?? []), ...(rights.readonly ?? [])]) {
      fieldIdOf(typeKey, key);
    }
  }
  return templateTypes.flatMap((type) => {
    const rights = access[type.key] ?? {};
    if (rights === false) return [];
    const hidden = new Set(rights.hide);
    const readonly = new Set(rights.readonly);
    const fields = fieldsOf(type.id)
      .filter((f) => !hidden.has(f.key))
      .map((f) => ({ ...f.body, id: f.id, key: f.key, readonly: readonly.has(f.key) }));
    const { labelFieldId, ...body } = type.body;
    const allowed: Record<string, ResolvedAccess> = {};
    for (const action of ACTIONS) allowed[action] = rights[action] ?? { allow: true };
    // As `resolveConfig`: a type the member may do nothing with is not there.
    if (!ACTIONS.some((action) => allowed[action]?.allow)) return [];
    if (rights.export) allowed.export = rights.export;
    return [
      {
        ...body,
        ...(fields.some((f) => f.id === labelFieldId) ? { labelFieldId } : {}),
        id: type.id,
        key: type.key,
        fields,
        access: allowed,
      } as unknown as ResolvedRecordType,
    ];
  });
}

// ---------- the open page ----------

interface Page {
  pageScope: PageScope;
  runner: ReturnType<typeof createActionRunner>;
}
const PageContext = createContext<Page | null>(null);

const extension: RuntimeExtension = {
  usePageScope() {
    const page = useContext(PageContext);
    if (!page) throw new Error('usePageScope must be used inside an open page');
    return page.pageScope;
  },
  useScope() {
    return useContext(PageContext)?.pageScope.scope ?? null;
  },
  useAction(changes) {
    const page = useContext(PageContext);
    return (
      page?.runner ?? {
        ...changes,
        run: async (action) => console.warn('action ignored: no page is open', action),
      }
    );
  },
};

// ---------- the mount ----------

export interface MountBlockOptions {
  type: string;
  settings: Readonly<Record<string, unknown>>;
  /** What is drawn in the block's named slots. */
  slots?: Readonly<Record<string, ReactNode>>;
  api: RuntimeApi;
  /** The tenant's feature keys: they replace those `api.me.get` answers. */
  features: readonly string[];
  access?: Access;
  /** The page's variables as they start; a block can set only these, as on a page. */
  vars?: Readonly<Record<string, ScopeValue>>;
  /** The node's actions by event, run as a page runs them. */
  on?: BlockNode['on'];
  /** The query client of an earlier mount, for what is kept in memory beside its cache. */
  client?: QueryClient;
}

export interface MountedBlock {
  host: HTMLElement;
  client: QueryClient;
  recordTypes: readonly ResolvedRecordType[];
  /** Every event the block fired, oldest first, with or without an action in `on`. */
  events: { event: string; payload: EventPayload }[];
  /** Every `openPage`, `openDrawer` and `openModal` an action asked for. */
  opened: { do: string; pageId: string; params: Record<string, ScopeValue> }[];
  /** The page's variables now. */
  vars(): Readonly<Record<string, ScopeValue>>;
  /** Sets variables of the page, as another block of it would; throws for one not in `vars`. */
  setVars(values: Readonly<Record<string, ScopeValue>>): Promise<void>;
  unmount(): Promise<void>;
}

const BLOCK_ID = '0190a2c4-0000-7000-8000-0000000000e1';

/** Lets what is due now happen: a timer tick, and what React then commits. */
const settle = () =>
  act(async () => {
    if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(1);
    else await new Promise((resolve) => setTimeout(resolve, 0));
  });

export async function mountBlock({
  type,
  settings,
  slots,
  api: given,
  features,
  access,
  vars: initial = {},
  on,
  client: kept,
}: MountBlockOptions): Promise<MountedBlock> {
  const registry = createRegistry();
  registerStandardBlocks(registry);
  const def = registry.get(type);
  const node = {
    id: BLOCK_ID,
    type,
    v: def?.version ?? 1,
    settings,
    ...(on ? { on } : {}),
  } as BlockNode;
  // Without the feature `BlockBoundary` draws nothing and loads no chunk.
  if (def && features.includes(def.feature)) await loadBlock(def);

  const api = {
    ...given,
    me: { get: async () => ({ ...(await given.me.get()), features: [...features] }) },
  } as unknown as RuntimeApi;
  const recordTypes = templateRecordTypes(access);
  const client = kept ?? createRuntimeQueryClient();
  const events: MountedBlock['events'] = [];
  const opened: MountedBlock['opened'] = [];
  // As `OpenPageProvider`: an undeclared variable is ignored, an equal value draws nothing anew.
  const setVariable = (name: string, value: ScopeValue) => {
    if (!Object.hasOwn(initial, name)) {
      console.warn(`setVariable ignored: mountBlock was given no variable "${name}"`);
      return;
    }
    assign?.({ [name]: value });
  };
  let vars: Readonly<Record<string, ScopeValue>> = initial;
  let assign: ((values: Readonly<Record<string, ScopeValue>>) => void) | undefined;

  function OpenPage() {
    const [state, setState] = useState(initial);
    vars = state;
    assign = (values) =>
      setState((before) =>
        Object.entries(values).every(([name, value]) => Object.is(before[name], value))
          ? before
          : { ...before, ...values },
      );
    const me = useQuery({ queryKey: ME_KEY, queryFn: () => api.me.get() });
    const userId = me.data?.user.id ?? null;
    const changes = useRecordChanges();
    const scope = useMemo<Scope>(
      () => ({ user: { id: userId }, now: new Date().toISOString(), page: {}, vars: state }),
      [userId, state],
    );
    const pageScope = useMemo<PageScope>(
      () => ({
        pageId: 'page',
        scope,
        recordTypes,
        setVariable,
      }),
      [scope],
    );
    const runner = useMemo(() => {
      const open = (kind: string) => (pageId: string, params: Record<string, ScopeValue>) =>
        void opened.push({ do: kind, pageId, params });
      return createActionRunner({
        scope: () => ({ ...scope, now: new Date().toISOString() }),
        openPage: open('openPage'),
        openDrawer: open('openDrawer'),
        openModal: open('openModal'),
        setVariable,
        changes,
        currentVersion: async (typeId, id) => {
          const row = await api.records.get({ typeId, id });
          if (!row) throw new Error(`record ${id} was not found`);
          return row.version;
        },
        runWorkflow: async () => {
          throw new Error('mountBlock starts no workflow');
        },
      });
    }, [scope, changes]);
    const page = useMemo(() => ({ pageScope, runner }), [pageScope, runner]);
    const emit = (event: string, payload: EventPayload = {}) => {
      events.push({ event, payload });
      const action = node.on?.[event];
      if (!action) return;
      runner.run(action, payload).catch((error: unknown) => {
        console.warn(`the action of "${event}" failed`, error);
      });
    };
    return (
      <PageContext.Provider value={page}>
        <BlockBoundary registry={registry} node={node} emit={emit} slots={slots} />
      </PageContext.Provider>
    );
  }

  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const unmount = async () => {
    await act(async () => root.unmount());
    host.remove();
  };
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <RuntimeDataProvider api={api} queryClient={client} extension={extension}>
          <OpenPage />
        </RuntimeDataProvider>
      </I18nextProvider>,
    );
  });
  // Until `me` has answered (the page is drawn) and nothing still waits for a chunk.
  const ready = () => assign !== undefined && !host.querySelector('[data-slot="block-loading"]');
  for (let i = 0; i < 200 && !ready(); i++) await settle();
  if (!ready()) {
    await unmount();
    throw new Error(`mountBlock: "${type}" was not drawn; did api.me.get answer?`);
  }
  // The block's own first reads.
  await settle();

  return {
    host,
    client,
    recordTypes,
    events,
    opened,
    vars: () => vars,
    async setVars(values) {
      for (const name of Object.keys(values)) {
        if (!Object.hasOwn(initial, name)) {
          throw new Error(`mountBlock was given no variable "${name}" in vars`);
        }
      }
      await act(async () => assign?.(values));
      await settle();
    },
    unmount,
  };
}
