// The ways a person arrives at a record (autobuild/SPEC.md Q41.1608). They are data: a new source is
// one entry of `sources.json` and its text in the catalog, no code. The key stands in every origin
// row, so an entry is never renamed or taken away.
import SOURCES from './sources.json' with { type: 'json' };

export interface OriginSource {
  key: string;
  /** The key of its name in the catalog `packages/i18n/locales/en.json`. */
  labelKey: string;
}

const KEY = /^[a-z][a-z0-9_]{0,39}$/;
const sources = new Map<string, OriginSource>();

function add(source: OriginSource): void {
  if (!KEY.test(source.key) || sources.has(source.key)) {
    throw new Error(`the origin source "${source.key}" is malformed or listed twice`);
  }
  sources.set(source.key, source);
}

for (const source of SOURCES) add(source);

/** The source with this key; an unknown one is a `TypeError` that does not repeat the key. */
export function originSource(key: string): OriginSource {
  const source = sources.get(key);
  if (!source) throw new TypeError('source is no key of the origin sources');
  return source;
}

/** Test seam: adds a source; the answer takes it away again. Refused unless APP_ENV is `test`. */
export function addOriginSourceForTests(source: OriginSource): () => void {
  if ((process.env.APP_ENV ?? '').trim().toLowerCase() !== 'test') {
    throw new Error('addOriginSourceForTests: only with APP_ENV=test');
  }
  add(source);
  return () => void sources.delete(source.key);
}
