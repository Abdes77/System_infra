// The entries of the shell: the menu, the user menu, Settings and the small numbers at menu items
// (autobuild/steps/TUI01A-DESIGN.md section 2). A module registers its entries in its own handler
// file (`procedures/<module>.ts`), which `procedures/index.ts` loads anyway, so there is no list
// of modules to edit and nothing two modules change. `answer.ts` decides which of them a member
// has. Only types are imported here: any handler file may import this one.
import type { FeatureKey, NavIconName } from '@erp/config';
import type { GrantKey } from '@erp/permissions';
import type { TenantContext } from '../middleware/context.ts';

/** What a member must hold to have an entry. */
export type ShellRight =
  /** A grant, or a list that means any of them. */
  | GrantKey
  | readonly GrantKey[]
  /** An action on a record type, named by the key of the type. */
  | { type: string; action: 'read' | 'create' | 'update' | 'delete' }
  /** The workspace's billing user, signed in by themselves (never a support session). */
  | 'billingUser';

/** The counts `buildMe` read anyway: a `number` takes its own from here instead of reading again. */
export interface KnownCounts {
  inboxUnread?: number;
  approvalsOpen?: number;
}

export interface ShellEntry {
  /** Unique among all entries. */
  key: string;
  place: 'menu' | 'user' | 'settings';
  /** A key of the catalog with its namespace: `connectors:menu`. */
  labelKey: string;
  /**
   * An address of the client, or (place `menu`) the key of a page of the company's app. The
   * company's own menu item draws such a page; the entry adds only its number.
   */
  opens: { route: string } | { page: string };
  /**
   * The feature of the module; a list means any one of them is enough. Read it with `featuresOf`
   * only.
   */
  feature: FeatureKey | readonly FeatureKey[];
  /** A feature the workspace must have besides: `feature` alone cannot say "and". */
  needs?: FeatureKey;
  /** Absent: every member. */
  right?: ShellRight;
  /** Ascending within a place; equal numbers by key. */
  order: number;
  icon?: NavIconName;
  /** Place `menu` only; absent: `main`. */
  group?: 'main' | 'admin';
  /** The small number at the entry: 0 shows none, more than 100 counts as 100. */
  number?: {
    /** A key of the catalog with `count`, read to a screen reader. */
    textKey: string;
    count(ctx: TenantContext, known: KnownCounts): number | Promise<number>;
  };
  /**
   * The module is sold apart; `aboutKey` is the catalog key of what it does. With a list of
   * features the text must be true with any one of them. Not together with `needs`: what the lock
   * would say of the second feature is not defined.
   */
  soldApart?: { aboutKey: string };
}

/** The keys of an entry: the module is there when one of them is on. */
export function featuresOf(entry: Pick<ShellEntry, 'feature'>): readonly FeatureKey[] {
  return typeof entry.feature === 'string' ? [entry.feature] : entry.feature;
}

const registered = new Map<string, ShellEntry>();

/**
 * Adds entries; called once, when a module's handler file is loaded. A key that is taken, or twice
 * in the call, an empty list of features, which nobody would ever have, or `needs` for a module that
 * is sold apart, is a mistake in the code: it throws and nothing of the call is added.
 */
export function registerShellEntries(...entries: readonly ShellEntry[]): void {
  const keys = new Set<string>();
  for (const entry of entries) {
    const { key } = entry;
    if (featuresOf(entry).length === 0) {
      throw new Error(`shell entry "${key}" names no feature`);
    }
    if (entry.needs !== undefined && entry.soldApart !== undefined) {
      throw new Error(`shell entry "${key}" is sold apart and needs a second feature`);
    }
    if (registered.has(key) || keys.has(key)) {
      throw new Error(`shell entry "${key}" is registered twice`);
    }
    keys.add(key);
  }
  for (const entry of entries) registered.set(entry.key, entry);
}

/** Every registered entry, in no particular order (`shellOf` sorts). */
export function shellEntries(): readonly ShellEntry[] {
  return [...registered.values()];
}
