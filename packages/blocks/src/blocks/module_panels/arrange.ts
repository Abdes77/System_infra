// Which panels the block may show, and in which order. No React here.
import type { RecordPanel } from '../../panels.ts';
import type { ModulePanelsSettings } from './settings.ts';

/**
 * The panels as the settings arrange them: the keys of `order` first, the others after them as
 * they came; `hidden` wins over `order`, and a key without a panel is passed over.
 */
export function arrange(
  panels: readonly RecordPanel[],
  { order = [], hidden = [] }: Pick<ModulePanelsSettings, 'order' | 'hidden'>,
): RecordPanel[] {
  const left = new Map(panels.map((p) => [p.key, p]));
  for (const key of hidden) left.delete(key);
  const first: RecordPanel[] = [];
  for (const key of order) {
    const panel = left.get(key);
    if (!panel) continue;
    first.push(panel);
    left.delete(key);
  }
  return [...first, ...left.values()];
}

/** Whether the panel can only be judged once the class of the unit is known. */
export const needsClass = (panel: RecordPanel): boolean => panel.needs?.class !== undefined;
