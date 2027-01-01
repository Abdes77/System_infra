// The user's own order and hiding over the role's app, as the runtime draws it (docs/design/part-47.md
// section 6, "Client"; Q47.110). Only what is drawn is laid out here: which pages open, what is
// printed, exported or done reads the configuration and does not know the layer. How a layout is
// read is `applyPersonalNav` and `applyPersonalPage` of `@erp/config` (laying.ts), loaded only for a
// user who has something of their own.
import type { PersonalAnswer } from '@erp/api-contract';
import type { BlockNode, PersonalLayout, ResolvedNavItem, ResolvedPage } from '@erp/config';
import { useEffect, useRef, useState } from 'react';
import type { MenuOptions } from '../nav/menu.ts';
import { useRuntime } from '../render/context.tsx';
import type { OwnPageEntry } from './pages.ts';

/** What of the answer's `personal` is drawn; a part that is not on is empty. */
export type PersonalLayer = Pick<PersonalAnswer, 'layouts' | 'fields' | 'pages'>;

/** What `config.resolved` answers beside the configuration, as far as it matters here. */
interface Answered {
  personal?: PersonalAnswer | undefined;
}

export interface Personal {
  /**
   * The root a page is drawn by: the one way `PageView`, `DrawerHost` and `ModalHost` get what they
   * draw. The same object for the same page and layer.
   */
  personalRoot(page: ResolvedPage): BlockNode;
  /**
   * What `menuOf` takes of the layer: the top level (`own`), the own pages in it (`pages`) and what
   * lies deeper (`laid`). `pages` is there, if empty, whenever the layer draws the menu.
   */
  personalMenu: Pick<MenuOptions, 'own' | 'pages' | 'laid'>;
}

/** Without a layer: the page's own root, and nothing for the menu. */
const NONE: Personal = { personalRoot: (page) => page.root, personalMenu: {} };

/** `make` once for each key, for as long as the key lives. */
function remembered<K extends object, V extends object>(make: (key: K) => V): (key: K) => V {
  const known = new WeakMap<K, V>();
  return (key) => {
    const had = known.get(key);
    if (had) return had;
    const made = make(key);
    known.set(key, made);
    return made;
  };
}

// ---------- which layer ----------

/** The layers made of an answer, by the parts that are on. */
const layersOf = remembered((_personal: PersonalAnswer) => new Map<string, PersonalLayer>());

/**
 * The parts of the answer that are drawn for a user with these `features`; undefined when there is
 * nothing in them. The same object for the same answer and parts, so that who draws a page and who
 * reads it ahead share what was laid. Each part needs its own key in `me` beside the word of the
 * answer, because the two may come from two processes and disagree for a moment (docs/DECISIONS.md,
 * TUP5S05a).
 */
export function personalLayer(
  answer: Answered | undefined,
  features: readonly string[] | undefined,
): PersonalLayer | undefined {
  const personal = answer?.personal;
  if (!personal) return undefined;
  const on = (part: 'layout' | 'fields' | 'pages') =>
    personal.can[part] && features?.includes(`personal.${part}`) === true;
  const layouts = on('layout') ? personal.layouts : {};
  const fields = on('fields') ? personal.fields : [];
  const pages = on('pages') ? personal.pages : [];
  const parts = [Object.keys(layouts).length > 0, fields.length > 0, pages.length > 0];
  if (!parts.includes(true)) return undefined;
  const made = layersOf(personal);
  const layer = made.get(parts.join()) ?? { layouts, fields, pages };
  made.set(parts.join(), layer);
  return layer;
}

// ---------- how it is drawn ----------

/** The target of the menu's layout; the other targets are ids of pages. */
const NAVIGATION = 'navigation';

/** The layout of a target. The key comes from data, so only an own member counts. */
const layoutOf = ({ layouts }: PersonalLayer, target: string): PersonalLayout =>
  (Object.hasOwn(layouts, target) && layouts[target]) || {};

/**
 * The own pages a menu shows that the layer does not draw (`withOwnPages`): those of the answer
 * without the ones its layout of the menu hides. The role's entries are all shown then, those the
 * user hid too; an own page is not, since nobody but the user put it there.
 */
export function ownPagesOf(layer: PersonalLayer | undefined): readonly OwnPageEntry[] {
  if (!layer) return [];
  const hidden = layoutOf(layer, NAVIGATION).root?.hidden ?? [];
  return layer.pages.filter(({ id }) => !hidden.includes(id));
}

function drawingOf(layer: PersonalLayer, code: typeof import('./laying.ts')): Personal {
  const { root, ...deeper } = layoutOf(layer, NAVIGATION);
  return {
    personalRoot: remembered(
      (page: ResolvedPage) => code.applyPersonalPage(page, layoutOf(layer, page.id), layer).root,
    ),
    personalMenu: {
      ...(root ? { own: root } : {}),
      pages: layer.pages,
      // Own pages stand at the top alone, which `menuOf` arranges: none is laid here.
      laid: remembered((items: readonly ResolvedNavItem[]) =>
        code.applyPersonalNav(items, deeper, { ...layer, pages: [] }),
      ),
    },
  };
}

/** `drawingOf` once for each layer; undefined until its code is there. */
let drawings: ((layer: PersonalLayer) => Personal) | undefined;
/** The loading under way: `done` when it ended, `waited` when nobody waits for it any longer. */
let loading: { done: Promise<void>; waited: Promise<void> } | undefined;

/** How long a start waits for the code of the layer before the role's app is drawn without it. */
const CODE_WAIT_MS = 3000;

/** Starts the loading, or joins the one under way; after a failed one the next call tries again. */
function load(): { done: Promise<void>; waited: Promise<void> } {
  if (loading) return loading;
  const done = import('./laying.ts').then(
    (code) => {
      drawings = remembered((layer: PersonalLayer) => drawingOf(layer, code));
    },
    () => {
      loading = undefined;
    },
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, CODE_WAIT_MS);
  });
  const waited = Promise.race([done, late]).then(() => clearTimeout(timer));
  loading = { done, waited };
  return loading;
}

/**
 * Loads the code that lays a layer. Resolves when it is there, when it cannot be loaded or
 * `CODE_WAIT_MS` after its loading began: who comes later (the shell after the loader of its page,
 * the next page) does not wait that long again. Never rejects: without it the role's app is drawn.
 */
export async function loadPersonalCode(): Promise<void> {
  if (!drawings) await load().waited;
}

/** How a layer is drawn, the same object for the same layer; without its code as if there were none. */
export const personalOf = (layer: PersonalLayer): Personal => drawings?.(layer) ?? NONE;

/** Whether the layer changes what is drawn: an order, own fields in the pages, own pages in the menu. */
const isSeen = ({ layouts, fields, pages }: PersonalLayer): boolean =>
  Object.keys(layouts).length > 0 || fields.length > 0 || pages.length > 0;

/**
 * What of `layer` can be drawn now, and whether the first drawing of the app waits for the code, so
 * that it is not shown in the role's order for a moment. An app that is on screen stays there.
 */
export function useDrawnLayer(layer: PersonalLayer | undefined): {
  personal: PersonalLayer | undefined;
  waits: boolean;
} {
  const wanted = layer !== undefined;
  const [tries, setTries] = useState(0);
  const shown = useRef(false);
  const waits = wanted && isSeen(layer) && !drawings && tries === 0 && !shown.current;
  useEffect(() => {
    if (!waits) shown.current = true;
  }, [waits]);
  useEffect(() => {
    if (!wanted || drawings) return;
    let mounted = true;
    const again = () => {
      if (mounted) setTries((n) => n + 1);
    };
    const { done, waited } = load();
    void waited.then(() => {
      again();
      // Slower than the start waits: the app on screen is drawn anew once it is there.
      if (!drawings) void done.then(again);
    });
    return () => {
      mounted = false;
    };
  }, [wanted]);
  return { personal: drawings ? layer : undefined, waits };
}

/** The layer of the running app, for what draws the menu and the pages. */
export function usePersonal(): Personal {
  const { personal } = useRuntime('usePersonal');
  return personal ? personalOf(personal) : NONE;
}

/**
 * The kept answer of `config.resolved` with the layout a change, an undo or a reset answered, for
 * `setQueryData(['config'], ..)`: the app is drawn anew without a request. `target` null: every
 * layout is gone. An answer without the layer, or none, stays what it is.
 *
 * Nothing in the product calls it yet: the editor and the assistant will (track TAS6). Today only
 * the test does.
 */
export function withPersonalLayout<A extends Answered>(
  answer: A | undefined,
  target: string | null,
  layout: PersonalLayout,
): A | undefined {
  if (!answer?.personal) return answer;
  // The server does not tell a layout of which nothing is left, so none is kept here either.
  const left = Object.entries(answer.personal.layouts).filter(([of]) => of !== target);
  if (target !== null && Object.keys(layout).length > 0) left.push([target, layout]);
  const layouts = target === null ? {} : Object.fromEntries(left);
  return { ...answer, personal: { ...answer.personal, layouts } };
}
