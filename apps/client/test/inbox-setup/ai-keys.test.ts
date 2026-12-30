// Every key of the AI's settings is edited by a tab, or is named here with the reason it is not
// (TUI18S10). The keys are read off the server's own schema, so a new one fails this file until it
// is given an input or a reason.
import { describe, expect, it } from 'vitest';
import { inboxAiSettingsSchema } from '../../../../packages/server/src/inbox/ai/settings.ts';
import { EDITED_KEYS } from '../../src/views/settings/inbox-setup/ai/form';

/** Keys that deliberately have no input, each with its reason. */
const NOT_EDITABLE: Readonly<Record<string, string>> = {};

interface Def {
  type: string;
  shape?: Record<string, Node>;
  innerType?: Node;
  in?: Node;
  element?: Node;
}
interface Node {
  def: Def;
}

/** The object a section is, under its default; null for a value. */
function sectionOf({ def }: Node): Record<string, Node> | null {
  if (def.type === 'object') return def.shape as Record<string, Node>;
  // A value that may be null is one value (`highValue`): its parts are never set alone.
  if (def.type === 'default' || def.type === 'prefault') return sectionOf(def.innerType as Node);
  if (def.type === 'pipe') return sectionOf(def.in as Node);
  return null;
}

const leaves = (shape: Record<string, Node>, under = ''): string[] =>
  Object.entries(shape).flatMap(([key, node]) => {
    const section = sectionOf(node);
    return section ? leaves(section, `${under}${key}.`) : [`${under}${key}`];
  });

const SCHEMA = leaves(sectionOf(inboxAiSettingsSchema as unknown as Node) ?? {});

/** The object an entry of a list, or a value that may be null, is made of; null for a plain one. */
function partsOf({ def }: Node): string[] | null {
  if (def.type === 'object') return Object.keys(def.shape as Record<string, Node>);
  const inner = def.element ?? def.innerType ?? def.in;
  return inner ? partsOf(inner) : null;
}
const nodeAt = (key: string): Node =>
  key
    .split('.')
    .reduce(
      (node, step) => (sectionOf(node) as Record<string, Node>)[step] as Node,
      inboxAiSettingsSchema as unknown as Node,
    );

/** The keys inside a value that is edited as a whole, each with an input of its own in the tab. */
const INPUTS_INSIDE: Readonly<Record<string, readonly string[]>> = {
  prices: ['label', 'amountMinor', 'currency'],
  ...Object.fromEntries(
    ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map((day) => [
      `hours.weekly.${day}`,
      ['open', 'close'],
    ]),
  ),
  'hours.holidays': ['date', 'name', 'hours'],
  'handoff.highValue': ['amountMinor', 'currency'],
};

describe('the keys of the AI settings', () => {
  it('are walked down to their leaves', () => {
    expect(SCHEMA).toEqual(
      expect.arrayContaining(['enabled', 'hours.weekly.sunday', 'handoff.highValue', 'prices']),
    );
    expect(SCHEMA).not.toContain('hours');
    expect(SCHEMA).not.toContain('hours.weekly');
  });

  it('are each edited by a tab or named with a reason', () => {
    const covered = new Set<string>([...EDITED_KEYS, ...Object.keys(NOT_EDITABLE)]);
    expect(SCHEMA.filter((key) => !covered.has(key))).toEqual([]);
  });

  it('name nothing the schema does not have', () => {
    const known = new Set(SCHEMA);
    expect(EDITED_KEYS.filter((key) => !known.has(key))).toEqual([]);
    expect(Object.keys(NOT_EDITABLE).filter((key) => !known.has(key))).toEqual([]);
    expect(new Set(EDITED_KEYS).size).toBe(EDITED_KEYS.length);
  });

  it('have no key inside a list or an amount that its tab has no input for', () => {
    const inside = SCHEMA.flatMap((key) => {
      const parts = partsOf(nodeAt(key));
      return parts ? [[key, parts] as const] : [];
    });
    expect(Object.fromEntries(inside)).toEqual(INPUTS_INSIDE);
  });
});
