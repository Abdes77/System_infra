// The two catalogues of names (design part 60, 4.1) are generated: `pnpm modules:catalogue` writes
// them from the declared views and operations and the `meta` of their procedures. This check fails
// when a file differs from a fresh run, and for every fault `catalogueProblems` finds: a procedure
// that is not there, an effect that does not fit, a text that is missing, a reference to no view, a
// name that main has and this tree has not; for the settings of a module (tools/modules/
// settings-entries.ts) also a procedure of another scope, a `read` that changes, a `write` that only
// reads, and a module that is bound and in the settings registry at once. A setting only staff know of
// (`staffOnly`) and a module of nothing else are in no fresh run, so a file that names one fails too.
// Both functions are those of tools/modules/catalogue.ts.
// A root without `packages/module-registry/src/index.ts` (a selftest fixture) gives the input as
// JSON: `current/parts.json` and `current/procedures.json`, each `{ "client": [], "staff": [] }`
// (declared parts as JSON; `path` and `meta` of a procedure), and `current/labels.json`, catalog key
// to English text; where a module has settings also `current/settings.json`, `{ "registry": [],
// "bound": [] }` (declared modules as JSON, for the client). Main's files stand under `main/`
// (main-version.mjs).
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tsImport } from 'tsx/esm/api';
import { finish, read, repoRoot, rootFromArgs } from './lib.mjs';
import { mainVersionOf } from './main-version.mjs';

const root = rootFromArgs();
const COMMAND = 'pnpm modules:catalogue';
const { buildCatalogue, CATALOGUE_FILES, catalogueProblems, catalogueText, repositoryInput } =
  await tsImport(pathToFileURL(join(repoRoot, 'tools/modules/catalogue.ts')).href, import.meta.url);

/** `{ client, staff, labels }` of the root. */
async function inputOf() {
  if (existsSync(join(root, 'packages/module-registry/src/index.ts'))) {
    const { enLabel } = await import('../settings/docs.mjs');
    return { ...(await repositoryInput()), labels: enLabel };
  }
  const [parts, procedures, texts] = ['parts', 'procedures', 'labels'].map((name) =>
    JSON.parse(read(root, `current/${name}.json`)),
  );
  const of = (list) => ({ parts: parts[list], procedures: procedures[list] });
  const declared = join(root, 'current/settings.json');
  const settings = existsSync(declared)
    ? JSON.parse(read(root, 'current/settings.json'))
    : undefined;
  return {
    client: { ...of('client'), settings },
    staff: of('staff'),
    labels: (key) => texts[key],
  };
}

/** The entries of a file, or null when it is not a list of named entries. */
function parse(text) {
  try {
    const list = JSON.parse(text);
    return Array.isArray(list) && list.every((e) => typeof e?.name === 'string') ? list : null;
  } catch {
    return null;
  }
}

/** What makes the committed file differ from the fresh list. */
function difference(committed, fresh) {
  const list = parse(committed);
  if (list === null) return 'the file is not a list of names';
  const there = new Map(list.map((e) => [e.name, JSON.stringify(e)]));
  for (const entry of fresh) {
    if (!there.has(entry.name)) return `"${entry.name}" is not in the file`;
    if (there.get(entry.name) !== JSON.stringify(entry))
      return `"${entry.name}" differs from a fresh run`;
  }
  const names = new Set(fresh.map((e) => e.name));
  const gone = list.find((e) => !names.has(e.name));
  return gone
    ? `"${gone.name}" is in the file but not declared, or only staff know of it`
    : 'the order or the formatting of the file differs';
}

/** The entries main has, null where there is nothing to compare; `why` when that is not known. */
function entriesOfMain(file) {
  const version = mainVersionOf(root, file);
  if (version.state === 'unknown') return { entries: null, why: version.why };
  if (version.state === 'absent') return { entries: null };
  const entries = parse(version.text);
  return entries === null ? { entries, why: "main's file is not a list of names" } : { entries };
}

const { labels, ...lists } = await inputOf();
const errors = [];
const counts = [];
const unknown = new Set();
for (const [list, file] of Object.entries(CATALOGUE_FILES)) {
  const fresh = buildCatalogue(lists[list]);
  counts.push(`${fresh.length} names for ${list}`);
  if (!existsSync(join(root, file))) {
    errors.push(`${file} is missing; run \`${COMMAND}\` and commit the file`);
  } else {
    const committed = read(root, file);
    if (committed !== catalogueText(fresh))
      errors.push(
        `${file} is out of date: ${difference(committed, fresh)}; run \`${COMMAND}\` and commit the file`,
      );
  }
  const { entries, why } = entriesOfMain(file);
  if (why !== undefined) unknown.add(why);
  errors.push(...catalogueProblems({ ...lists[list], labels, main: entries }));
}

const note = unknown.size > 0 ? `; not compared with main (${[...unknown].join('; ')})` : '';
finish('module-catalogue', errors, `${counts.join(', ')}, as declared${note}`);
