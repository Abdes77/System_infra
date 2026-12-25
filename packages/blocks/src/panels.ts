// The registry of record panels (docs/design/part-48.md 10.5). A module registers a panel for the
// page of a record with one line; `panelsFor` says which panels a person is shown on a place, from
// what the server's configuration gave this person. It decides only what is drawn: a panel's own
// procedure asks again and refuses.
import { type FeatureKey, isFeatureKey, type ResolvedRecordType } from '@erp/config';
import type { ComponentType } from 'react';
import { BLOCK_TYPE_PATTERN } from './contract.ts';

/** The places a panel can be registered for: a place, not a record type. A new one is a line. */
export const PANEL_PLACES = [
  'unit',
  'customer',
  'person',
  'sale',
  'offer',
  'invoice',
  'supplier_bill',
  'purchase',
  'work_order',
  'rental',
  'storage_set',
] as const;
export type PanelPlace = (typeof PANEL_PLACES)[number];

/** The record whose page is open; the props of a panel's component. */
export interface PanelRecord {
  typeId: string;
  recordId: string;
}

/** The actions a panel can ask for: those the configuration carries to the browser, no others. */
export const PANEL_ACTIONS = ['create', 'read', 'update', 'delete', 'export'] as const;

/** What a person must have to be given the panel: all of it. Not met means absent. */
export interface PanelNeeds {
  /** Fields he sees: `cost_total` of the record's own type, `unit.cost_total` of another. */
  fields?: readonly string[];
  /** The keys of the record types he must be able to read. */
  types?: readonly string[];
  /** The actions of the record's own type he must hold. */
  actions?: readonly (typeof PANEL_ACTIONS)[number][];
  /** What the unit's class must be; for the place `unit` only, judged by `classMet`. */
  class?: { storable?: boolean; measure?: string };
}

export interface RecordPanel {
  on: PanelPlace;
  /** Matches `BLOCK_TYPE_PATTERN`; unique within its place. */
  key: string;
  /** The feature the panel belongs to; of a list, one that is on is enough. */
  feature: FeatureKey | readonly FeatureKey[];
  /** `<namespace>:<key>` of a catalog. */
  labelKey: string;
  /** A whole number: the panels of a place are ordered by it, then by key. */
  order: number;
  needs?: PanelNeeds;
  /** A loader, not a component: `() => import('./Overview.tsx')`, whose default export is the component. */
  Component: () => Promise<{ default: ComponentType<PanelRecord> }>;
}

const LABEL_KEY_PATTERN = /^[A-Za-z][A-Za-z0-9_-]*:[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*$/;

const panels = new Map<PanelPlace, Map<string, RecordPanel>>();

function featuresOf(panel: RecordPanel): readonly FeatureKey[] {
  return typeof panel.feature === 'string' ? [panel.feature] : (panel.feature ?? []);
}

/** What is wrong with a panel, or `null`. */
function fault(panel: RecordPanel): string | null {
  const { on, key, labelKey, order, needs } = panel;
  if (!PANEL_PLACES.includes(on)) return 'the place is not in PANEL_PLACES';
  if (typeof key !== 'string' || !BLOCK_TYPE_PATTERN.test(key)) {
    return 'the key must match BLOCK_TYPE_PATTERN';
  }
  const features = featuresOf(panel);
  if (features.length === 0) return 'names no feature key';
  const unknown = features.find((f) => !isFeatureKey(f));
  if (unknown !== undefined) return `feature key ${JSON.stringify(unknown)} is not in FEATURES`;
  if (typeof labelKey !== 'string' || !LABEL_KEY_PATTERN.test(labelKey)) {
    return `the labelKey ${JSON.stringify(labelKey)} must be "<namespace>:<key>" of a catalog`;
  }
  if (!Number.isInteger(order)) return 'the order must be a whole number';
  if (needs?.class !== undefined && on !== 'unit') {
    return 'needs.class is for the place "unit" only';
  }
  const action = needs?.actions?.find((a) => !PANEL_ACTIONS.includes(a));
  if (action !== undefined) {
    return (
      `needs the action ${JSON.stringify(action)}, but the configuration carries only ` +
      `${PANEL_ACTIONS.join(', ')} to the browser: the panel could never be shown`
    );
  }
  return null;
}

/**
 * Registers a panel and returns what takes it away again. Throws, naming place and key, on a
 * panel that breaks the rules above and on a different panel with the same place and key; the same
 * object again does nothing, since the registering of the standard blocks runs many times in one
 * process.
 */
export function registerRecordPanel(panel: RecordPanel): () => void {
  const { on, key } = panel;
  const refuse = (why: string) => new Error(`panel "${String(key)}" on "${String(on)}": ${why}`);
  const why = fault(panel);
  if (why !== null) throw refuse(why);
  const place = panels.get(on) ?? new Map<string, RecordPanel>();
  const there = place.get(key);
  if (there !== undefined && there !== panel) {
    throw refuse('another panel is registered with this place and key');
  }
  place.set(key, panel);
  panels.set(on, place);
  return () => {
    // Only itself: another panel may have taken the key since.
    if (place.get(key) === panel) place.delete(key);
  };
}

/** Every panel registered for a place, by order, then key. */
export function recordPanels(on: PanelPlace): readonly RecordPanel[] {
  return [...(panels.get(on)?.values() ?? [])].sort(
    (a, b) => a.order - b.order || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0),
  );
}

// ---------- the class of a unit ----------

/** What a panel may ask of the class of a unit. */
export interface PanelClass {
  storable: boolean;
  measure: string | null;
}

/**
 * Reads the class of a unit. A React hook, called while a component renders, so it obeys the rules
 * of hooks. `undefined`: not known yet, answered only while it is loading; `null`: this unit has no
 * class, or it cannot be read, which is also the answer on an error.
 */
export type PanelClassReader = (record: PanelRecord) => PanelClass | null | undefined;

let classReader: PanelClassReader | null = null;

/**
 * Sets the reader, once, at start, before the first render: nothing is told of a later change
 * (the registry has no subscription), and another reader between two renders of one component
 * would break the rules of hooks. `null` takes it away.
 */
export function setPanelClassReader(reader: PanelClassReader | null): void {
  classReader = reader;
}

/** The reader that was set; without one no class is known and `classMet` gets `undefined`. */
export function panelClassReader(): PanelClassReader | null {
  return classReader;
}

/** Whether the class of the unit is what the panel needs; false as long as it is not known. */
export function classMet(
  needs: PanelNeeds | undefined,
  known: PanelClass | null | undefined,
): boolean {
  const wanted = needs?.class;
  if (wanted === undefined) return true;
  if (!known) return false;
  return (
    (wanted.storable === undefined || wanted.storable === known.storable) &&
    (wanted.measure === undefined || wanted.measure === known.measure)
  );
}

// ---------- who is shown what ----------

/** What the server's configuration gave this person: his features and the types he sees. */
export interface PanelView {
  features: readonly string[];
  recordTypes: readonly ResolvedRecordType[];
}

function hasField(type: ResolvedRecordType | undefined, key: string): boolean {
  // The configuration leaves out the fields hidden from this person.
  return type?.fields.some((f) => f.key === key) ?? false;
}

/**
 * The panels of a place this person is given, all needs but `class` judged (`classMet`). `typeId`
 * is the id of the record's own type. An action allowed under a condition counts as held: the
 * server decides for the single record.
 */
export function panelsFor(on: PanelPlace, typeId: string, view: PanelView): readonly RecordPanel[] {
  const own = view.recordTypes.find((t) => t.id === typeId);
  if (!own?.access.read.allow) return [];
  const readable = (key: string) =>
    view.recordTypes.find((t) => t.key === key && t.access.read.allow);
  const seesField = (name: string) => {
    const dot = name.indexOf('.');
    return dot < 0
      ? hasField(own, name)
      : hasField(readable(name.slice(0, dot)), name.slice(dot + 1));
  };
  return recordPanels(on).filter((panel) => {
    const { fields = [], types = [], actions = [] } = panel.needs ?? {};
    return (
      featuresOf(panel).some((f) => view.features.includes(f)) &&
      fields.every(seesField) &&
      types.every((key) => readable(key) !== undefined) &&
      // An absent `export` means "as read" (configuration.md §5.8).
      actions.every(
        (a) => (a === 'export' ? (own.access.export ?? own.access.read) : own.access[a]).allow,
      )
    );
  });
}
