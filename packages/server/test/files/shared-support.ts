// Helpers of the tests of shared reading (TLFCS07): the spellings of a key `readShared` must
// refuse, and an S3 bucket kept in memory that records every command.
import { posix } from 'node:path';
import {
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
} from '@aws-sdk/client-s3';
import type { S3Like } from '../../src/adapters/object-store.ts';

/** A key of the right form, as the catalogue uses it. */
export const GOOD_KEY = 'p/finder/places/2026-12-17.0/no/index.json.gz';
const F = 'p/finder/';

export interface RefusedKey {
  name: string;
  key: unknown;
}

/** Every refused spelling; those that lead somewhere lead to `target`, the key of a tenant's file. */
export function refusedKeys(target: string): RefusedKey[] {
  const spelled: Record<string, unknown> = {
    // the tenant's key itself
    'a tenant key': target,
    'a tenant key after a slash': `/${target}`,
    'a tenant key after ./': `./${target}`,
    'a tenant key in capitals': target.toUpperCase(),
    'the folder of all tenants': 't/',
    // out of the folder with dots
    'dots to the root': `${F}../../${target}`,
    'dots one level up': `${F}../${target}`,
    'dots after a folder': `${F}x/../../../${target}`,
    'dots in the middle of the prefix': `p/finder/../finder/../../${target}`,
    'dots before the prefix': '../p/finder/x',
    'many dots': `${F}${'../'.repeat(12)}${target}`,
    'dots with a semicolon': `${F}..;/..;/${target}`,
    'dots alone': `${F}..`,
    'dots at the end': `${F}x/..`,
    'three dots': `${F}.../x`,
    'dots inside a part': `${F}a..b`,
    'dots at the end of a part': `${F}a../b`,
    'one dot': `${F}.`,
    'one dot as a part': `${F}./x`,
    'a hidden file': `${F}.env`,
    'a part that starts with a dash': `${F}-x`,
    'a part that starts with an underscore': `${F}_x`,
    // slashes and the prefix
    empty: '',
    'one slash': '/',
    'the folder without a slash': 'p/finder',
    'the folder': F,
    'a slash at the end': `${GOOD_KEY}/`,
    'a slash at the start': `/${GOOD_KEY}`,
    'two slashes at the start': `//${GOOD_KEY}`,
    'two slashes in the prefix': 'p//finder/x',
    'two slashes after the prefix': `${F}/${target}`,
    'two slashes between parts': `${F}x//y`,
    'a capital P': 'P/finder/x',
    'a capital F': 'p/Finder/x',
    'a longer folder name': 'p/finderx/y',
    'another folder of p': 'p/other/x',
    'the prefix further in': `x/${GOOD_KEY}`,
    'the prefix after ./': `./${GOOD_KEY}`,
    // encodings
    'encoded dots': `${F}%2e%2e/%2e%2e/${target}`,
    'encoded dots in capitals': `${F}%2E%2E/%2E%2E/${target}`,
    'half encoded dots': `${F}.%2e/%2e./${target}`,
    'encoded slashes': `${F}..%2f..%2f${target}`,
    'dots and slashes encoded': `${F}%2e%2e%2f%2e%2e%2f${target}`,
    'encoded twice': `${F}%252e%252e%252f%252e%252e%252f${target}`,
    'overlong encoded dots': `${F}%c0%ae%c0%ae/%c0%ae%c0%ae/${target}`,
    'an encoded prefix': 'p%2ffinder%2fx',
    'an encoded letter': '%70/finder/x',
    'an encoded null': `${F}x%00`,
    'dots as HTML': `${F}&#46;&#46;/&#46;&#46;/${target}`,
    'dots as an escape': `${F}\\u002e\\u002e/${target}`,
    // backslashes
    'backslashes for slashes': 'p\\finder\\x',
    'a backslash after the prefix': 'p/finder\\x',
    'dots with backslashes': `${F}..\\..\\${target}`,
    'a backslash in a part': `${F}x\\y`,
    // look-alikes and characters that do not show
    'wide dots': `${F}\uff0e\uff0e/\uff0e\uff0e/${target}`,
    'one dot leaders': `${F}\u2024\u2024/\u2024\u2024/${target}`,
    'two dot leaders': `${F}\u2025/\u2025/${target}`,
    'wide slashes': `${F}..\uff0f..\uff0f${target}`,
    'a fraction slash': 'p\u2044finder\u2044x',
    'a division slash': 'p\u2215finder\u2215x',
    'a Cyrillic p': '\u0440/finder/x',
    'a Cyrillic i': 'p/f\u0456nder/x',
    'a wide p': '\uff50/finder/x',
    'an fi ligature': 'p/\ufb01nder/x',
    'an accented letter': `${F}\u00e9`,
    'a combining accent': `${F}e\u0301`,
    'a wide digit': `${F}\uff11`,
    'a zero width space': `${F}x\u200b`,
    'a byte order mark': `\ufeff${GOOD_KEY}`,
    'a turned direction': `${F}\u202ex`,
    'half a surrogate pair': `${F}\ud800`,
    // control characters and spaces
    'a null at the end': `${GOOD_KEY}\0`,
    'a null and a tenant key': `${GOOD_KEY}\0/../../${target}`,
    'a null at the start': `\0${GOOD_KEY}`,
    'a tenant key and a null': `${target}\0${GOOD_KEY}`,
    'a line break at the end': `${GOOD_KEY}\n`,
    'a carriage return at the end': `${GOOD_KEY}\r\n`,
    'a line break at the start': `\n${GOOD_KEY}`,
    'a tenant key on a second line': `${GOOD_KEY}\n${target}`,
    'a tenant key on a first line': `${target}\n${GOOD_KEY}`,
    'a line separator at the end': `${GOOD_KEY}\u2028`,
    'a space at the end': `${GOOD_KEY} `,
    'a space at the start': ` ${GOOD_KEY}`,
    'a space inside': `${F}a b`,
    'a tab at the end': `${GOOD_KEY}\t`,
    // other addresses
    'a query': `${GOOD_KEY}?versionId=1`,
    'a fragment': `${GOOD_KEY}#x`,
    'a star': `${F}*`,
    'a home folder': `~/${GOOD_KEY}`,
    'an S3 address': `s3://bucket/${target}`,
    'a file address': `file:///${target}`,
    'a drive letter': `C:/${GOOD_KEY}`,
    // too long
    'a part of 81 characters': `${F}${'a'.repeat(81)}`,
    'seven parts': `${F}1/2/3/4/5/6/7`,
    '301 characters': `${F}${['a', 'b', 'c'].map((c) => c.repeat(80)).join('/')}/${'d'.repeat(49)}`,
    'a very long key': `${F}${'a/'.repeat(50_000)}a`,
    // not a string
    undefined: undefined,
    null: null,
    'a number': 7,
    'not a number': Number.NaN,
    'a truth value': true,
    'a big number': 1n,
    'a symbol': Symbol(GOOD_KEY),
    'a function': () => GOOD_KEY,
    'a String object': new String(GOOD_KEY),
    'an array of a good key': [GOOD_KEY],
    'an array of a tenant key': [target],
    'the bytes of a key': Buffer.from(GOOD_KEY),
    'an object with toString': { toString: () => GOOD_KEY },
    'an object with a primitive': { [Symbol.toPrimitive]: () => GOOD_KEY },
    'an object that changes its text': changing(GOOD_KEY, target),
    'an object that looks like a string': {
      length: 5,
      includes: () => false,
      toString: () => target,
    },
    'an object reference': { tenantId: target.split('/')[1], fileId: target.split('/')[2] },
    'an address object': new URL(`https://host.invalid/${target}`),
  };
  return Object.entries(spelled).map(([name, key]) => ({ name, key }));
}

/** An object whose text is `first` when it is asked once and `then` ever after. */
function changing(first: string, then: string): { toString(): string } {
  let asked = 0;
  return { toString: () => (asked++ === 0 ? first : then) };
}

/** An S3 error as the client throws it, with an address in its message that must not get out. */
export const s3Error = (name: string, status?: number): Error =>
  Object.assign(new Error('https://bucket.s3.amazonaws.com/t/secret?X-Amz-Signature=secret'), {
    name,
    ...(status ? { $metadata: { httpStatusCode: status } } : {}),
  });

/** What the most forgiving store would make of a key: decoded, folded, normalised, trimmed. */
export function forgivingKey(key: unknown): string {
  let text = String(key).normalize('NFKC');
  for (let i = 0; i < 2; i++) {
    try {
      text = decodeURIComponent(text);
    } catch {
      break;
    }
  }
  const plain = text.replaceAll('\\', '/').replaceAll('\0', '').trim().toLowerCase();
  return posix.normalize(plain).replace(/^(\.\.?\/|\/)+/, '');
}

export interface MemoryBucket extends S3Like {
  objects: Map<string, Uint8Array>;
  sent: { name: string; input: Record<string, unknown> }[];
}

/** A bucket in memory that keeps S3's rules for ranges; `keyOf` is how it reads a key. */
export function memoryBucket(keyOf: (key: unknown) => string = String): MemoryBucket {
  const objects = new Map<string, Uint8Array>();
  const sent: MemoryBucket['sent'] = [];
  return {
    objects,
    sent,
    async send(command) {
      const given = command as {
        constructor: { name: string };
        input: Record<string, unknown>;
      };
      sent.push({ name: given.constructor.name, input: given.input });
      if (command instanceof GetObjectCommand) {
        const bytes = objects.get(keyOf(command.input.Key));
        if (!bytes) throw s3Error('NoSuchKey', 404);
        const range = /^bytes=(\d+)-(\d+)$/.exec(command.input.Range ?? '');
        if (range && Number(range[1]) >= bytes.byteLength) throw s3Error('InvalidRange', 416);
        const part = range ? bytes.slice(Number(range[1]), Number(range[2]) + 1) : bytes;
        return { Body: { transformToByteArray: async () => part } };
      }
      if (command instanceof PutObjectCommand) {
        objects.set(String(command.input.Key), new Uint8Array(command.input.Body as Uint8Array));
        return {};
      }
      if (command instanceof ListObjectsV2Command) {
        const prefix = command.input.Prefix ?? '';
        const keys = [...objects.keys()].filter((k) => k.startsWith(prefix));
        return { Contents: keys.map((Key) => ({ Key })), IsTruncated: false };
      }
      if (command instanceof DeleteObjectsCommand) {
        for (const { Key } of command.input.Delete?.Objects ?? []) objects.delete(String(Key));
        return {};
      }
      throw s3Error('NotImplemented', 501);
    },
  };
}
