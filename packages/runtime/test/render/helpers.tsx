import { readFileSync } from 'node:fs';
import {
  type BlockDefinition,
  type BlockProps,
  type BlockRegistry,
  createRegistry,
  type EventPayload,
  usePageScope,
} from '@erp/blocks';
import type {
  BlockNode,
  PageParam,
  PageVariable,
  ResolvedConfig,
  ResolvedNavItem,
  ResolvedPage,
} from '@erp/config';
import { I18nextProvider, initI18n } from '@erp/i18n';
import type { QueryClient } from '@tanstack/react-query';
import { act, type ReactNode, useCallback, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { vi } from 'vitest';
import { z } from 'zod';
import { AppRuntime, type PersonalLayer, type RuntimeApi } from '../../src/index.ts';
import { fakeApi } from '../data/helpers.tsx';

export { fakeApi };

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as unknown;
export const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });

// ---------- test blocks ----------

const stackSettings = z.object({ testId: z.string() });
/** A container: its children in a `div`. */
const stackBlock: BlockDefinition<z.infer<typeof stackSettings>> = {
  type: 'stack',
  version: 1,
  feature: 'core',
  settings: stackSettings,
  migrate: (s) => stackSettings.parse(s),
  slots: 'children',
  component: async () => ({
    default: ({ settings, children }: BlockProps<z.infer<typeof stackSettings>>) => (
      <div data-testid={settings.testId}>{children}</div>
    ),
  }),
};

const columnsSettings = z.object({});
/** Two named slots. */
const columnsBlock: BlockDefinition<z.infer<typeof columnsSettings>> = {
  type: 'columns',
  version: 1,
  feature: 'core',
  settings: columnsSettings,
  migrate: (s) => columnsSettings.parse(s),
  slots: ['start', 'end'],
  component: async () => ({
    default: ({ slots }: BlockProps<z.infer<typeof columnsSettings>>) => (
      <div>
        <section data-testid="slot-start">{slots?.start}</section>
        <section data-testid="slot-end">{slots?.end}</section>
      </div>
    ),
  }),
};

const buttonSettings = z.object({
  label: z.string(),
  payload: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
});
/** A button that fires `press` with the payload of its settings. */
const buttonBlock: BlockDefinition<z.infer<typeof buttonSettings>> = {
  type: 'button',
  version: 1,
  feature: 'core',
  settings: buttonSettings,
  migrate: (s) => buttonSettings.parse(s),
  events: ['press'],
  component: async () => ({
    default: ({ settings, emit }: BlockProps<z.infer<typeof buttonSettings>>) => (
      <button type="button" onClick={() => emit('press', (settings.payload ?? {}) as EventPayload)}>
        {settings.label}
      </button>
    ),
  }),
};

const textSettings = z.object({ text: z.string() });
/** Plain text. */
const textBlock: BlockDefinition<z.infer<typeof textSettings>> = {
  type: 'text',
  version: 1,
  feature: 'core',
  settings: textSettings,
  migrate: (s) => textSettings.parse(s),
  component: async () => ({
    default: ({ settings, id }: BlockProps<z.infer<typeof textSettings>>) => (
      <p data-testid={`text-${id}`}>{settings.text}</p>
    ),
  }),
};

/** Shows the page scope the block sees: page id, parameters and variables. */
const scopeBlock: BlockDefinition<Record<string, never>> = {
  type: 'scope',
  version: 1,
  feature: 'core',
  settings: z.object({}).strict() as unknown as z.ZodType<Record<string, never>>,
  migrate: () => ({}),
  component: async () => ({
    default: ({ id }: BlockProps<Record<string, never>>) => {
      const { pageId, scope } = usePageScope();
      return (
        <output data-testid={`scope-${id}`}>
          {JSON.stringify({ pageId, page: scope.page, vars: scope.vars, user: scope.user })}
        </output>
      );
    },
  }),
};

export function testRegistry(): BlockRegistry {
  const registry = createRegistry();
  for (const def of [stackBlock, columnsBlock, buttonBlock, textBlock, scopeBlock]) {
    registry.register(def);
  }
  return registry;
}

// ---------- configuration ----------

let counter = 0;
/** A block node with a fresh id unless one is given. */
export function node(
  type: string,
  settings: Record<string, unknown> = {},
  more: Partial<BlockNode> = {},
): BlockNode {
  counter += 1;
  return { id: `n${counter}`, type, v: 1, settings: settings as BlockNode['settings'], ...more };
}

export function page(
  id: string,
  title: string,
  root: BlockNode,
  more: { params?: PageParam[]; vars?: PageVariable[] } = {},
): ResolvedPage {
  return {
    id,
    key: id,
    title: { en: title },
    params: more.params ?? [],
    vars: more.vars ?? [],
    root,
  };
}

export function nav(
  id: string,
  label: string,
  pageId?: string,
  children: ResolvedNavItem[] = [],
): ResolvedNavItem {
  return { id, key: id, label: { en: label }, ...(pageId ? { pageId } : {}), children };
}

export function config(pages: ResolvedPage[], navigation: ResolvedNavItem[]): ResolvedConfig {
  return {
    recordTypes: [],
    navigation,
    pages,
    roles: [],
    heldRoleIds: [],
    grants: {} as ResolvedConfig['grants'],
  };
}

// ---------- mounting ----------

export interface MountedApp {
  host: HTMLElement;
  /** Every address the runtime went to. */
  navigate: ReturnType<typeof vi.fn<(href: string) => void>>;
  /** The address the app shows now. */
  href(): string;
  /** Changes the address from outside (the user's back button, a typed URL). */
  go(href: string): Promise<void>;
  /** Gives the app what the user has made for themselves by now. */
  arrange(personal: PersonalLayer): Promise<void>;
  /** Another configuration while the app is open, as after a publish. */
  configure(next: ResolvedConfig): Promise<void>;
  unmount(): Promise<void>;
}

/** Lets lazy chunks, queries and suspended trees settle. */
export async function settle(): Promise<void> {
  for (let i = 0; i < 8; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

export async function mountApp(
  cfg: ResolvedConfig,
  href: string,
  options: {
    api?: RuntimeApi;
    children?: ReactNode;
    registry?: BlockRegistry;
    /** What the user made of the app for themselves. */
    personal?: PersonalLayer;
    queryClient?: QueryClient;
    /** Draws something around the whole runtime, its drawer and window included. */
    around?: (app: ReactNode) => ReactNode;
  } = {},
): Promise<MountedApp> {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const api = options.api ?? fakeApi().api;
  const registry = options.registry ?? testRegistry();
  const navigate = vi.fn<(href: string) => void>();
  let current = href;
  let setHref: (href: string) => void = () => {};
  let setPersonal: (personal: PersonalLayer) => void = () => {};

  let setConfig: (next: ResolvedConfig) => void = () => {};
  function Harness() {
    const [shown, setShown] = useState(cfg);
    setConfig = setShown;
    const [location, setLocation] = useState(href);
    const [personal, setLayer] = useState(options.personal);
    setHref = setLocation;
    setPersonal = setLayer;
    current = location;
    const go = useCallback((to: string) => {
      navigate(to);
      setLocation(to);
    }, []);
    const app = (
      <AppRuntime
        config={shown}
        registry={registry}
        api={api}
        location={location}
        navigate={go}
        fallback={<p>loading</p>}
        {...(personal ? { personal } : {})}
        {...(options.queryClient ? { queryClient: options.queryClient } : {})}
      >
        {options.children}
      </AppRuntime>
    );
    return <I18nextProvider i18n={i18n}>{options.around?.(app) ?? app}</I18nextProvider>;
  }

  await act(async () => {
    root.render(<Harness />);
  });
  await settle();
  return {
    host,
    navigate,
    href: () => current,
    async go(to) {
      await act(async () => setHref(to));
      await settle();
    },
    async arrange(to) {
      await act(async () => setPersonal(to));
      await settle();
    },
    async configure(next) {
      await act(async () => setConfig(next));
      await settle();
    },
    async unmount() {
      await act(async () => root.unmount());
      host.remove();
    },
  };
}

/** Clicks an element and lets what follows settle. */
export async function click(el: Element | null | undefined): Promise<void> {
  if (!el) throw new Error('nothing to click');
  await act(async () => {
    (el as HTMLElement).click();
  });
  await settle();
}

export function button(label: string): HTMLButtonElement | undefined {
  return [...document.querySelectorAll('button')].find((b) => b.textContent === label);
}

export function scopeOf(id: string): {
  pageId: string;
  page: Record<string, unknown>;
  vars: Record<string, unknown>;
  user: { id: string | null };
} {
  const el = document.querySelector(`[data-testid="scope-${id}"]`);
  if (!el?.textContent) throw new Error(`no scope block ${id}`);
  return JSON.parse(el.textContent);
}

export const h1 = () => document.querySelector('h1')?.textContent ?? null;
