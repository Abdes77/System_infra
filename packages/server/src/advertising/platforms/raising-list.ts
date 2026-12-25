// What each operation of a binding can do to the spending (docs/design/part-41.md; Q41.1508, 2). Every
// binding writes one `RaisingList` over all it can name, with the reason; the core has the last word on
// what raises, and a test compares the two. Pure.

export type RaisingWord = 'read' | 'setup' | 'lowers' | 'raises';

/**
 * Keys: the operation's name, `manager.<name>` for one of the manager, `<object>.<name>` for one beside
 * the wire; `<name>:<value>` for one value of the input (`setStatus:paused`).
 */
export type RaisingList = Readonly<Record<string, { is: RaisingWord; why: string }>>;

const wordAt = (list: RaisingList, key: string): RaisingWord | null =>
  Object.hasOwn(list, key) ? (list[key]?.is ?? null) : null;

/**
 * The entry of `<name>:<value>`, else that of the name. null: it is missing, which nobody may read as
 * harmless.
 */
export function raisingWord(list: RaisingList, name: string, value?: string): RaisingWord | null {
  const ofValue = value === undefined ? null : wordAt(list, `${name}:${value}`);
  return ofValue ?? wordAt(list, name);
}

/** What is wrong with a list, one sentence for each; `operations` is all the binding can name. */
export function raisingProblems(
  list: RaisingList,
  operations: ReadonlyMap<string, 'read' | 'change'>,
): string[] {
  const out: string[] = [];
  /** Operations that have an entry for a value, so that a missing name is told as what it is. */
  const byValue = new Set<string>();
  for (const [key, { is, why }] of Object.entries(list)) {
    const colon = key.indexOf(':');
    const name = colon < 0 ? key : key.slice(0, colon);
    if (colon >= 0) byValue.add(name);
    if (why.trim() === '') out.push(`${key} has no reason.`);
    const effect = operations.get(name);
    if (effect === undefined) out.push(`${key} is no operation.`);
    else if (effect === 'change' && is === 'read') out.push(`${key} is a change, not "read".`);
    else if (effect === 'read' && is !== 'read') out.push(`${key} only reads, it is not "${is}".`);
  }
  for (const name of operations.keys()) {
    if (Object.hasOwn(list, name)) continue;
    out.push(
      byValue.has(name)
        ? `${name} has an entry for a value and none for its name.`
        : `${name} is missing.`,
    );
  }
  return out;
}
