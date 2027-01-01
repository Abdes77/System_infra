// `printPage()` of the open page: loads what the printing blocks need through the record store's
// API (so hidden fields stay removed), builds the print layout and downloads it as a PDF.
import type { BlockRegistry, PrintContext, RecordsQuery, Scope } from '@erp/blocks';
import type { ResolvedPage, ResolvedRecordType } from '@erp/config';
import { text as pickText } from '@erp/i18n';
import { evaluate } from '@erp/records/expr';
import type { RecordRow } from '@erp/records/model';
import type { RuntimeApi } from '../data/index.ts';
import { renderPdf } from './pdf.tsx';
import { type PrintableNeed, printNeeds, printTree } from './tree.ts';

export interface PrintEnv {
  page: ResolvedPage;
  title: string;
  registry: BlockRegistry;
  api: RuntimeApi;
  features: readonly string[];
  scope: Scope;
  recordTypes: readonly ResolvedRecordType[];
  lang: string;
  /** A text of the `records` catalog. */
  t(key: string): string;
}

/** The most ids one `records.labels` call takes (records.md, `LABEL_IDS_MAX`). */
const LABEL_BATCH = 200;
const recordKey = (typeId: string, id: string) => `${typeId}/${id}`;

/** The most ids one `people.list` call takes (`PEOPLE_IDS_MAX`). */
const PEOPLE_BATCH = 100;

/** The message of the error `makePagePdf` rejects with when the page's own record may not be exported. */
export const EXPORT_REFUSED = 'export_refused';

/**
 * What the type's `export` answer (configuration.md §5.8) says of printing its records: `yes`,
 * `no`, or `row` (a condition to evaluate on each record). Without `access.export` the answer is
 * the type's `read`, which the server already proved on every row a read procedure returned, so
 * it is `yes`. `opaque` is `no`: the browser cannot decide it (fail closed), and so is a type
 * the configuration does not hold.
 */
function verdict(type: ResolvedRecordType | undefined): 'yes' | 'no' | 'row' {
  if (!type) return 'no';
  const answer = type.access.export;
  if (answer === undefined) return 'yes';
  if (!answer.allow || answer.opaque) return 'no';
  return answer.when === undefined ? 'yes' : 'row';
}

/** Whether one record of the type may be printed; a condition the evaluator refuses is false. */
function printable(type: ResolvedRecordType | undefined, row: RecordRow, scope: Scope): boolean {
  const v = verdict(type);
  if (v !== 'row') return v === 'yes';
  const when = type?.access.export;
  if (!when?.allow || when.when === undefined) return false;
  try {
    return evaluate(when.when, { type: type as ResolvedRecordType, row }, scope);
  } catch {
    return false;
  }
}

/** A list need as the key its rows are found by: the query without `source` and `kind`. */
const queryKey = (q: RecordsQuery) =>
  JSON.stringify([q.typeId, q.filter ?? null, q.sort ?? null, q.limit ?? null]);

/**
 * The names of the workspace's companies by id, asked once from `money.context` and only when a
 * `legalEntity` value was loaded. `undefined` without such a value, without `money` in the API or
 * when the call fails: the values then print their ids, and the print goes on.
 */
async function loadEntityNames(
  env: PrintEnv,
  loaded: readonly RecordRow[],
): Promise<ReadonlyMap<string, string> | undefined> {
  const needed = loaded.some((row) =>
    env.recordTypes
      .find((x) => x.id === row.typeId)
      ?.fields.some((f) => f.type === 'legalEntity' && typeof row.values[f.id] === 'string'),
  );
  if (!needed || !env.api.money) return undefined;
  try {
    const { entities } = await env.api.money.context();
    return new Map(entities.map((e) => [e.id.toLowerCase(), e.name]));
  } catch {
    return undefined;
  }
}

/**
 * The names of the members the `user` values of these records name (system fields too), by the
 * people lookup the screen uses. `undefined` without it (a customer in the portal): the values
 * then print as empty. A name that could not be loaded prints as such, and the print goes on.
 */
async function loadPersonNames(
  env: PrintEnv,
  loaded: readonly RecordRow[],
): Promise<((id: string) => string | undefined) | undefined> {
  const { people } = env.api;
  if (!people) return undefined;
  const wanted = new Set<string>();
  for (const row of loaded) {
    const fields = env.recordTypes.find((x) => x.id === row.typeId)?.fields ?? [];
    const held = fields.filter((f) => f.type === 'user').map((f) => row.values[f.id]);
    for (const id of [...held, row.ownerId, row.createdBy, row.updatedBy]) {
      if (typeof id === 'string' && id !== '') wanted.add(id);
    }
  }
  const ids = [...wanted];
  const names = new Map<string, string>();
  const batches: string[][] = [];
  for (let i = 0; i < ids.length; i += PEOPLE_BATCH) batches.push(ids.slice(i, i + PEOPLE_BATCH));
  await Promise.all(
    batches.map(async (batch) => {
      try {
        const found = await people.list({ ids: batch });
        for (const p of found.people) names.set(p.id, p.name);
      } catch {
        for (const id of batch) names.set(id, env.t('user.unavailable'));
      }
    }),
  );
  // One nobody was asked for (it stands in a list) is not called a former member.
  return (id) => (wanted.has(id) ? names.get(id) : env.t('user.unavailable'));
}

/** The print context: the records the blocks need, and the labels of the records they point to. */
export async function loadPrintContext(env: PrintEnv): Promise<PrintContext> {
  const walk = {
    registry: env.registry,
    features: env.features,
    scope: env.scope,
    recordTypes: env.recordTypes,
  };
  const allNeeds = printNeeds(env.page.root, walk);
  const needs = allNeeds.filter(
    (n): n is Extract<PrintableNeed, { kind: 'record' }> => n.kind === 'record',
  );
  const listNeeds = allNeeds.filter(
    (n): n is Extract<PrintableNeed, { kind: 'list' }> => n.kind === 'list',
  );
  const typeOf = (typeId: string) => env.recordTypes.find((x) => x.id === typeId);
  const lists = new Map<string, readonly RecordRow[]>();
  const loadLists = Promise.all(
    listNeeds.map(async (n) => {
      try {
        const page = await env.api.records.list({
          typeId: n.typeId,
          ...(n.filter ? { filter: n.filter } : {}),
          ...(n.sort ? { sort: n.sort } : {}),
          ...(n.limit !== undefined ? { limit: n.limit } : {}),
        });
        const type = typeOf(n.typeId);
        lists.set(
          queryKey(n),
          (page.rows as RecordRow[]).filter((r) => printable(type, r, env.scope)),
        );
      } catch {
        // a list that cannot be loaded prints as empty, as a record that cannot be loaded is null
      }
    }),
  );
  const rows = new Map<string, RecordRow>();
  await Promise.all([
    loadLists,
    ...needs.map(async (n) => {
      const type = typeOf(n.typeId);
      // The page's own record: a type whose export is refused outright is not even read.
      if (verdict(type) === 'no') throw new Error(EXPORT_REFUSED);
      const row = (await env.api.records.get({ typeId: n.typeId, id: n.id })) as RecordRow | null;
      if (!row) return;
      if (!printable(type, row, env.scope)) throw new Error(EXPORT_REFUSED);
      rows.set(recordKey(n.typeId, n.id), row);
    }),
  ]);
  // Reference and multiReference fields print the labels of the records they point to.
  const wanted = new Map<string, Set<string>>();
  for (const row of rows.values()) {
    const type = env.recordTypes.find((x) => x.id === row.typeId);
    for (const f of type?.fields ?? []) {
      const v = row.values[f.id];
      const ids =
        f.type === 'reference' && typeof v === 'string'
          ? [v]
          : f.type === 'multiReference' && Array.isArray(v)
            ? v.filter((x): x is string => typeof x === 'string')
            : [];
      if (f.targetTypeId && ids.length > 0) {
        const set = wanted.get(f.targetTypeId) ?? new Set<string>();
        for (const id of ids) set.add(id);
        wanted.set(f.targetTypeId, set);
      }
    }
  }
  const labels = new Map<string, string>();
  // A label is a record's text, found without the record: a related type whose export is not a
  // plain yes is left out, as a record that could not be loaded is.
  const labelled = (typeId: string) => verdict(typeOf(typeId)) === 'yes';
  // One call takes at most LABEL_IDS_MAX (200) ids; a multiReference alone may hold 100.
  const batches = [...wanted]
    .filter(([typeId]) => labelled(typeId))
    .flatMap(([typeId, ids]) => {
      const all = [...ids];
      const out: { typeId: string; ids: string[] }[] = [];
      for (let i = 0; i < all.length; i += LABEL_BATCH) {
        out.push({ typeId, ids: all.slice(i, i + LABEL_BATCH) });
      }
      return out;
    });
  await Promise.all(
    batches.map(async ({ typeId, ids }) => {
      const found = await env.api.records.labels({ typeId, ids });
      for (const [id, label] of Object.entries(found)) labels.set(recordKey(typeId, id), label);
    }),
  );
  const [names, person] = await Promise.all([
    loadEntityNames(env, [...rows.values(), ...[...lists.values()].flat()]),
    loadPersonNames(env, [...rows.values()]),
  ]);
  return {
    ...(person ? { person } : {}),
    ...(names ? { entity: (id: string) => names.get(id.toLowerCase()) } : {}),
    lang: env.lang,
    scope: env.scope,
    recordTypes: env.recordTypes,
    record: (typeId, id) => rows.get(recordKey(typeId, id)) ?? null,
    list: (query) => lists.get(queryKey(query)) ?? [],
    label: (typeId, id) => labels.get(recordKey(typeId, id)),
    t: env.t,
  };
}

/** The PDF of the open page. */
export async function makePagePdf(env: PrintEnv): Promise<Blob> {
  const ctx = await loadPrintContext(env);
  const tree = printTree(
    env.page.root,
    {
      registry: env.registry,
      features: env.features,
      scope: env.scope,
      recordTypes: env.recordTypes,
    },
    ctx,
  );
  return renderPdf(tree, env.title);
}

/** Saves a file through the browser, as a download. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** A file name from a page title: letters and digits, dashes between. */
export function pdfFilename(title: string): string {
  const slug = title
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${slug || 'page'}.pdf`;
}

/**
 * Prints the open page and saves the file, unless `mine` says by then that the page belongs to
 * somebody who is no longer signed in.
 */
export async function savePagePdf(env: Omit<PrintEnv, 'title'>, mine: () => boolean) {
  const title = pickText(env.page.title, env.lang) || env.page.key;
  const blob = await makePagePdf({ ...env, title });
  if (mine()) downloadBlob(blob, pdfFilename(title));
}
