// The rows of the card of `screens.share` and of an own page (`personal.pages`): every setting of the
// screen that would be kept, below the place it stands in, with each id by its name. The rows show
// what `checkScreen` makes of the screen for the caller, as the action itself stores it: a screen it
// refuses has no card, so no member the action never keeps, and no word a writer put into an id,
// stands on one. Not shown, for the action keeps neither: the screen's own title. The ids made for
// the blocks name nothing.

import type { TenantContext } from '../middleware/context.ts';
import type { CardRow, CardTools, CardValue } from './rules/index.ts';
import { checkScreen } from './screens.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Members = Record<string, unknown>;
const isMembers = (value: unknown): value is Members =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

interface Node {
  type: string;
  settings: unknown;
  children?: Node[];
  slots?: Record<string, Node[]>;
}

export async function screenRows(
  ctx: TenantContext,
  input: unknown,
  { name, hide }: Pick<CardTools, 'name' | 'hide'>,
): Promise<CardRow[]> {
  const checked = checkScreen(ctx, input);
  if ('issues' in checked) return hide();
  const rows: CardRow[] = [];
  const add = (path: string, value: CardValue) => rows.push({ label: { en: path }, value });

  /** A scalar as it is, an id by its name; `typeId` is the record type the id belongs to. */
  const shown = async (value: unknown, typeId: unknown, isType: boolean): Promise<CardValue> => {
    if (typeof value !== 'string' || !UUID.test(value)) return value as CardValue;
    return isType ? name('type', value) : name('filter', value, { typeId });
  };
  /** The settings below `path`; `typeId` is that of the nearest object that has one. */
  async function settings(value: unknown, path: string, typeId: unknown): Promise<void> {
    if (Array.isArray(value)) {
      if (value.some((each) => typeof each === 'object' && each !== null)) {
        for (const [i, each] of value.entries()) await settings(each, `${path}[${i + 1}]`, typeId);
        return;
      }
      const texts: string[] = [];
      for (const each of value) texts.push(String(await shown(each, typeId, false)));
      add(path, texts);
    } else if (isMembers(value)) {
      const own = value.typeId ?? typeId;
      for (const [key, each] of Object.entries(value)) {
        await settings(each, `${path}.${key}`, own);
      }
    } else {
      add(path, await shown(value, typeId, path.endsWith('.typeId')));
    }
  }
  async function block(node: Node, path: string): Promise<void> {
    add(path, node.type);
    await settings(node.settings, path, undefined);
    for (const [slot, nodes] of [
      ['children', node.children ?? []] as const,
      ...Object.entries(node.slots ?? {}),
    ]) {
      for (const [i, each] of nodes.entries()) await block(each, `${path}.${slot}[${i + 1}]`);
    }
  }
  await block(checked.screen.root as Node, 'screen');
  return rows;
}
