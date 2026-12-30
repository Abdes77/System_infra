// A scripted visual-editing session without a browser: Puck's data is changed the way Puck would
// change it, and each change goes through `saveVisual` into the real draft store, which sends
// `DraftOp`s to a memory source that applies them with the real `applyOps`.
import { type BlockRegistry, createRegistry, registerStandardBlocks } from '@erp/blocks';
import {
  applyOps,
  type ConfigDoc,
  type ConfigLayer,
  type DraftOp,
  effectiveConfig,
  type PageBody,
} from '@erp/config';
import { act } from 'react';
import {
  allGrants,
  type DraftSource,
  type DraftState,
  type DraftStore,
  useDraftStore,
} from '../../src';
import { type PuckData, toPuck } from '../../src/puck/convert.ts';
import { type SaveResult, saveVisual, textWrapper } from '../../src/puck/save.ts';
import { type Mounted, mount } from '../forms/helpers.tsx';

export const PAGE_ID = '0190f200-0000-7000-8000-0000000000a1';
const TEMPLATE = '0190f200-0000-7000-8000-0000000000a9';

export const registry = createRegistry();
registerStandardBlocks(registry);
const standard = registry;

export function memorySource(page: PageBody, more: ConfigDoc['objects'] = []) {
  const layer: ConfigLayer = {
    templateId: TEMPLATE,
    version: 1,
    doc: {
      schemaVersion: 1,
      objects: [{ id: PAGE_ID, kind: 'page', key: 'sample', rev: 1, body: page }, ...more],
    } satisfies ConfigDoc,
  };
  let state: DraftState = {
    open: false,
    baseVersion: 1,
    rev: 0,
    doc: { schemaVersion: 1, objects: [] },
    layers: [layer],
    issues: [],
    grants: allGrants(),
  };
  const calls: DraftOp[][] = [];
  const source: DraftSource & { calls: DraftOp[][]; stored(): PageBody } = {
    calls,
    stored() {
      const { objects } = effectiveConfig({ layers: [layer], doc: state.doc });
      return objects.find((o) => o.id === PAGE_ID)?.body as PageBody;
    },
    load: async () => structuredClone(state),
    async apply(now, ops) {
      if (now.rev !== state.rev) throw new Error('stale rev');
      calls.push(structuredClone(ops));
      const doc = applyOps(
        {
          owner: 'tenant',
          layers: [layer],
          base: { schemaVersion: 1, objects: [] },
          doc: state.doc,
        },
        ops,
      );
      state = { ...state, open: true, rev: state.rev + 1, doc };
      return structuredClone(state);
    },
    discard: async () => structuredClone(state),
    publish: async () => {},
  };
  return source;
}

const settle = (ms = 15) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });

function Probe({ source, out }: { source: DraftSource; out: { store?: DraftStore } }) {
  out.store = useDraftStore(source);
  return null;
}

export interface Session {
  source: ReturnType<typeof memorySource>;
  store(): DraftStore;
  /** Puck's data now. */
  data: PuckData;
  /** The page as the editor last wrote it. */
  last: PageBody;
  /** Changes a copy of Puck's data and saves it, as Puck's onChange does. */
  edit(change: (data: PuckData) => void): Promise<SaveResult>;
  /** Puck's undo: the data of before the last change comes back through onChange. */
  undo(): Promise<SaveResult>;
  settle(): Promise<void>;
  close(): void;
}

export async function openSession(
  page: PageBody,
  registry: BlockRegistry = standard,
): Promise<Session> {
  const source = memorySource(page);
  const out: { store?: DraftStore } = {};
  const view: Mounted = mount();
  await view.render(<Probe source={source} out={out} />);
  await settle();
  const ids = new Map<string, string>();
  const w = textWrapper(registry);
  const wrap = w ? { wrap: w } : {};
  const history: PuckData[] = [];
  const session: Session = {
    source,
    store: () => out.store as DraftStore,
    data: toPuck(page, registry),
    last: page,
    async edit(change) {
      history.push(structuredClone(session.data));
      const next = structuredClone(session.data);
      change(next);
      session.data = next;
      return save();
    },
    async undo() {
      const before = history.pop();
      if (!before) throw new Error('nothing to undo');
      session.data = before;
      return save();
    },
    settle: () => settle(),
    close: () => view.unmount(),
  };
  async function save() {
    const result = await act(async () =>
      saveVisual(session.store(), PAGE_ID, session.last, session.data, {
        registry,
        ids,
        ...wrap,
        settingsDelayMs: 0,
      }),
    );
    if (result.status === 'saved') session.last = result.body;
    await settle();
    return result;
  }
  return session;
}

/**
 * For the end of a file that shows the visual editor: Puck starts a timer of 500 ms when it is
 * shown and never clears it. When the file ends sooner, the timer fires after the test's page is
 * gone, and the whole run is red with every case green.
 */
export const puckTimersOver = () => new Promise<void>((done) => setTimeout(done, 600));
