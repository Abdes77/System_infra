// The theme section on a memory source (see ../schema-editor/helpers.tsx): a source that applies
// the operations with the real `applyOps`, optionally over a template that carries a theme.
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import {
  applyOps,
  type ConfigDoc,
  type ConfigLayer,
  type DraftOp,
  effectiveConfig,
  type Grants,
  type LiveObject,
  type ThemeBody,
} from '@erp/config';
import { act } from 'react';
import { vi } from 'vitest';
import {
  allGrants,
  Builder,
  type BuilderApi,
  type DraftSource,
  type DraftState,
  type ImageTools,
} from '../../src/index.tsx';
import { mount } from '../forms/helpers.tsx';
import { layer as baseLayer, id, settle } from '../schema-editor/helpers.tsx';

export { settle };
export const TEMPLATE_THEME = id(60);
export const FILE = (n: number) => `0190f300-0000-7000-8000-0000000f${String(n).padStart(4, '0')}`;

const registry = createRegistry();
registerStandardBlocks(registry);

/** A draft in memory; `theme`: a theme the template layer carries. */
export function themeSource(
  options: { grants?: Grants; theme?: ThemeBody; refuse?: boolean } = {},
) {
  const layer: ConfigLayer = options.theme
    ? {
        ...baseLayer,
        doc: {
          ...(baseLayer.doc as ConfigDoc),
          objects: [
            ...(baseLayer.doc as ConfigDoc).objects,
            { id: TEMPLATE_THEME, kind: 'theme', key: 'theme', rev: 1, body: options.theme },
          ],
        } as ConfigDoc,
      }
    : baseLayer;
  let state: DraftState = {
    open: false,
    baseVersion: 1,
    rev: 0,
    doc: { schemaVersion: 1, objects: [] },
    layers: [layer],
    issues: [],
    grants: options.grants ?? allGrants(),
  };
  const calls: DraftOp[][] = [];
  const source: DraftSource & { calls: DraftOp[][]; state(): DraftState; refuse: boolean } = {
    calls,
    refuse: options.refuse ?? false,
    state: () => state,
    load: vi.fn(async () => structuredClone(state)),
    async apply(now, ops) {
      if (now.rev !== state.rev) throw new Error('stale rev');
      if (source.refuse) throw new Error('refused');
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
    discard: vi.fn(async () => {
      state = { ...state, open: false, rev: state.rev + 1, doc: { schemaVersion: 1, objects: [] } };
      return structuredClone(state);
    }),
    publish: vi.fn(async () => undefined),
  };
  return Object.assign(source, {
    live: (): LiveObject[] => effectiveConfig({ layers: [layer], doc: state.doc }).objects,
  });
}

/** An image tool that never touches the browser: the size of every file is `size`. */
export function fakeTools(size: { width: number; height: number }): ImageTools & {
  render: ReturnType<typeof vi.fn>;
} {
  return {
    read: vi.fn(async () => new Uint8Array([1, 2, 3])),
    measure: vi.fn(async () => size),
    render: vi.fn(async (_file: File, side: number) => new Uint8Array([side % 256, 9])),
  };
}

export const fileOf = (name: string, type: string, size = 100): File => {
  const file = new File([new Uint8Array(Math.min(size, 16))], name, { type });
  Object.defineProperty(file, 'size', { value: size });
  return file;
};

/** Opens the builder on the theme section. */
export async function openTheme(
  options: {
    source?: ReturnType<typeof themeSource>;
    features?: string[];
    tools?: ImageTools;
    upload?: ReturnType<typeof vi.fn>;
    section?: boolean;
  } = {},
) {
  const source = options.source ?? themeSource();
  const upload =
    options.upload ??
    vi.fn(async ({ purpose }: { purpose: string }) => ({
      fileId: FILE(
        purpose === 'logo' ? 1 : purpose === 'icon192' ? 2 : purpose === 'icon512' ? 3 : 4,
      ),
    }));
  const view = mount();
  const api = {
    me: {
      get: vi.fn(async () => ({
        features: options.features ?? ['core', 'builder', 'builder.theme'],
      })),
    },
    builder: { themeUpload: upload },
  };
  const { ThemeEditor } = await import('../../src/index.tsx');
  const { defaultSections } = await import('../../src/index.tsx');
  const sections = options.tools
    ? defaultSections.map((s) =>
        s.key === 'theme'
          ? { ...s, Component: () => <ThemeEditor tools={options.tools as ImageTools} /> }
          : s,
      )
    : defaultSections;
  await view.render(
    <Builder
      api={api as unknown as BuilderApi}
      registry={registry}
      source={source}
      sections={sections}
    />,
  );
  await settle();
  const tab = [...view.host.querySelectorAll('nav button')].find((b) => b.textContent === 'Theme');
  if (tab && options.section !== false) {
    await act(async () => (tab as HTMLElement).click());
    await settle();
  }
  return { view, host: view.host, source, upload };
}

/** Chooses a file in a file input the way a person does. */
export async function chooseFile(input: HTMLInputElement | null, file: File): Promise<void> {
  if (!input) throw new Error('chooseFile: no input');
  await act(async () => {
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await settle(30);
}

export const sectionTabs = (host: ParentNode): string[] =>
  [...host.querySelectorAll('nav[aria-label="Sections"] button')].map((b) => b.textContent ?? '');
