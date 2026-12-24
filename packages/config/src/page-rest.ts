// What is left of the pages of one user (configuration.md §5.6 at its end, step TUI10S06b): an
// action that leads to a page the user does not get goes, a button that was only that way goes with
// it, and a page that lost a block and keeps nothing to see goes too. `resolveConfig` calls
// `closePages` once, on the pages §5.6 and §5.9 left. `@erp/config` cannot import the blocks, so it
// holds here which types are layout or only a way; `packages/blocks/test/page-rest.test.ts` proves
// both tables against the registered blocks.
import type { ActionKind, BlockNode, ResolvedPage } from './contract.ts';

/** When a block type is only layout. */
export interface LayoutBlock {
  /** The member of `settings` with the block's own text: with a word in any language it is content. */
  readonly unlessWordsIn?: string;
}

/**
 * The block types that show nothing of their own: without a content block beside or under them a
 * page has nothing to see. There is no stack block: a `text` is the root of a page of several
 * blocks. Every other type is content, an unknown one too, since the browser draws a placeholder.
 */
export const LAYOUT_BLOCKS: Readonly<Record<string, LayoutBlock>> = {
  tabs: {},
  text: { unlessWordsIn: 'text' },
};

/** The block types that are nothing but the way one event leads, with that event. */
export const ONE_WAY_BLOCKS: Readonly<Record<string, string>> = { button: 'click' };

/** The actions whose `pageId` names the page they lead to. */
const TO_A_PAGE: ReadonlySet<string> = new Set<ActionKind>(['openPage', 'openDrawer', 'openModal']);

/** A character that is not white space, a control character or an invisible format character. */
const VISIBLE = /[^\s\p{Z}\p{Cc}\p{Cf}]/u;

/** Whether a setting is or holds, at any depth, a text with something to read. */
function holdsWords(setting: unknown): boolean {
  const stack = [setting];
  while (stack.length > 0) {
    const value = stack.pop();
    if (typeof value === 'string' && VISIBLE.test(value)) return true;
    if (typeof value === 'object' && value !== null) {
      for (const member of Object.values(value)) stack.push(member);
    }
  }
  return false;
}

/** Whether a block is only layout; never for a type named like a member of `Object`. */
export function isLayout({ type, settings }: Pick<BlockNode, 'type' | 'settings'>): boolean {
  if (!Object.hasOwn(LAYOUT_BLOCKS, type)) return false;
  const words = LAYOUT_BLOCKS[type]?.unlessWordsIn;
  return words === undefined || !holdsWords(settings[words]);
}

const isOneWay = (type: string, event: string): boolean =>
  Object.hasOwn(ONE_WAY_BLOCKS, type) && ONE_WAY_BLOCKS[type] === event;

/** A page and whether a node of it was left out (`trimBlocks`). */
export interface TrimmedPage {
  page: ResolvedPage;
  lost: boolean;
}

/** A page while it is closed: what is still in it. */
interface OpenPage {
  readonly page: ResolvedPage;
  /** Its nodes, a node before those under it. */
  readonly places: Place[];
  lost: boolean;
  /** The nodes still in it that are not layout. */
  content: number;
  left: boolean;
}
/** A node of a page: the stored node is never changed, `result` is what is given for it. */
interface Place {
  readonly node: BlockNode;
  readonly above: Place | undefined;
  children?: Place[];
  slots?: [string, Place[]][];
  gone: boolean;
  /** Something of it or under it went, so it is copied. */
  changed: boolean;
  /** Its events whose action went. */
  readonly closed: Set<string>;
  result: BlockNode;
}

function openPage({ page, lost }: TrimmedPage): OpenPage {
  const placeOf = (node: BlockNode, above?: Place): Place => ({
    node,
    above,
    gone: false,
    changed: false,
    closed: new Set(),
    result: node,
  });
  const places = [placeOf(page.root)];
  let content = 0;
  // `places` grows while it is read, so every node comes after the one it is under.
  for (const place of places) {
    const { node } = place;
    if (!isLayout(node)) content += 1;
    const under = (list: readonly BlockNode[]): Place[] => {
      const below = list.map((n) => placeOf(n, place));
      for (const p of below) places.push(p);
      return below;
    };
    if (node.children !== undefined) place.children = under(node.children);
    if (node.slots !== undefined) {
      place.slots = Object.entries(node.slots).map(([name, list]) => [name, under(list)]);
    }
  }
  return { page, places, lost, content, left: true };
}

/** Takes `place` and everything under it out of `from`. */
function takeOut(from: OpenPage, place: Place): void {
  const stack = [place];
  while (stack.length > 0) {
    const at = stack.pop() as Place;
    if (at.gone) continue;
    at.gone = true;
    if (!isLayout(at.node)) from.content -= 1;
    for (const p of at.children ?? []) stack.push(p);
    for (const [, list] of at.slots ?? []) for (const p of list) stack.push(p);
  }
  if (place.above !== undefined) place.above.changed = true;
  from.lost = true;
}

/** The page without what went: each changed node, and those above it, a copy; else the page itself. */
function rest({ page, places }: OpenPage): ResolvedPage {
  const kept = (list: readonly Place[]) => list.filter((p) => !p.gone).map((p) => p.result);
  // From the last to the first, so what is under a node is made before the node.
  for (let i = places.length - 1; i >= 0; i -= 1) {
    const place = places[i] as Place;
    if (place.gone || !place.changed) continue;
    const copy: BlockNode = { ...place.node };
    if (place.closed.size > 0) {
      const on = Object.entries(copy.on ?? {}).filter(([event]) => !place.closed.has(event));
      if (on.length === 0) delete copy.on;
      else copy.on = Object.fromEntries(on);
    }
    if (place.children !== undefined) copy.children = kept(place.children);
    if (place.slots !== undefined) {
      copy.slots = Object.fromEntries(place.slots.map(([name, list]) => [name, kept(list)]));
    }
    place.result = copy;
    if (place.above !== undefined) place.above.changed = true;
  }
  const root = (places[0] as Place).result;
  return root === page.root ? page : { ...page, root };
}

/**
 * §5.6, at its end: the pages that are left of `pages`, in their order. Until nothing changes:
 * - an action to a page that is not left goes, and the `on` it leaves empty; a one-way block
 *   that loses its event so goes with everything under it, and its page has lost a node;
 * - a page that has lost a node and keeps only layout goes.
 * What was stored empty or without an action stays. Every action is read once and every node taken
 * once, so the work is linear in the nodes, and since taking one thing never saves another, the
 * order of the pages changes nothing. Pure: what changes is copied, an untouched page is the same
 * object.
 */
export function closePages(pages: readonly TrimmedPage[]): ResolvedPage[] {
  const open = pages.map(openPage);
  const ids = new Set(pages.map(({ page }) => page.id));
  const waysTo = new Map<string, { from: OpenPage; place: Place; event: string }[]>();
  /** The ids that name no page that is left, whose ways are still to be closed. */
  const notLeft: string[] = [];
  const dropIfEmpty = (p: OpenPage): void => {
    if (!p.left || !p.lost || p.content > 0) return;
    p.left = false;
    notLeft.push(p.page.id);
  };
  for (const from of open) {
    for (const place of from.places) {
      for (const [event, action] of Object.entries(place.node.on ?? {})) {
        if (!TO_A_PAGE.has(action.do)) continue;
        const { pageId } = action as Extract<typeof action, { pageId: string }>;
        const ways = waysTo.get(pageId);
        if (ways !== undefined) ways.push({ from, place, event });
        else {
          waysTo.set(pageId, [{ from, place, event }]);
          if (!ids.has(pageId)) notLeft.push(pageId);
        }
      }
    }
  }
  for (const p of open) dropIfEmpty(p);
  while (notLeft.length > 0) {
    for (const { from, place, event } of waysTo.get(notLeft.pop() as string) ?? []) {
      if (!from.left || place.gone) continue;
      place.closed.add(event);
      place.changed = true;
      if (!isOneWay(place.node.type, event)) continue;
      takeOut(from, place);
      dropIfEmpty(from);
    }
  }
  return open.filter((p) => p.left).map(rest);
}
