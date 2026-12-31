// The zip of a Word file: what it unpacks to is counted before a part of it is read, and what
// Word would open is told from what only stands in the bytes
// (docs/design/part-40-documents.md 10.1, D14).
import { Unzip, UnzipInflate, unzipSync } from 'fflate';
import type { DocLimits } from './limits.ts';
import { type Budget, Stop, walk } from './word-xml.ts';

/** So much goes to the unpacker at once: it can become a thousand times as much. */
const STEP = 16_384;

/** Parts that are unpacked together. */
const AT_ONCE = 100;

/** Names of parts are the same in small and in capital letters. */
const keyOf = (name: string): string =>
  name.replaceAll('\\', '/').replace(/^\/+/, '').toLowerCase();

interface Relation {
  /** The end of its type: `styles`, `header`. */
  type: string;
  /** The key of the part. */
  target: string;
}

export class WordFile {
  readonly #bytes: Uint8Array;
  /** Bytes each entry really unpacks to, by its key. */
  readonly #sizes = new Map<string, number>();
  readonly #budget: Budget;

  /** Unpacks everything once and keeps none of it. */
  constructor(
    bytes: Uint8Array,
    { maxEntries, maxUnpackedBytes }: Pick<DocLimits, 'maxEntries' | 'maxUnpackedBytes'>,
    budget: Budget,
  ) {
    this.#bytes = bytes;
    this.#budget = budget;
    let left = maxUnpackedBytes;
    const unzip = new Unzip((file) => {
      const key = keyOf(file.name);
      if (this.#sizes.size === maxEntries) throw new Stop('unpacked_too_large');
      if (this.#sizes.has(key)) throw new Stop('corrupt');
      this.#sizes.set(key, 0);
      file.ondata = (error, data) => {
        // What is thrown in here comes back as `error`.
        if (error) throw error instanceof Stop ? error : new Stop('corrupt');
        left -= data.length;
        if (left < 0) throw new Stop('unpacked_too_large');
        this.#sizes.set(key, (this.#sizes.get(key) as number) + data.length);
      };
      file.start();
    });
    unzip.register(UnzipInflate);
    for (let at = 0; at < bytes.length; at += STEP) {
      unzip.push(bytes.subarray(at, at + STEP), at + STEP >= bytes.length);
    }
    // The entries were found where they stand; Word goes by the list at the end of the zip. A file
    // in which the two differ shows one thing to a person and another to us.
    const listed = new Set<string>();
    unzipSync(bytes, {
      filter: ({ name }) => {
        const key = keyOf(name);
        if (listed.has(key) || !this.#sizes.has(key)) throw new Stop('corrupt');
        listed.add(key);
        return false;
      },
    });
    if (listed.size !== this.#sizes.size) throw new Stop('corrupt');
  }

  /** The bytes of a part, as the list at the end of the zip gives them; null when there is none. */
  part(key: string): Uint8Array | null {
    for (const [, bytes] of this.parts([key])) return bytes;
    return null;
  }

  /** The parts of different `keys` that there are, in this order. The list of the zip is gone
   * through once for a hundred of them: a file can have 2,000. */
  *parts(keys: string[]): Generator<[key: string, bytes: Uint8Array], void> {
    const there = keys.filter((key) => this.#sizes.has(key));
    for (let at = 0; at < there.length; at += AT_ONCE) {
      const wanted = new Set(there.slice(at, at + AT_ONCE));
      const files = unzipSync(this.#bytes, {
        filter: ({ name, originalSize }) => {
          const key = keyOf(name);
          if (!wanted.has(key)) return false;
          // `fflate` makes room for the size the zip states, so that must be the real one.
          if (originalSize !== this.#sizes.get(key)) throw new Stop('corrupt');
          return true;
        },
      });
      const found = new Map(Object.entries(files).map(([name, bytes]) => [keyOf(name), bytes]));
      for (const key of wanted) {
        const bytes = found.get(key) as Uint8Array;
        if (bytes.length !== this.#sizes.get(key)) throw new Stop('corrupt');
        yield [key, bytes];
      }
    }
  }

  /** Where the relations of a part lead, by their ids; not those that lead out of the file. */
  relations(key: string): Map<string, Relation> {
    const relations = new Map<string, Relation>();
    const slash = key.lastIndexOf('/') + 1;
    const bytes = this.part(`${key.slice(0, slash)}_rels/${key.slice(slash)}.rels`);
    if (!bytes) return relations;
    walk(bytes, this.#budget, {
      open: (element) => {
        if (element.name !== 'rels:Relationship') return;
        const { Id: id, Type: type, Target: target, TargetMode: mode } = element.attributes;
        if (!id || !type || !target || mode?.toLowerCase() === 'external') return;
        const base = `file:///${key}`;
        let path: string;
        try {
          // Not the static check of `URL`: Node 22 answers it wrongly once its call is optimised.
          path = new URL(target, base).pathname;
        } catch {
          return;
        }
        try {
          path = decodeURIComponent(path);
        } catch {
          // A per cent sign that stands for itself.
        }
        relations.set(id, { type: type.slice(type.lastIndexOf('/') + 1), target: keyOf(path) });
      },
    });
    return relations;
  }
}

/** The bytes of one entry in the list of a compound file; every sector begins at a multiple. */
const ENTRY = 128;
const COMPOUND = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const PROTECTED = 'EncryptedPackage';

/** An Office file with a password: a compound file with the entry `EncryptedPackage`. */
export function isProtected(bytes: Uint8Array): boolean {
  if (COMPOUND.some((byte, i) => bytes[i] !== byte)) return false;
  const name = Uint8Array.from(
    [...`${PROTECTED}\0`].flatMap((letter) => [letter.charCodeAt(0), 0]),
  );
  for (let at = ENTRY * 4; at + ENTRY <= bytes.length; at += ENTRY) {
    // Its name in two bytes a letter, then how many bytes that name takes.
    if (bytes[at + 64] === name.length && name.every((byte, i) => bytes[at + i] === byte)) {
      return true;
    }
  }
  return false;
}
