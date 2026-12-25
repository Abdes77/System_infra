// Anything handed in as a document, read into a `PostDoc` that can be trusted in form, or named as
// malformed (TPO9S06a). Only own data members are read, never a getter; the walk is that of the type
// and never goes deeper, so a cycle or a very deep value is only a wrong value.
import type { PostChannel, PostClaim, PostDoc, ShapeWishes } from '../doc.ts';

export interface DocFault {
  /** The channel that is left out for it; null: the whole document is refused. */
  channelId: string | null;
  /** Dot separated; '' is the document itself, also when it is larger than all may be. */
  path: string;
}
export interface ReadDoc {
  doc: PostDoc | null;
  faults: DocFault[];
}
export interface ReadInOrder extends ReadDoc {
  /** The ids of all channels handed in, those left out among them, in their order. */
  order: string[];
}

const MOST = {
  bytes: 262_144,
  key: 200,
  body: 100_000,
  text: 10_000,
  channels: 50,
  mediaIds: 100,
  claims: 200,
  facts: 100,
  entries: 100,
  hashtags: 200,
} as const;
/** Faults named at most, for the document and for each channel: the answer stays small. */
const NAMED = { doc: 50, channel: 10 } as const;
const REFUSED_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);

/** Thrown when the document is larger than all may be, to end the reading at once. */
const TOO_LARGE = new Error('too large');

/** Where faults go: those of the document, or those of one channel. */
interface Sink {
  channelId: string | null;
  faults: DocFault[];
  bad: boolean;
  most: number;
}

/** What is left of the bytes; every value read is counted as JSON writes it. */
interface Budget {
  left: number;
}

type Read<T> = (value: unknown, path: string) => T;

function reader(sink: Sink, budget: Budget) {
  const spend = (bytes: number) => {
    budget.left -= bytes;
    if (budget.left < 0) throw TOO_LARGE;
  };

  const fault = (path: string) => {
    sink.bad = true;
    // A value wrong in two ways is one fault.
    if (sink.faults.at(-1)?.path === path) return;
    if (sink.faults.length < sink.most) sink.faults.push({ channelId: sink.channelId, path });
  };

  /** The bytes of `value` between quotes. */
  const spendText = (value: string) => {
    // No sign takes less than one byte: what cannot fit is not read through.
    if (value.length > budget.left) throw TOO_LARGE;
    let bytes = 2;
    for (let i = 0; i < value.length; i += 1) {
      const unit = value.charCodeAt(i);
      if (unit === 0x22 || unit === 0x5c) bytes += 2;
      else if (unit < 0x20) bytes += '\b\t\n\f\r'.includes(value[i] as string) ? 2 : 6;
      else if (unit < 0x80) bytes += 1;
      else if (unit < 0x800) bytes += 2;
      else if (unit < 0xd800 || unit > 0xdfff) bytes += 3;
      else if (unit < 0xdc00 && (value.charCodeAt(i + 1) & 0xfc00) === 0xdc00) {
        bytes += 4;
        i += 1;
      } else bytes += 6;
    }
    spend(bytes);
  };

  const text =
    (most: number, least = 0): Read<string> =>
    (value, path) => {
      if (typeof value !== 'string') {
        fault(path);
        return '';
      }
      spendText(value);
      if (value.length > most || value.length < least) fault(path);
      return value;
    };
  const id: Read<string> = (value, path) => {
    const read = text(MOST.key, 1)(value, path);
    if (REFUSED_KEYS.has(read)) fault(path);
    return read;
  };
  const orNull: Read<string | null> = (value, path) => {
    if (value !== null) return text(MOST.text)(value, path);
    spend(4);
    return null;
  };
  const truth: Read<boolean> = (value, path) => {
    if (typeof value !== 'boolean') fault(path);
    spend(value === true ? 4 : 5);
    return value === true;
  };

  const join = (path: string, key: PropertyKey): string => {
    const name = String(key).slice(0, MOST.key);
    return path === '' ? name : `${path}.${name}`;
  };

  /** The own keys of a plain object, or null (and a fault) for anything else. */
  const keysOf = (value: unknown, path: string): (string | symbol)[] | null => {
    try {
      if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
        const prototype = Object.getPrototypeOf(value);
        if (prototype === Object.prototype || prototype === null) return Reflect.ownKeys(value);
      }
    } catch {
      // A proxy whose traps throw.
    }
    fault(path);
    return null;
  };

  /** The own, enumerable data member `key`, or null. */
  const member = (from: object, key: string): { value: unknown } | null => {
    try {
      const own = Object.getOwnPropertyDescriptor(from, key);
      if (own?.enumerable && 'value' in own) return { value: own.value };
    } catch {
      // A proxy whose traps throw.
    }
    return null;
  };

  /** An object with exactly these members, read in the order given. */
  const shape = <T extends object>(
    value: unknown,
    path: string,
    members: { [K in keyof T]: Read<T[K]> },
  ): T => {
    const out: Record<string, unknown> = {};
    const keys = keysOf(value, path);
    if (keys === null) return out as T;
    for (const key of keys) {
      if (typeof key !== 'string' || !Object.hasOwn(members, key)) fault(join(path, key));
    }
    spend(1);
    for (const [key, read] of Object.entries(members) as [string, Read<unknown>][]) {
      const at = join(path, key);
      const found = member(value as object, key);
      if (found === null) {
        fault(at);
        continue;
      }
      spendText(key);
      spend(2);
      out[key] = read(found.value, at);
    }
    return out as T;
  };

  /** An object by key, at most `most` of them. */
  const record = <T>(most: number, read: (value: unknown, path: string, key: string) => T) => {
    return (value: unknown, path: string): Record<string, T> => {
      const out: Record<string, T> = {};
      const keys = keysOf(value, path);
      if (keys === null) return out;
      if (keys.length > most) {
        fault(path);
        return out;
      }
      spend(keys.length === 0 ? 2 : 1);
      for (const key of keys) {
        const at = join(path, key);
        if (typeof key !== 'string') {
          fault(at);
          continue;
        }
        spendText(key);
        spend(2);
        // No data member: `read` names the fault, so that of a channel stays with the channel.
        const entry = read(member(value as object, key)?.value, at, key);
        // `__proto__` would set the prototype and not a member.
        if (entry !== undefined && !REFUSED_KEYS.has(key)) out[key] = entry;
      }
      return out;
    };
  };
  /** A record whose keys are ids. */
  const byId = <T>(most: number, read: Read<T>) =>
    record(most, (value, path, key) => {
      if (key.length < 1 || key.length > MOST.key || REFUSED_KEYS.has(key)) fault(path);
      return read(value, path);
    });

  const list =
    <T>(most: number, read: Read<T>): Read<T[]> =>
    (value, path) => {
      const out: T[] = [];
      try {
        if (!Array.isArray(value)) {
          fault(path);
          return out;
        }
        const length: unknown = Object.getOwnPropertyDescriptor(value, 'length')?.value;
        if (typeof length !== 'number' || !(length >= 0 && length <= most)) {
          fault(path);
          return out;
        }
        // Its indexes and `length`, and no member besides.
        for (const key of Reflect.ownKeys(value)) {
          const index = typeof key === 'string' ? Number(key) : -1;
          const isIndex = Number.isInteger(index) && index >= 0 && index < length;
          if (key !== 'length' && !(isIndex && String(index) === key)) fault(join(path, key));
        }
        spend(length === 0 ? 2 : 1);
        for (let i = 0; i < length; i += 1) {
          const at = join(path, i);
          const found = member(value, String(i));
          spend(1);
          if (found === null) fault(at);
          else out.push(read(found.value, at));
        }
      } catch (error) {
        if (error === TOO_LARGE) throw error;
        // A proxy whose traps throw.
        fault(path);
      }
      return out;
    };

  return { spend, fault, text, id, orNull, truth, shape, record, byId, list };
}

type Reader = ReturnType<typeof reader>;

function wish(r: Reader): Read<'crop' | 'ground'> {
  return (value, path) => {
    const read = r.text(MOST.text)(value, path);
    if (read !== 'crop' && read !== 'ground') r.fault(path);
    return read === 'ground' ? 'ground' : 'crop';
  };
}

function channelAt(r: Reader, value: unknown, path: string): PostChannel {
  return r.shape<PostChannel>(value, path, {
    text: r.text(MOST.body),
    title: r.orNull,
    link: r.orNull,
    linkTitle: r.orNull,
    mediaIds: r.list(MOST.mediaIds, r.id),
    wishes: r.byId(MOST.entries, wish(r)) as Read<ShapeWishes>,
    options: r.byId(MOST.entries, r.text(MOST.text)),
  });
}

/** `readDoc`, and in which order the channels stood. */
export function readInOrder(input: unknown): ReadInOrder {
  const budget: Budget = { left: MOST.bytes };
  const top: Sink = { channelId: null, faults: [], bad: false, most: NAMED.doc };
  const inChannels: DocFault[] = [];
  const order: string[] = [];
  const r = reader(top, budget);

  const channel = (value: unknown, path: string, key: string): PostChannel | undefined => {
    const channelId = key.slice(0, MOST.key);
    order.push(channelId);
    const sink: Sink = { channelId, faults: [], bad: false, most: NAMED.channel };
    const own = reader(sink, budget);
    if (key.length < 1 || key.length > MOST.key || REFUSED_KEYS.has(key)) own.fault(path);
    const read = channelAt(own, value, path);
    inChannels.push(...sink.faults);
    return sink.bad ? undefined : read;
  };

  let doc: PostDoc | null = null;
  try {
    const read = r.shape<PostDoc>(input, '', {
      format: (value, path) => {
        if (value !== 1) r.fault(path);
        r.spend(1);
        return 1;
      },
      language: r.text(MOST.text),
      base: (value, path) =>
        r.shape<PostDoc['base']>(value, path, {
          text: r.text(MOST.body),
          link: r.orNull,
          hashtags: r.list(MOST.hashtags, r.text(MOST.text)),
          mediaIds: r.list(MOST.mediaIds, r.id),
          alt: r.byId(MOST.entries, r.text(MOST.text)),
        }),
      channels: r.record(MOST.channels, channel) as Read<PostDoc['channels']>,
      claims: r.list(MOST.claims, (value, path) =>
        r.shape<PostClaim>(value, path, {
          quote: r.text(MOST.text),
          facts: r.list(MOST.facts, r.id),
        }),
      ),
      ai: (value, path) =>
        r.shape<PostDoc['ai']>(value, path, { text: r.truth, pictures: r.truth }),
    });
    if (!top.bad) doc = read;
  } catch {
    // `TOO_LARGE`; anything else that threw is also a document that could not be read.
    top.faults.push({ channelId: null, path: '' });
  }
  return { doc, faults: [...top.faults, ...inChannels], order };
}

/**
 * The document in `input` as a new object. A fault in one channel leaves that channel out; a fault
 * anywhere else, or too many bytes, leaves no document. Never throws.
 */
export function readDoc(input: unknown): ReadDoc {
  const { doc, faults } = readInOrder(input);
  return { doc, faults };
}
