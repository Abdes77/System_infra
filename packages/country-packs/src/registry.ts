// The pack registry (design part 14, P1 and P2): the packs the platform ships, checked once when a
// registry is created, each country pack resolved with its layers. There is no fallback pack: an
// unknown country answers `no_pack`, a missing or malformed one `no_country` (T14K maps them to
// `no_country_pack` and `entity_country_missing`).
import euPack from '../packs/eu/pack.json' with { type: 'json' };
import euTax from '../packs/eu/tax.json' with { type: 'json' };
import seChart from '../packs/se/chart.json' with { type: 'json' };
import sePack from '../packs/se/pack.json' with { type: 'json' };
import seReports from '../packs/se/reports.json' with { type: 'json' };
import seTax from '../packs/se/tax.json' with { type: 'json' };
import type { CountryPack, LayerPack } from './format.ts';
import { US_PACK } from './packs/us.ts';
import { type PackData, resolveLayers } from './resolve.ts';
import { type PackIssue, validatePack } from './validate.ts';

/**
 * The packs the platform ships, one line per pack: the pack object assembled from its JSON files
 * under `packs/<id>/` (the form T14CS01 settled, see docs/DECISIONS.md), layers listed like
 * countries. T14U ships `us`; T14S adds `eu` and `se` beside it.
 */
export const PACKS: readonly unknown[] = Object.freeze([
  deepFreeze({ ...euPack, tax: euTax }),
  deepFreeze({ ...sePack, tax: seTax, chart: seChart, reports: seReports }),
  US_PACK,
]);

/** An issue of one input pack; `packId` is its `id` when that is a string, else `null`. */
export type RegistryIssue = PackIssue & { packId: string | null };

/** Thrown by `createRegistry` with every issue of the first stage that found any. */
export class PackRegistryError extends Error {
  readonly issues: readonly RegistryIssue[];

  constructor(issues: readonly RegistryIssue[]) {
    const first = issues[0];
    super(
      `country packs refused: ${issues.length} issue(s)` +
        (first === undefined ? '' : `, first ${first.packId ?? '?'} ${first.path} ${first.code}`),
    );
    this.name = 'PackRegistryError';
    this.issues = Object.freeze(issues.map((i) => Object.freeze({ ...i })));
  }
}

export type PackAnswer =
  | { ok: true; pack: CountryPack }
  | { ok: false; reason: 'no_country' | 'no_pack' };

export interface PackRegistry {
  /** The resolved country pack serving `country` (`^[A-Z]{2}$`); never a layer. */
  packFor(country: unknown): PackAnswer;
  /** The resolved pack of `id` (a layer resolves too), or `null`. */
  resolvePack(id: string): CountryPack | LayerPack | null;
  /** The resolved country packs, sorted by `id`. */
  listPacks(): readonly CountryPack[];
}

const COUNTRY = /^[A-Z]{2}$/;
const NO_COUNTRY: PackAnswer = Object.freeze({ ok: false, reason: 'no_country' });
const NO_PACK: PackAnswer = Object.freeze({ ok: false, reason: 'no_pack' });

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) deepFreeze((value as Record<string, unknown>)[key]);
  }
  return value;
}

/**
 * The `id` of an input when it is a string, else `null`. Reading it may throw (a proxy trap or a
 * getter, which `validatePack` answers as `not_plain_data`): that input has no id either.
 */
function idOf(input: unknown): string | null {
  try {
    const id = typeof input === 'object' && input !== null ? (input as PackData).id : undefined;
    return typeof id === 'string' ? id : null;
  } catch {
    return null;
  }
}

/**
 * Whether an input names layers in `extends` (a non-empty list); `false` when the read throws.
 * Such a pack may reference its layers' codes and tax classes (`chart.taxAccounts`, account
 * `taxCode`, `tax.defaults`), which `validatePack` on the pack alone answers `unknown_tax_code`.
 */
function hasLayers(input: unknown): boolean {
  try {
    const list = typeof input === 'object' && input !== null ? (input as PackData).extends : null;
    return Array.isArray(list) && list.length > 0;
  } catch {
    return false;
  }
}

/** `validatePack` of one input at stage 1: `unknown_tax_code` waits for stage 3 when it has layers. */
function aloneIssues(input: unknown): PackIssue[] {
  const issues = validatePack(input);
  return hasLayers(input) ? issues.filter((i) => i.code !== 'unknown_tax_code') : issues;
}

function regimeOf(pack: PackData): string | null {
  const tax = pack.tax as { regime?: unknown } | undefined;
  return typeof tax?.regime === 'string' ? tax.regime : null;
}

function extendsOf(pack: PackData): string[] {
  return Array.isArray(pack.extends) ? (pack.extends as string[]) : [];
}

/**
 * The packs on a cycle of `extends` edges between layers (Tarjan's strongly connected components):
 * pack -> the indexes of its `extends` entries that stay on the cycle.
 */
function cycles(
  packs: readonly PackData[],
  layers: ReadonlyMap<string, PackData>,
): Map<PackData, number[]> {
  const index = new Map<PackData, number>();
  const low = new Map<PackData, number>();
  const stack: PackData[] = [];
  const onStack = new Set<PackData>();
  const component = new Map<PackData, number>();
  let counter = 0;
  let components = 0;
  const next = (p: PackData): PackData[] =>
    extendsOf(p)
      .map((id) => layers.get(id))
      .filter((l): l is PackData => l !== undefined);

  function visit(p: PackData): void {
    index.set(p, counter);
    low.set(p, counter);
    counter++;
    stack.push(p);
    onStack.add(p);
    for (const q of next(p)) {
      if (!index.has(q)) {
        visit(q);
        low.set(p, Math.min(low.get(p) as number, low.get(q) as number));
      } else if (onStack.has(q)) {
        low.set(p, Math.min(low.get(p) as number, index.get(q) as number));
      }
    }
    if (low.get(p) === index.get(p)) {
      let q: PackData | undefined;
      do {
        q = stack.pop() as PackData;
        onStack.delete(q);
        component.set(q, components);
      } while (q !== p);
      components++;
    }
  }
  for (const p of packs) if (!index.has(p)) visit(p);

  const out = new Map<PackData, number[]>();
  for (const p of packs) {
    const on: number[] = [];
    extendsOf(p).forEach((id, i) => {
      const q = layers.get(id);
      if (q !== undefined && component.get(q) === component.get(p)) on.push(i);
    });
    if (on.length > 0) out.set(p, on);
  }
  return out;
}

/**
 * A registry of `packs`, checked once. In order, each stage collecting every issue, the first stage
 * that found any throws one `PackRegistryError`:
 *
 * 1. `validatePack` on each input (then on its `structuredClone`; an input that cannot be cloned is
 *    `not_plain_data` at `''`); for a pack with a non-empty `extends`, `unknown_tax_code` is left to
 *    stage 3, since its references may name a code or tax class of its layers (T14CS08);
 * 2. ids unique (`duplicate` at `id`); each `extends` entry names a layer of this list
 *    (`layer_unknown` at `extends[i]`); no cycle through `extends` (`layer_cycle` at each entry on
 *    it); one country pack per country (`duplicate` at `countries[0]` of the second); no `tax.foreign`
 *    in a country pack (`format`: foreign rates come only from layers); no layer of another regime
 *    (`format` at `extends[i]`: a layer's rates and codes are law of one regime; a layer without its
 *    own `tax` has the regime of the first of its layers that has one);
 * 3. every country pack resolved (`resolve.ts`), then `validatePack` on the resolved pack (a reference
 *    naming a code neither the pack nor its layers define is `unknown_tax_code` here).
 *
 * `packs` must be an array (`TypeError` otherwise: a string or a `Set` is not a list of packs).
 *
 * Copies its input and deep-freezes what it answers: neither the caller's input nor the registry
 * can be changed afterwards. Each pack is resolved once; every call answers the same objects.
 */
export function createRegistry(packs: readonly unknown[]): PackRegistry {
  if (!Array.isArray(packs)) throw new TypeError('createRegistry needs an array of packs');
  // Stage 1: each pack alone.
  const stage1: RegistryIssue[] = [];
  const copies: PackData[] = [];
  for (let n = 0; n < packs.length; n++) {
    const input: unknown = packs[n];
    let issues = aloneIssues(input);
    const packId = idOf(input);
    if (issues.length === 0) {
      try {
        const copy = structuredClone(input) as PackData;
        issues = aloneIssues(copy);
        copies.push(copy);
      } catch {
        issues = [{ path: '', code: 'not_plain_data' }];
      }
    }
    for (const i of issues) stage1.push({ packId, ...i });
  }
  if (stage1.length > 0) throw new PackRegistryError(stage1);

  // Stage 2: the packs together.
  const stage2: RegistryIssue[] = [];
  const add = (pack: PackData, path: string, code: PackIssue['code']): void => {
    stage2.push({ packId: pack.id as string, path, code });
  };
  const byId = new Map<string, PackData>();
  for (const pack of copies) {
    if (byId.has(pack.id as string)) add(pack, 'id', 'duplicate');
    else byId.set(pack.id as string, pack);
  }
  const layers = new Map([...byId].filter(([, p]) => p.kind === 'layer'));
  for (const pack of copies) {
    extendsOf(pack).forEach((id, i) => {
      if (!layers.has(id)) add(pack, `extends[${i}]`, 'layer_unknown');
    });
  }
  const onCycle = cycles(copies, layers);
  for (const pack of copies) {
    for (const i of onCycle.get(pack) ?? []) add(pack, `extends[${i}]`, 'layer_cycle');
  }
  const served = new Set<string>();
  for (const pack of copies) {
    if (pack.kind !== 'country') continue;
    const country = (pack.countries as string[])[0] as string;
    if (served.has(country)) add(pack, 'countries[0]', 'duplicate');
    served.add(country);
    if ((pack.tax as { foreign?: unknown } | undefined)?.foreign !== undefined) {
      add(pack, 'tax.foreign', 'format');
    }
  }
  // The regime a layer brings: its own, or that of the first of its layers that has one.
  const layerRegime = new Map<PackData, string | null>();
  const regimeOfLayer = (layer: PackData, seen: Set<PackData>): string | null => {
    const known = layerRegime.get(layer);
    if (known !== undefined) return known;
    if (seen.has(layer)) return null;
    seen.add(layer);
    let regime = regimeOf(layer);
    for (const id of extendsOf(layer)) {
      if (regime !== null) break;
      const parent = layers.get(id);
      if (parent !== undefined) regime = regimeOfLayer(parent, seen);
    }
    layerRegime.set(layer, regime);
    return regime;
  };
  for (const pack of copies) {
    const own = pack.kind === 'layer' ? regimeOfLayer(pack, new Set()) : regimeOf(pack);
    if (own === null) continue;
    extendsOf(pack).forEach((id, i) => {
      const layer = layers.get(id);
      if (layer === undefined || layer === pack) return;
      const theirs = regimeOfLayer(layer, new Set());
      if (theirs !== null && theirs !== own) add(pack, `extends[${i}]`, 'format');
    });
  }
  if (stage2.length > 0) throw new PackRegistryError(stage2);

  // Stage 3: the resolved packs.
  const stage3: RegistryIssue[] = [];
  const cache = new Map<string, PackData>();
  const resolvedById = new Map<string, PackData>();
  for (const [id, pack] of byId) {
    const resolved = cache.get(id) ?? resolveLayers(pack, byId, cache);
    cache.set(id, resolved);
    resolvedById.set(id, resolved);
    if (pack.kind !== 'country') continue;
    for (const i of validatePack(resolved)) stage3.push({ packId: id, ...i });
  }
  if (stage3.length > 0) throw new PackRegistryError(stage3);

  for (const pack of resolvedById.values()) deepFreeze(pack);
  const countryPacks = [...resolvedById.values()]
    .filter((p) => p.kind === 'country')
    .sort((a, b) => ((a.id as string) < (b.id as string) ? -1 : 1)) as unknown as CountryPack[];
  const list: readonly CountryPack[] = Object.freeze(countryPacks);
  const answers = new Map<string, PackAnswer>(
    countryPacks.map((pack) => [
      pack.countries[0] as string,
      Object.freeze({ ok: true as const, pack }),
    ]),
  );

  return Object.freeze({
    packFor(country: unknown): PackAnswer {
      if (typeof country !== 'string' || !COUNTRY.test(country)) return NO_COUNTRY;
      return answers.get(country) ?? NO_PACK;
    },
    resolvePack(id: string): CountryPack | LayerPack | null {
      if (typeof id !== 'string') return null;
      return (resolvedById.get(id) as CountryPack | LayerPack | undefined) ?? null;
    },
    listPacks(): readonly CountryPack[] {
      return list;
    },
  });
}

let shipped: PackRegistry | null = null;

/** The registry of `PACKS`, created on first use (no work at load). */
function shippedRegistry(): PackRegistry {
  shipped ??= createRegistry(PACKS);
  return shipped;
}

/** `packFor` of the registry of `PACKS`. */
export function packFor(country: unknown): PackAnswer {
  return shippedRegistry().packFor(country);
}

/** `resolvePack` of the registry of `PACKS`. */
export function resolvePack(id: string): CountryPack | LayerPack | null {
  return shippedRegistry().resolvePack(id);
}

/** `listPacks` of the registry of `PACKS`. */
export function listPacks(): readonly CountryPack[] {
  return shippedRegistry().listPacks();
}
