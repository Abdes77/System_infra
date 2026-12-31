// `composeLayers` (configuration.md §3.7; design part 48, D3 and 4.2): the documents of a tenant's
// pins, made of the published ones. Pure and safe for the browser; it changes nothing it is given and
// throws for nothing. Whatever is not changed is handed on as the same object: a layer, an object of
// a changed layer, a node of a changed page. The documents are read as stored, so nothing here trusts
// a shape: what is not as the format says stays as it is. No recursion: any depth.
import { type IndustryPack, resolveWords, type Words, wordsFor } from '@erp/industry-packs';
import { type ComposedLayer, type RawLayer, TEXT_MAX } from './contract.ts';
import { isPlain } from './format/issues.ts';
import { isLanguageMap, languageMapsOf, nodesIn, own } from './module-file.ts';

/** A text that could not be made with the words of the active pack: a fault of ours. */
export interface ComposeFault {
  templateId: string;
  version: number;
  /** The object the text belongs to. */
  objectId: string;
}

const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const objectsOf = (layer: RawLayer): unknown[] => listOf(own(layer.doc, 'objects'));

// ---------- a value that is changed without touching what was given ----------

/** A place inside an object; `now` is what stands there, a copy once something in it changed. */
interface Place {
  now: unknown;
  readonly up: Place | null;
  readonly key: string;
  /** Whether `now` is a copy of ours that already stands in `up`. */
  ours: boolean;
}
const topOf = (value: unknown): Place => ({ now: value, up: null, key: '', ours: false });
const placeOf = (up: Place, key: string, now: unknown): Place => ({ now, up, key, ours: false });

/** Puts a value at a place; every list and object on the way up is copied once. */
function put(place: Place, value: unknown): void {
  place.now = value;
  place.ours = true;
  for (let at = place; at.up !== null; at = at.up) {
    const { up } = at;
    const copied = up.ours;
    if (!copied) {
      up.now = Array.isArray(up.now) ? [...up.now] : { ...(up.now as object) };
      up.ours = true;
    }
    // Not an assignment: JSON can hold a member `__proto__`.
    Object.defineProperty(up.now, at.key, {
      value: at.now,
      writable: true,
      enumerable: true,
      configurable: true,
    });
    if (copied) return;
  }
}

// ---------- step 1: what is about a module that is not there ----------

/** Whether what `when` says of a key holds: every module it names is there. */
type Met = (key: string) => boolean;

/** What a layer says with its `when`, for the modules that are there. */
export function metBy(layer: RawLayer, modules: ReadonlySet<unknown>): Met {
  const when = own(layer.manifest, 'when');
  return (key) => listOf(own(when, key)).every((module) => modules.has(module));
}

/** Leaves out the nodes whose `when` is not met, each with what is under it; the root stays. */
function leaveOutNodes(body: Place, met: Met): void {
  const stay = (node: unknown): boolean => {
    const id = own(node, 'id');
    return typeof id !== 'string' || met(id);
  };
  const open = [placeOf(body, 'root', own(body.now, 'root'))];
  for (let node = open.pop(); node !== undefined; node = open.pop()) {
    const lists = [placeOf(node, 'children', own(node.now, 'children'))];
    const slots = placeOf(node, 'slots', own(node.now, 'slots'));
    if (isPlain(slots.now)) {
      for (const [name, nodes] of Object.entries(slots.now))
        lists.push(placeOf(slots, name, nodes));
    }
    for (const list of lists) {
      if (!Array.isArray(list.now)) continue;
      const kept = list.now.filter(stay);
      if (kept.length < list.now.length) put(list, kept);
      kept.forEach((child, i) => {
        open.push(placeOf(list, String(i), child));
      });
    }
  }
}

/** Leaves out the rules of a role whose own `when` is not met or whose type is not there. */
function leaveOutRules(role: unknown, body: Place, met: Met, types: ReadonlySet<unknown>): void {
  const rules = own(body.now, 'rules');
  if (!isPlain(rules)) return;
  const all = Object.entries(rules);
  const kept = all.filter(([typeId]) => types.has(typeId) && met(`${String(role)}:${typeId}`));
  if (kept.length < all.length) put(placeOf(body, 'rules', rules), Object.fromEntries(kept));
}

// ---------- step 2: the options that come from packs ----------

const sameText = (a: unknown, b: Record<string, unknown>): boolean =>
  isPlain(a) &&
  Object.keys(a).length === Object.keys(b).length &&
  Object.entries(b).every(([language, text]) => own(a, language) === text);

/** The classes of the packs, the active one first, then the options of the layer no pack named. */
function classOptions(mine: unknown[], packs: readonly (IndustryPack | null)[]): unknown[] {
  const named = new Map<unknown, Record<string, unknown>>();
  for (const pack of packs) {
    for (const unitClass of listOf(own(own(pack, 'unit'), 'classes'))) {
      const [id, name] = [own(unitClass, 'key'), own(unitClass, 'name')];
      if (typeof id === 'string' && isPlain(name) && !named.has(id)) named.set(id, name);
    }
  }
  const before = new Map(mine.map((option) => [own(option, 'id'), option]));
  return [
    ...[...named].map(([id, name]) => {
      const option = before.get(id);
      return sameText(own(option, 'label'), name) ? option : { id, label: { ...name } };
    }),
    ...mine.filter((option) => !named.has(own(option, 'id'))),
  ];
}

/** The states of the layer; the name the first pack has for one is laid over its label. */
function stateOptions(mine: unknown[], packs: readonly (IndustryPack | null)[]): unknown[] {
  const names = packs.map((pack) => own(own(own(pack, 'unit'), 'states'), 'words'));
  return mine.map((option) => {
    const [id, label] = [own(option, 'id'), own(option, 'label')];
    if (typeof id !== 'string' || !isPlain(option) || !isPlain(label)) return option;
    const name = names.map((words) => own(words, id)).find(isPlain);
    const laid = { ...label, ...name };
    return sameText(label, laid) ? option : { ...option, label: laid };
  });
}

const OPTIONS = new Map<unknown, typeof classOptions>([
  ['unit.classes', classOptions],
  ['unit.states', stateOptions],
]);

function fillOptions(body: Place, list: unknown, packs: readonly (IndustryPack | null)[]): void {
  const optionsFrom = OPTIONS.get(list);
  if (!optionsFrom) return;
  const given = own(body.now, 'options');
  const mine = listOf(given);
  const filled = optionsFrom(mine, packs);
  if (filled.length !== mine.length || filled.some((option, i) => option !== mine[i])) {
    put(placeOf(body, 'options', given), filled);
  }
}

// ---------- step 3: the words ----------

const PLACEHOLDER = '$t(words:';
/** The language of a text in `settings` that stands in no language map. */
const PLAIN_LANGUAGE = 'en';
/** The most characters of a workflow's description; every other language map takes `TEXT_MAX`. */
const DESCRIPTION_MAX = 1000;
/** The text with its words in; `max` is the most characters its place takes. */
type MakeText = (text: string, language: string, max: number) => string;

function textMaker(pack: IndustryPack | null): (fault: () => void) => MakeText {
  // The words of the active pack, then the neutral ones; each language is made once, when needed.
  const sources = [pack, null].map((from) => {
    const made = new Map<string, Words>();
    return (language: string): Words => {
      const words = made.get(language) ?? wordsFor(from, language);
      made.set(language, words);
      return words;
    };
  });
  return (fault) => (text, language, max) => {
    if (!text.includes(PLACEHOLDER)) return text;
    for (const wordsIn of sources) {
      try {
        const made = resolveWords(text, wordsIn(language));
        // `parseConfigDoc` refuses a longer one, and publishing counted each word with 40 (§9.4).
        if (made.length <= max || [...made].length <= max) return made;
      } catch {
        // Told below: a text is never a reason to throw.
      }
      fault();
    }
    return text;
  };
}

/** Puts the words into the language maps of an object and into the settings of its nodes. */
function putWords(kind: string, body: Place, make: MakeText): void {
  if (!isPlain(body.now)) return;
  const maps = new Set(languageMapsOf({ kind, body: body.now }));
  const description = kind === 'workflow' ? own(body.now, 'description') : undefined;
  const settings = new Set(
    kind === 'page' ? nodesIn(body.now).map((node) => own(node, 'settings')) : [],
  );
  const open: { place: Place; inSettings: boolean }[] = [{ place: body, inSettings: false }];
  for (let next = open.pop(); next !== undefined; next = open.pop()) {
    const { place } = next;
    const value = place.now;
    if (typeof value !== 'object' || value === null) continue;
    const isMap = maps.has(value);
    const inSettings = next.inSettings || settings.has(value);
    const byLanguage = isMap || (inSettings && isLanguageMap(value));
    const mapMax = value === description ? DESCRIPTION_MAX : TEXT_MAX;
    const max = isMap ? mapMax : Number.POSITIVE_INFINITY;
    for (const [key, member] of Object.entries(value)) {
      const at = placeOf(place, key, member);
      if (typeof member !== 'string') open.push({ place: at, inSettings });
      else if (byLanguage || inSettings) {
        const text = make(member, byLanguage ? key : PLAIN_LANGUAGE, max);
        if (text !== member) put(at, text);
      }
    }
  }
}

// ---------- the layers ----------

/**
 * The layers with the documents a company sees, in the order given (§3.7). `raw` are the layers of
 * all its pins: which modules and packs are among them decides everything. `onFault` is told, at
 * most once per layer, that a text could not be made with the words of the pack: it then has the
 * neutral ones, which are never longer than their placeholders.
 */
export function composeLayers(
  raw: readonly RawLayer[],
  onFault?: (fault: ComposeFault) => void,
): ComposedLayer[] {
  const modules = new Set<unknown>(raw.filter((l) => l.kind === 'module').map((l) => l.key));
  // The active pack first, then the earlier ones from the newest to the oldest.
  const packs = raw
    .filter((l) => l.kind === 'pack')
    .map((l) => l.pack)
    .reverse();
  const types = new Set<unknown>();
  for (const layer of raw) {
    const met = metBy(layer, modules);
    for (const object of objectsOf(layer)) {
      const id = own(object, 'id');
      if (own(object, 'kind') === 'record_type' && met(String(id))) types.add(id);
    }
  }
  const makerFor = textMaker(packs[0] ?? null);

  const compose = (layer: RawLayer): ComposedLayer => {
    const { manifest } = layer;
    const isPack = layer.kind === 'pack';
    if (!isPack && !isPlain(manifest)) return layer;
    const met = metBy(layer, modules);
    const options = own(manifest, 'options');
    let told = false;
    const composeObject = (object: unknown): unknown => {
      const [id, kind] = [String(own(object, 'id')), own(object, 'kind')];
      const top = topOf(object);
      const body = placeOf(top, 'body', own(object, 'body'));
      if (kind === 'page') leaveOutNodes(body, met);
      if (kind === 'role') leaveOutRules(id, body, met, types);
      // The words before the options, so that what a pack put in is not looked at again: only the
      // layer's own labels can hold a placeholder of ours.
      if (own(manifest, 'words') === true) {
        const tell = (): void => {
          if (told) return;
          told = true;
          onFault?.({ templateId: layer.templateId, version: layer.version, objectId: id });
        };
        putWords(String(kind), body, makerFor(tell));
      }
      if (kind === 'field') fillOptions(body, own(options, id), packs);
      return top.now;
    };
    const given = objectsOf(layer);
    const stay = (object: unknown): boolean =>
      met(String(own(object, 'id'))) &&
      !(
        isPack &&
        own(object, 'kind') === 'field' &&
        !types.has(own(own(object, 'body'), 'typeId'))
      );
    const objects = given.filter(stay).map((o) => (isPack ? o : composeObject(o)));
    if (objects.length === given.length && objects.every((o, i) => o === given[i])) return layer;
    return { ...layer, doc: { ...(layer.doc as object), objects } };
  };
  return raw.map(compose);
}
