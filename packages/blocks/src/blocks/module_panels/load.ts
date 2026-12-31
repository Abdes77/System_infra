// Loads the component of a panel, once per panel. A failed load is forgotten, so that a later call
// tries again (`React.lazy` would keep the failure).
import { type ComponentType, isValidElement } from 'react';
import type { PanelRecord, RecordPanel } from '../../panels.ts';

export type PanelComponent = ComponentType<PanelRecord>;

const loaded = new WeakMap<RecordPanel, PanelComponent>();
const pending = new WeakMap<RecordPanel, Promise<PanelComponent>>();

/** How a panel is named in a log: place and key, never anything of the record. */
export const nameOf = (panel: RecordPanel): string => `panel "${panel.key}" on "${panel.on}"`;

/** The component of a panel that was loaded before. */
export const loadedPanel = (panel: RecordPanel): PanelComponent | undefined => loaded.get(panel);

/** A function, or what `memo`, `lazy` and `forwardRef` make; an element (`<Overview />`) is none. */
const isComponent = (value: unknown): value is PanelComponent =>
  typeof value === 'function' ||
  (typeof value === 'object' && value !== null && '$$typeof' in value && !isValidElement(value));

async function load(panel: RecordPanel): Promise<PanelComponent> {
  let answer: { default?: unknown } | null | undefined;
  try {
    answer = await panel.Component();
  } catch (error) {
    // A loader is never told the record, so its error can hold nothing of it.
    console.error(`${nameOf(panel)}: its component could not be loaded`, error);
    throw error;
  }
  const component = answer?.default;
  if (!isComponent(component)) {
    const why =
      `${nameOf(panel)}: \`Component\` must be a loader whose module has the component ` +
      'as its default export';
    console.error(why);
    throw new Error(why);
  }
  loaded.set(panel, component);
  return component;
}

/** Loads the component of a panel; two calls at the same time are one load. */
export function loadPanel(panel: RecordPanel): Promise<PanelComponent> {
  let found = pending.get(panel);
  if (!found) {
    found = load(panel).finally(() => pending.delete(panel));
    pending.set(panel, found);
  }
  return found;
}
