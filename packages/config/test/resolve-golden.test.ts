// The golden file of T20BS01 (configuration.md §5.1): what `resolveConfig(input, roles, user)` gave
// for every fixture of `fixtures/v1` and `fixtures/v2` before a role could have an `audience`. It is
// written by code that knows no audience, never by the code under test, so nothing here can write it:
// first by the start of the track, then, at the merge of main, by main b97228fce, whose own changes
// of the result it holds and nothing else: the pages without hidden fields (§5.9) and `dataSources`
// (§5.12; two fixtures gained some). Every other member was the same in both. Then, for TUI10S06a
// (§5.9: a calendar, list, detail view or form that lost its whole needed list to hidden fields
// goes), by the packages of commit e9774ec1a, the track's branch before it merged main 615c860cc:
// they know no audience and hold that step's `setting-ties.ts` and functions of `resolve.ts`. Only
// `pages` changed, by exactly the lists that stood there with `columns: []`. A template stands
// alone; a tenant document lies on the layers its fixture names. Each is resolved for no role, each
// role alone, all roles and nobody signed in (with every role assigned), each with all features,
// none, and `views.core` only. This test calls nothing the change added, so it also runs against
// that code as it is.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  type ConfigDoc,
  type ConfigInput,
  type ConfigLayer,
  FEATURE_KEYS,
  type ResolvedConfig,
  resolveConfig,
} from '../src/index.ts';

const FIXTURES = new URL('../fixtures/', import.meta.url);
const GOLDEN = new URL('./golden/resolve-before-audience.json', import.meta.url);
const USER = '0190f1aa-0000-7000-8000-000000000001';

interface Fixture {
  templateId?: string;
  version?: number;
  on?: string[];
  doc: ConfigDoc;
}
interface GoldenCase {
  fixture: string;
  name: string;
  layers: ConfigLayer[];
  doc: ConfigDoc;
  features: readonly string[];
  roles: string[];
  user: string | null;
}

const read = (folder: string, file: string): Fixture =>
  JSON.parse(readFileSync(new URL(`${folder}/${file}`, FIXTURES), 'utf8')) as Fixture;
const layerOf = ({ templateId, version, doc }: Fixture): ConfigLayer => {
  if (templateId === undefined || version === undefined) throw new Error('not a template');
  return { templateId, version, doc };
};

const FEATURE_SETS: Record<string, readonly string[]> = {
  'all features': FEATURE_KEYS,
  'no feature': [],
  'views.core only': ['views.core'],
};

function casesOf(folder: string, file: string): GoldenCase[] {
  const fixture = read(folder, file);
  const template = fixture.templateId !== undefined;
  const layers = template
    ? [layerOf(fixture)]
    : (fixture.on ?? []).map((name) => layerOf(read(folder, name)));
  const doc = template
    ? ({ schemaVersion: fixture.doc.schemaVersion, objects: [] } as ConfigDoc)
    : fixture.doc;
  // Every id a document gives a role, whether it is live in the stack or not.
  const roles = [
    ...new Set(
      [...layers.map((l) => l.doc as ConfigDoc), doc].flatMap((d) =>
        d.objects.filter((o) => o.kind === 'role').map((o) => o.id),
      ),
    ),
  ].sort();
  const people: [string, string[], string | null][] = [
    ['no role', [], USER],
    ...roles.map((r): [string, string[], string | null] => [`role ${r}`, [r], USER]),
    ['all roles', roles, USER],
    ['nobody signed in', roles, null],
  ];
  return people.flatMap(([who, held, user]) =>
    Object.entries(FEATURE_SETS).map(([set, features]) => ({
      fixture: `${folder}/${file}`,
      name: `${who}, ${set}`,
      layers,
      doc,
      features,
      roles: held,
      user,
    })),
  );
}

const files = ['v1', 'v2'].flatMap((folder) =>
  readdirSync(new URL(folder, FIXTURES))
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((file): [string, string] => [folder, file]),
);
const all = files.flatMap(([folder, file]) => casesOf(folder, file));

/** The members of a result whose values are kept once in `parts` and named by their place there. */
type Kept = Record<string, number>;
/** `cases[fixture][case]` names the parts of that whole result; a member it lacks was absent. */
interface Golden {
  parts: unknown[];
  cases: Record<string, Record<string, Kept>>;
}

const resolved = (c: GoldenCase): ResolvedConfig => {
  const input: ConfigInput = { layers: c.layers, doc: c.doc, features: c.features };
  return resolveConfig(input, c.roles, { id: c.user });
};

const golden = JSON.parse(readFileSync(GOLDEN, 'utf8')) as Golden;

describe('resolveConfig gives what it gave before a role had an audience', () => {
  // A fixture added later has no result of that time and no place here.
  it('the golden file holds the 22 fixtures there were, each with exactly the cases made here', () => {
    const now: Record<string, string[]> = {};
    for (const c of all) now[c.fixture] = [...(now[c.fixture] ?? []), c.name];
    expect(Object.keys(golden.cases)).toHaveLength(22);
    for (const [fixture, cases] of Object.entries(golden.cases)) {
      expect(Object.keys(cases), fixture).toEqual(now[fixture]);
    }
  });

  it.each(Object.keys(golden.cases))('%s', (fixture) => {
    const mine = all.filter((c) => c.fixture === fixture);
    expect(mine.length).toBeGreaterThanOrEqual(9);
    for (const c of mine) {
      const kept = golden.cases[fixture]?.[c.name] ?? {};
      const then = Object.fromEntries(
        Object.entries(kept).map(([member, place]) => [member, golden.parts[place]]),
      );
      // Through JSON, so a member that is present and `undefined` would differ from an absent one.
      const now = resolved(c);
      expect(JSON.parse(JSON.stringify(now)), c.name).toStrictEqual(then);
      expect(Object.keys(now).sort(), c.name).toEqual(Object.keys(then).sort());
    }
  });
});
