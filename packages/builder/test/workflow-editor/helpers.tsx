// A workspace with record types, a role and one workflow of each trigger kind, in a draft kept in
// memory that applies the operations with the real `applyOps`, and the ways a person acts on the
// section "Workflows".
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import {
  applyOps,
  type ConfigDoc,
  type ConfigLayer,
  type DraftOp,
  effectiveConfig,
  type Grants,
  type LiveObject,
  type WorkflowBody,
} from '@erp/config';
import { act } from 'react';
import { expect, vi } from 'vitest';
import {
  allGrants,
  Builder,
  type BuilderApi,
  type DraftSource,
  type DraftState,
} from '../../src/index.tsx';
import type { DraftIssue } from '../../src/source.ts';
import { type Mounted, mount } from '../forms/helpers.tsx';
// The section loads the rest lazily; loaded here, the first test does not wait for its transform.
import '../../src/workflow-editor/Workflows.tsx';

export const id = (n: number) => `0190f300-0000-7000-8000-${String(n).padStart(12, '0')}`;
export const TEMPLATE = id(9);
export const DEAL = id(10);
export const TITLE = id(11);
export const STAGE = id(12);
export const SALES = id(41);
export const ON_DEAL = id(51);
export const EVERY_MONDAY = id(52);
export const ON_BUTTON = id(53);
export const ON_CALL = id(54);
export const STEP = id(61);
export const STEP_2 = id(62);

export const ALL_FEATURES = [
  'core',
  'builder',
  'workflows.core',
  'workflows.schedule',
  'workflows.incoming',
  'workflows.approvals',
];

const text = (en: string) => ({ en });

export const flow = (
  name: string,
  trigger: WorkflowBody['trigger'],
  more: Partial<WorkflowBody> = {},
): WorkflowBody => ({
  name: text(name),
  enabled: false,
  trigger,
  runAs: { kind: 'role', roleId: SALES },
  steps: [],
  ...more,
});

export const FOUR: { id: string; key: string; body: WorkflowBody }[] = [
  {
    id: ON_DEAL,
    key: 'a_deal',
    body: flow(
      'Tell sales',
      { kind: 'record', typeId: DEAL, on: ['updated'], fields: [STAGE] },
      {
        enabled: true,
        start: STEP,
        steps: [
          { id: STEP, type: 'wait', hours: 1, next: STEP_2 },
          { id: STEP_2, type: 'wait', hours: 2 },
        ],
      },
    ),
  },
  {
    id: EVERY_MONDAY,
    key: 'b_monday',
    body: flow('Weekly summary', {
      kind: 'schedule',
      every: 'week',
      weekday: 1,
      hour: 8,
      minute: 0,
      timeZone: 'Europe/Stockholm',
    }),
  },
  { id: ON_BUTTON, key: 'c_button', body: flow('Check deal', { kind: 'button', typeId: DEAL }) },
  { id: ON_CALL, key: 'd_call', body: flow('From the web', { kind: 'webhook', inputs: [] }) },
];

function layerOf(workflows: typeof FOUR): ConfigLayer {
  return {
    templateId: TEMPLATE,
    version: 1,
    doc: {
      schemaVersion: 1,
      objects: [
        {
          id: DEAL,
          kind: 'record_type',
          key: 'deal',
          rev: 1,
          body: {
            name: text('Deal'),
            pluralName: text('Deals'),
            storage: 'json',
            labelFieldId: TITLE,
          },
        },
        {
          id: TITLE,
          kind: 'field',
          key: 'title',
          rev: 1,
          body: { typeId: DEAL, type: 'text', name: text('Title'), order: 10, required: true },
        },
        {
          id: STAGE,
          kind: 'field',
          key: 'stage',
          rev: 1,
          body: { typeId: DEAL, type: 'text', name: text('Stage'), order: 20 },
        },
        {
          id: SALES,
          kind: 'role',
          key: 'sales',
          rev: 1,
          body: { name: text('Sales'), grants: {}, rules: {} },
        },
        ...workflows.map((w) => ({ ...w, kind: 'workflow' as const, rev: 1 })),
      ],
    } satisfies ConfigDoc,
  };
}

export interface SourceOptions {
  workflows?: typeof FOUR;
  issues?: DraftIssue[];
  grants?: Grants;
}

export function memorySource({
  workflows = FOUR,
  issues = [],
  grants = allGrants(),
}: SourceOptions = {}) {
  const layer = layerOf(workflows);
  let state: DraftState = {
    open: false,
    baseVersion: 1,
    rev: 0,
    doc: { schemaVersion: 1, objects: [] },
    layers: [layer],
    issues,
    grants,
  };
  const calls: DraftOp[][] = [];
  /** `refuse`: what the next changes and publishes throw. */
  const source: DraftSource & {
    calls: DraftOp[][];
    refuse: unknown;
    live(): LiveObject<'workflow'>[];
  } = {
    calls,
    refuse: null,
    live: () =>
      effectiveConfig({ layers: [layer], doc: state.doc }).objects.filter(
        (o): o is LiveObject<'workflow'> => o.kind === 'workflow',
      ),
    load: vi.fn(async () => structuredClone(state)),
    async apply(now, ops) {
      if (source.refuse !== null) throw source.refuse;
      expect(now.rev).toBe(state.rev);
      calls.push(ops);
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
    discard: vi.fn(async () => structuredClone(state)),
    publish: vi.fn(async () => {
      if (source.refuse !== null) throw source.refuse;
    }),
  };
  return source;
}
export type Source = ReturnType<typeof memorySource>;

const registry = createRegistry();
registerStandardBlocks(registry);

export const settle = (ms = 20) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });

export function setWidth(width: number): void {
  (
    window as unknown as { happyDOM: { setViewport(v: { width: number }): void } }
  ).happyDOM.setViewport({ width });
  window.dispatchEvent(new Event('resize'));
}

export interface OpenOptions {
  source?: Source;
  features?: string[];
  stage?: 'ok' | 'restricted';
}

/** The builder with the section "Workflows" open. */
export async function openWorkflows({
  source = memorySource(),
  features = ALL_FEATURES,
  stage = 'ok',
}: OpenOptions = {}) {
  const view: Mounted = mount();
  const api = { me: { get: vi.fn(async () => ({ features, stage })) }, builder: {} };
  await view.render(
    <Builder api={api as unknown as BuilderApi} registry={registry} source={source} />,
  );
  await settle();
  const tab = [...view.host.querySelectorAll<HTMLElement>('nav button')].find(
    (b) => b.textContent === 'Workflows',
  );
  if (!tab) throw new Error('no section Workflows');
  await act(async () => tab.click());
  // The section loads when it is first opened.
  await act(async () => {
    await vi.waitFor(
      () => expect(view.host.querySelector('[data-slot="workflows"]')).toBeTruthy(),
      {
        timeout: 10_000,
      },
    );
  });
  await settle();
  return { view, host: view.host, source };
}

export const rowsOf = (host: ParentNode) => [
  ...host.querySelectorAll<HTMLElement>('[data-slot="workflow-row"]'),
];
export const rowOf = (host: ParentNode, key: string) => {
  const row = host.querySelector<HTMLElement>(`[data-workflow-key="${key}"]`);
  if (!row) throw new Error(`no row ${key}`);
  return row;
};

export const focused = () => document.activeElement as HTMLElement;

/**
 * A key on an element, with what a browser then does by itself: Enter or Space presses a button,
 * Space checks a radio button.
 */
export async function press(el: HTMLElement | null | undefined, key: string): Promise<void> {
  if (!el) throw new Error('press: no element');
  await act(async () => {
    el.focus();
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    el.dispatchEvent(event);
    const native =
      (el instanceof HTMLButtonElement && (key === 'Enter' || key === ' ')) ||
      (el instanceof HTMLInputElement && el.type === 'radio' && key === ' ');
    if (native && !event.defaultPrevented) el.click();
  });
  await settle();
}

export const button = (name: string, root: ParentNode = document.body) => {
  const found = [...root.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => b.textContent === name,
  );
  if (!found) throw new Error(`no button "${name}"`);
  return found;
};

/** Opens a row's menu with the keyboard and answers its items by their text. */
export async function openMenu(host: ParentNode, key: string) {
  await press(rowOf(host, key).querySelector<HTMLElement>('[data-slot="workflow-menu"]'), 'Enter');
  const items = [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')];
  return (name: string) => {
    const item = items.find((i) => i.textContent === name);
    if (!item) throw new Error(`no menu item "${name}"`);
    return item;
  };
}

export const dialog = () => document.body.querySelector<HTMLElement>('[role="dialog"]');
