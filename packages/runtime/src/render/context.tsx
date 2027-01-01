// The two contexts of the page runtime: the app-wide one (resolved configuration, registry, API,
// address) that `AppRuntime` provides, and the one of each open page (scope, variables, actions)
// that `PageView` and `DrawerHost` provide.
import type { ActionRunner, BlockRegistry, PageScope } from '@erp/blocks';
import type { BlockNode, ResolvedConfig, ResolvedPage } from '@erp/config';
import type { Scope } from '@erp/records/expr';
import { createContext, useContext } from 'react';
import type { RuntimeApi } from '../data/index.ts';
import type { PersonalLayer } from '../personal/usePersonal.ts';
import type { RuntimeLocation } from './location.ts';

export interface RuntimeShared {
  config: ResolvedConfig;
  registry: BlockRegistry;
  api: RuntimeApi;
  location: RuntimeLocation;
  /** Goes to a path with its query string (`/p/<id>?…`). */
  navigate(href: string): void;
  /** The page ids that open (navigation and the actions of opened pages). */
  openable: ReadonlySet<string>;
  /** What the user made of the app for themselves; read by `usePersonal` alone. `config` stays the role's. */
  personal?: PersonalLayer;
  /** The root a page is drawn by, for what reads a page ahead; absent: its own. */
  rootOf?(page: ResolvedPage): BlockNode;
  /**
   * The page drawn here ships with the app: its author is us, not the company. What runs an operation
   * may ask it. Only `StandardPage` sets it, in the tree of its own file; never from a file, the
   * configuration or the address.
   *
   * A person's own arrangement of a page (`personal`) is drawn inside it, because it only reorders,
   * hides and adds own fields. If an arrangement can ever hold an action, `ours` must not reach it.
   */
  ours?: true;
}

export const RuntimeCtx = createContext<RuntimeShared | null>(null);
RuntimeCtx.displayName = 'RuntimeCtx';

export function useRuntime(what = 'this component'): RuntimeShared {
  const ctx = useContext(RuntimeCtx);
  if (!ctx) throw new Error(`${what} must be used inside AppRuntime`);
  return ctx;
}

export interface OpenPage {
  page: ResolvedPage;
  /** True for the page shown in the drawer. */
  drawer: boolean;
  scope: Scope;
  pageScope: PageScope;
  runner: ActionRunner;
}

export const PageCtx = createContext<OpenPage | null>(null);
PageCtx.displayName = 'PageCtx';

export function useOpenPage(what = 'this component'): OpenPage {
  const ctx = useContext(PageCtx);
  if (!ctx) throw new Error(`${what} must be used inside an open page (PageView or DrawerHost)`);
  return ctx;
}
