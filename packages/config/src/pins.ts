// A tenant's list of pins (configuration.md §3.1; design part 48, D1): what is wrong with one (§7.16),
// which both stores ask before they write a version with given pins, and the list after a change
// (§10.1; D6). Pure and safe for the browser.
import {
  ConfigFormatError,
  type ConfigIssue,
  type LayerKind,
  type LayerRef,
  type LayerTarget,
  PINS_MAX,
} from './contract.ts';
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

/**
 * configuration.md §10.1: the pins after `targets`, in the order of §3.1 whatever the order of the
 * targets. A raised layer keeps its place; added packs come after those that are there, in the order
 * of the targets, and then each pack that is activated goes to the end, so the last one is active.
 * The first target that cannot be met throws `ConfigFormatError` with one issue at `targets[<i>]`.
 */
export function pinsAfter(pins: readonly LayerRef[], targets: readonly LayerTarget[]): LayerRef[] {
  const next = new Map(pins.map((pin) => [pin.templateId, pin]));
  const toAdd = new Map(
    targets.flatMap((t) => (t.do === 'add' ? [[t.layer.templateId, t.layer] as const] : [])),
  );
  const met = new Set<string>();
  const activated = new Set<string>();
  const faultOf = (target: LayerTarget): ConfigIssue['code'] | null => {
    if (target.do === 'activate') {
      const pack = next.get(target.templateId) ?? toAdd.get(target.templateId);
      if (!pack) return 'not_pinned';
      return pack.kind === 'pack' ? null : 'not_a_pack';
    }
    const { templateId, kind, version } = target.layer;
    const pinned = next.get(templateId);
    if (met.has(templateId)) return 'already_pinned';
    if (target.do === 'upgrade') {
      if (!pinned) return 'not_pinned';
      return version > pinned.version ? null : 'not_newer';
    }
    if (pinned) return 'already_pinned';
    const second = kind === 'base' && [...next.values()].some((pin) => pin.kind === 'base');
    return second ? 'two_bases' : null;
  };
  targets.forEach((target, i) => {
    const code = faultOf(target);
    if (code !== null) throw new ConfigFormatError([{ path: `targets[${i}]`, code }]);
    if (target.do === 'activate') {
      // Named twice, the later place counts.
      activated.delete(target.templateId);
      activated.add(target.templateId);
      return;
    }
    met.add(target.layer.templateId);
    next.set(target.layer.templateId, target.layer);
  });
  for (const templateId of activated) {
    const pack = next.get(templateId) as LayerRef;
    next.delete(templateId);
    next.set(templateId, pack);
  }
  // The sort is stable and says nothing of two packs, so they stay as they stand here.
  return [...next.values()].sort(comparePlace);
}
