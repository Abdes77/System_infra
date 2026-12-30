// The table of ids: the shared cases name a post `p`, a comment `c` and authors `person-1` out of nothing,
// while our wire takes only numbers and URNs. Everything else they hand on comes from the stage or from the
// wire and is a URN already. What stands not in the table goes through unchanged, both ways, and never throws:
// the same table for every stage, for the shared cases use the wire of one stage before the network of another.
const TABLE: Readonly<Record<string, string>> = {
  ...Object.fromEntries(
    ['1', '3', '4', '6', '7'].map((n) => [`person-${n}`, `urn:li:person:pErs0n-${n}`]),
  ),
  // Organisations, so that the names take both steps.
  'person-2': 'urn:li:organization:2000002',
  'person-5': 'urn:li:organization:2000005',
  nobody: 'urn:li:person:nObOdy',
  a: 'urn:li:person:aB3dEf',
  p: 'urn:li:share:7900000000000000001',
  c: 'urn:li:comment:(urn:li:activity:7910000000000000001,7920000000000000001)',
};
const BACK = new Map(Object.entries(TABLE).map(([name, urn]) => [urn, name]));

export const NAMES: readonly string[] = Object.keys(TABLE);
export const urnOf = (name: string): string =>
  (Object.hasOwn(TABLE, name) ? TABLE[name] : undefined) ?? name;
export const nameOf = (urn: string): string => BACK.get(urn) ?? urn;
