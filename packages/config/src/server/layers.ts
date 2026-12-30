// The one door for the text of a layer (docs/design/part-48.md D3; configuration.md §3.7): whoever
// needs the documents of a company's pins asks `layersOf`, which loads the published versions in one
// call, composes them for the whole list and keeps the result. The check `one-layer-door` refuses
// another reader. Only the platform database is read, never a tenant's. Server only.
//
// Two memories, both with a limit, per role and environment (a tool may read another database):
// - the published versions as they are stored. They never change (§9.1);
// - the composed layers, under what `composeLayers` reads to make them (`composedKeys`) and nothing
//   else. There is no tenant in the key, because nothing of a tenant is in the content.
// What is handed out is frozen to the bottom, once, when it is taken in: companies share the objects,
// so a reader that wrote to one would change what another company sees.
import { currentDbRole, type DbRole, type LayerVersion, platformApi } from '@erp/db';
import { type ComposeFault, composeLayers } from '../compose.ts';
import {
  type ComposedLayer,
  ID_PATTERN,
  type LayerManifest,
  type LayerRef,
  type Pin,
  type RawLayer,
} from '../contract.ts';
import { keepParsed } from '../format/document.ts';
import { isPlain } from '../format/issues.ts';
import { own } from '../module-file.ts';

// ---------- a memory with a limit ----------

/** What a memory holds under a key, which now counts as the one used last. */
export function recall<K, V>(memory: Map<K, V>, key: K): V | undefined {
  const value = memory.get(key);
  if (value === undefined) return undefined;
  memory.delete(key);
  memory.set(key, value);
  return value;
}

/** Keeps a value as the one used last; over `max` the one used longest ago goes. */
export function keepLatest<K, V>(memory: Map<K, V>, key: K, value: V, max: number): void {
  memory.delete(key);
  memory.set(key, value);
  while (memory.size > max) {
    const oldest = memory.keys().next();
    if (oldest.done) break;
    memory.delete(oldest.value);
  }
}

/** Freezes a value to the bottom; a part that is frozen already is taken as frozen below too. */
export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

// ---------- the memories ----------

/** Where the published versions are read; without a role as the role of the process. */
export interface LayerSource {
  role?: 'client' | 'admin' | 'migrator';
  env?: Record<string, string | undefined>;
}

/** A published version with what decides which others its composed document depends on. */
interface Loaded {
  layer: RawLayer;
  /** `<template>:<version>`. */
  id: string;
  /** It has words of the active pack. */
  words: boolean;
  /** It has options that come from the packs. */
  options: boolean;
  /** Which modules and record types are there decides what is left out of it. */
  parts: boolean;
  /** The record types it brings, each with the modules that must be there for it (`when`). */
  types: { id: string; needs: unknown[] }[];
}

/** The memories of one role in one environment. */
interface Door {
  role: DbRole;
  env: LayerSource['env'];
  raw: Map<string, Loaded>;
  composed: Map<string, ComposedLayer>;
  /** The queries that run now, by each version they ask for. */
  asked: Map<string, Promise<Map<string, Loaded>>>;
}

/** The most composed layers kept, and the most published versions. */
export const LAYERS_KEPT = 500;
/** The most versions `layer_versions` gives in one call (migration 4800). */
const QUERY_MAX = 40;
/** The highest version the database can hold; a higher one names no version. */
const VERSION_MAX = 2 ** 31 - 1;

const doors = new WeakMap<object, Map<DbRole, Door>>();

function doorOf({
  role = currentDbRole(),
  env,
}: {
  role?: DbRole;
  env?: LayerSource['env'];
}): Door {
  const place = env ?? process.env;
  const byRole = doors.get(place) ?? new Map<DbRole, Door>();
  doors.set(place, byRole);
  const door: Door = byRole.get(role) ?? {
    role,
    env,
    raw: new Map(),
    composed: new Map(),
    asked: new Map(),
  };
  byRole.set(role, door);
  return door;
}

// ---------- loading ----------

/** A pin that names no published template version. */
export class MissingLayerError extends Error {
  constructor(pin: Pin) {
    super(`template version ${pin?.templateId}@${pin?.version} is missing`);
    this.name = 'MissingTemplate';
  }
}

/** The key of a pin; null for one that can name no version, which is not asked for. */
function keyOf(pin: Pin): string | null {
  if (typeof pin?.templateId !== 'string' || !ID_PATTERN.test(pin.templateId)) return null;
  if (!Number.isInteger(pin.version) || pin.version < 1 || pin.version > VERSION_MAX) return null;
  return `${pin.templateId}:${pin.version}`;
}

const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const saysAnything = (value: unknown): boolean => isPlain(value) && Object.keys(value).length > 0;

/** A version as it is kept: frozen, checked once by `parseConfigDoc`, and with what it depends on. */
function loadedOf(found: LayerVersion): Loaded {
  const layer: RawLayer = deepFreeze({
    templateId: found.templateId,
    version: found.version,
    kind: found.kind,
    key: found.key,
    doc: found.doc,
    // Checked when the version was published (§9.4).
    manifest: found.manifest as unknown as RawLayer['manifest'],
    pack: found.pack as unknown as RawLayer['pack'],
  });
  keepParsed(layer.doc);
  const when = own(layer.manifest, 'when');
  const objects = listOf(own(layer.doc, 'objects'));
  const of = (kind: string) => objects.filter((object) => own(object, 'kind') === kind);
  const types = of('record_type').map((object) => {
    const id = String(own(object, 'id'));
    return { id, needs: listOf(own(when, id)) };
  });
  const mine = new Set(types.map((type) => type.id));
  /** A role with a rule for a type of another layer. */
  const ruled = (role: unknown): boolean => {
    const rules = own(own(role, 'body'), 'rules');
    return isPlain(rules) && Object.keys(rules).some((id) => !mine.has(id));
  };
  return {
    layer,
    id: `${layer.templateId}:${layer.version}`,
    words: own(layer.manifest, 'words') === true,
    options: saysAnything(own(layer.manifest, 'options')),
    parts:
      saysAnything(when) ||
      (layer.kind === 'pack'
        ? of('field').length > 0
        : isPlain(layer.manifest) && of('role').some(ruled)),
    types,
  };
}

/** One query for the versions named; what it finds is kept, a failure is not. */
async function ask(door: Door, pins: ReadonlyMap<string, Pin>): Promise<Map<string, Loaded>> {
  try {
    const found = await platformApi(door.role, door.env).layer_versions([...pins.values()]);
    const loaded = new Map(found.map(loadedOf).map((one) => [one.id, one]));
    for (const [key, one] of loaded) keepLatest(door.raw, key, one, LAYERS_KEPT);
    return loaded;
  } finally {
    for (const key of pins.keys()) door.asked.delete(key);
  }
}

/** The published versions of the pins, in their order; throws when one is missing. */
async function load(door: Door, pins: readonly Pin[]): Promise<Loaded[]> {
  const keys = pins.map(keyOf);
  const lacking = new Map<string, Pin>();
  pins.forEach((pin, i) => {
    const key = keys[i];
    if (key && !door.raw.has(key) && !door.asked.has(key)) lacking.set(key, pin);
  });
  const list = [...lacking];
  // One query, for any list a company can have; a longer list is no company's.
  for (let from = 0; from < list.length; from += QUERY_MAX) {
    const part = new Map(list.slice(from, from + QUERY_MAX));
    const query = ask(door, part);
    for (const key of part.keys()) door.asked.set(key, query);
  }
  const loaded = await Promise.all(
    keys.map(async (key) =>
      key ? (recall(door.raw, key) ?? (await door.asked.get(key))?.get(key)) : undefined,
    ),
  );
  return loaded.map((one, i) => {
    if (!one) throw new MissingLayerError(pins[i] as Pin);
    return one;
  });
}

// ---------- composing ----------

/**
 * What each layer is kept under: its own version and, only for a layer that has them, for words the
 * active pack with its version; for options every pack with its version, in order; for what is left
 * out the modules and the record types that are there. The types are not known from the modules: a
 * later version of one may bring a type, and a role or a pack may name it.
 */
function composedKeys(loaded: readonly Loaded[]): string[] {
  const packs = loaded.filter(({ layer }) => layer.kind === 'pack').map(({ id }) => id);
  let there: [modules: string[], types: string[]] | undefined;
  const parts = () => {
    if (!there) {
      const modules = new Set<unknown>(
        loaded.filter(({ layer }) => layer.kind === 'module').map(({ layer }) => layer.key),
      );
      const types = loaded
        .flatMap((one) => one.types)
        .filter(({ needs }) => needs.every((module) => modules.has(module)))
        .map(({ id }) => id);
      there = [([...modules] as string[]).sort(), [...new Set(types)].sort()];
    }
    return there;
  };
  return loaded.map((one) =>
    JSON.stringify([
      one.id,
      one.words ? (packs.at(-1) ?? '') : null,
      one.options ? packs : null,
      one.parts ? parts() : null,
    ]),
  );
}

/**
 * The documents of a company's pins, composed (§3.7), in the order of the pins, frozen: what every
 * reader of a company's layers works with. `pins` is the company's whole list, since which modules
 * and packs are in it decides the text of each layer. Throws `MissingLayerError` for a pin that
 * names no published version, which in a store is a broken one.
 */
export async function layersOf(
  pins: readonly Pin[],
  source: LayerSource = {},
): Promise<ComposedLayer[]> {
  const door = doorOf(source);
  const loaded = await load(door, pins);
  const keys = composedKeys(loaded);
  const faults: ComposeFault[] = [];
  const fresh = new Set<string>();
  let made: ComposedLayer[] | undefined;
  const layers = loaded.map(({ layer, id }, i) => {
    const key = keys[i] as string;
    const known = recall(door.composed, key);
    if (known) return known;
    // Told of a fault it only writes it down: one that throws would make composing throw.
    made ??= composeLayers(
      loaded.map((one) => one.layer),
      (fault) => faults.push(fault),
    );
    const composed = deepFreeze(made[i] ?? layer);
    keepParsed(composed.doc);
    keepLatest(door.composed, key, composed, LAYERS_KEPT);
    fresh.add(id);
    return composed;
  });
  for (const { templateId, version } of faults) {
    // Which version, never a text.
    if (fresh.has(`${templateId}:${version}`)) {
      console.error(JSON.stringify({ msg: 'config.layer_words', templateId, version }));
    }
  }
  return layers;
}

/** The published versions of the pins as they are written, for the stores; frozen. */
export async function rawLayersOf(
  pins: readonly Pin[],
  source: LayerSource = {},
): Promise<RawLayer[]> {
  return (await load(doorOf(source), pins)).map(({ layer }) => layer);
}

/** The pins with their kind, key and rank (§3.1), without any text. */
export async function layerRefsOf(
  pins: readonly Pin[],
  source: LayerSource = {},
): Promise<LayerRef[]> {
  return (await rawLayersOf(pins, source)).map(({ templateId, version, kind, key, manifest }) => ({
    templateId,
    version,
    kind,
    key,
    rank: kind === 'module' ? (manifest as LayerManifest).rank : null,
  }));
}
