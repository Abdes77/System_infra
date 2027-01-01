// What the bundle half of KWS7 (./kws7-bundle.mjs) compares. Pure.
//
// A track registers its feature keys in packages/config/src/feature-keys.ts, and the client app loads
// that list first: this is a rule of the repository, not code of the websites. So the client is also
// built without exactly the keys the track registered, and that build must be the one of the merge
// base: the same text in every file but the text catalogs (`comparedFiles`), save the names the
// bundler makes from what stands in them.
import { createHash } from 'node:crypto';

/** The list of the keys, from the root of the repository. */
export const KEYS_FILE = 'packages/config/src/feature-keys.ts';

const KEY_LINE = /^\s*'([^']+)',$/;

/** The keys `diff`, the unified diff of `KEYS_FILE`, registers: not one that only changes its place. */
export function addedKeys(diff) {
  const keysAfter = (sign) =>
    diff
      .split('\n')
      .filter((line) => line.startsWith(sign))
      .map((line) => KEY_LINE.exec(line.slice(1))?.[1])
      .filter((key) => key !== undefined);
  const gone = new Set(keysAfter('-'));
  return keysAfter('+').filter((key) => !gone.has(key));
}

/** `source`, the text of `KEYS_FILE`, without the lines of `keys`; each must stand in it once. */
export function withoutKeys(source, keys) {
  const lines = source.split('\n');
  for (const key of keys) {
    const at = lines.flatMap((line, i) => (KEY_LINE.exec(line)?.[1] === key ? [i] : []));
    if (at.length !== 1) throw new Error(`${KEYS_FILE} has the key ${key} ${at.length} times`);
    lines.splice(at[0], 1);
  }
  return lines.join('\n');
}

/** What the build writes for its own tools; no browser asks for it. */
const FOR_TOOLS = new Set(['.vite/manifest.json', 'bundle-report.json']);

/**
 * Which of `paths`, every file of a build from its folder, are compared, `[{ path, file }]`, `file` the
 * name `textsOf` takes: the page `index.html`, the service worker and the chat as well as the assets.
 * Not the text catalogs (`locales/`), into which each track writes its words by a rule of the
 * repository; the client loads the English one first, so how much that grew is told beside.
 */
export const comparedFiles = (paths) =>
  paths
    .filter((path) => !FOR_TOOLS.has(path) && !path.startsWith('locales/'))
    .map((path) => ({ path, file: path.replace(/^assets\//, '') }));

const sha256 = (text) => createHash('sha256').update(text, 'latin1').digest('hex');
/** `index-BUyzg5I3.js` gives `index-*.js`: the eight letters come from what stands in the file. */
const plain = (file) => file.replace(/-[\w-]{8}(\.\w+)$/, '-*$1');
const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * What each built file says: `files` is `[{ file, bytes }]`, the answer `[{ name, bytes, sha256 }]`,
 * with the number of its bytes and the digest of its text in which every file is called by its plain
 * name. Where several have one plain name, a mention also says which of them is meant.
 */
export function textsOf(files) {
  const names = files.map(({ file }) => file).toSorted((a, b) => b.length - a.length);
  const any = new RegExp(names.map(escaped).join('|'), 'g');
  const read = files.map(({ file, bytes }) => ({ file, bytes, text: bytes.toString('latin1') }));
  const digests = new Map(
    read.map(({ file, text }) => [file, sha256(text.replace(any, (name) => plain(name)))]),
  );
  const shared = (file) => names.filter((other) => plain(other) === plain(file)).length > 1;
  const called = new Map(
    names.map((file) => [file, shared(file) ? `${plain(file)}#${digests.get(file)}` : plain(file)]),
  );
  return read.map(({ file, bytes, text }) => ({
    name: plain(file),
    bytes: bytes.length,
    sha256: sha256(text.replace(any, (name) => called.get(name))),
  }));
}

/** The files that differ between two answers of `textsOf`, in words; empty when none does. */
export function differencesOf(base, now) {
  const words = [];
  for (const name of new Set([...base, ...now].map((one) => one.name).toSorted())) {
    const left = base.filter((one) => one.name === name);
    const added = [];
    for (const one of now.filter((other) => other.name === name)) {
      const same = left.findIndex((other) => other.sha256 === one.sha256);
      if (same === -1) added.push(one);
      else left.splice(same, 1);
    }
    for (const one of added) {
      const before = left.shift();
      words.push(
        before
          ? `${name} has another text (${one.bytes} bytes, ${before.bytes} before)`
          : `${name} is new (${one.bytes} bytes)`,
      );
    }
    for (const one of left) words.push(`${name} is gone (${one.bytes} bytes)`);
  }
  return words;
}
