// What is wrong with a tenant's list of pins (configuration.md §3.1, §7.16; design part 48, D1). Pure
// and safe for the browser; both stores ask it before they write a version with given pins.
import { type ConfigIssue, type LayerKind, type LayerRef, PINS_MAX } from './contract.ts';
import { byCodeUnit } from './format/issues.ts';

/** The base is the lowest, then the modules, then the packs. */
const PLACE: Record<LayerKind, number> = { base: 0, module: 1, pack: 2 };

/** Below zero when `a` stands under `b`; packs stand in any order, the last one is the active one. */
function comparePlace(a: LayerRef, b: LayerRef): number {
  const byKind = PLACE[a.kind] - PLACE[b.kind];
  if (byKind !== 0 || a.kind !== 'module') return byKind;
  return (a.rank ?? 0) - (b.rank ?? 0) || byCodeUnit(a.key, b.key);
}

const versionsOf = (pins: readonly LayerRef[]): Map<string, number> =>
  new Map(pins.map((pin) => [pin.templateId, pin.version]));

function firstFault(
  next: readonly LayerRef[],
  before: readonly LayerRef[],
): ConfigIssue['code'] | null {
  if (next.length > PINS_MAX) return 'out_of_range';
  const versions = versionsOf(next);
  if (versions.size < next.length) return 'already_pinned';
  if (next.filter((pin) => pin.kind === 'base').length > 1) return 'two_bases';
  const [lowest] = next;
  if (lowest && lowest.kind !== 'base') return 'invalid_order';
  if (next.some((pin, i) => i > 0 && comparePlace(next[i - 1] as LayerRef, pin) > 0)) {
    return 'invalid_order';
  }
  // Every pin is looked for before any version is compared: one that is gone counts first.
  if (before.some((pin) => !versions.has(pin.templateId))) return 'pin_removed';
  if (before.some((pin) => (versions.get(pin.templateId) as number) < pin.version)) {
    return 'older_version';
  }
  return null;
}

/**
 * The issues of a list of pins, at `pins`: at most one, the first that holds in the order of §7.16.
 * `before` are the pins of the version it takes the place of. That a pin names no published version
 * is not among them: such a pin has no kind, so the stores refuse it while they look the pins up.
 */
export function pinIssues(
  next: readonly LayerRef[],
  before: readonly LayerRef[] = [],
): ConfigIssue[] {
  const code = firstFault(next, before);
  return code === null ? [] : [{ path: 'pins', code }];
}
