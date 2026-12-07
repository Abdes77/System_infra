// `printPage()` of the open page: loads what the printing blocks need through the record store's
// API (so hidden fields stay removed), builds the print layout and downloads it as a PDF.
import type { BlockRegistry, DataNeed, PrintContext, Scope } from '@erp/blocks';
import type { ResolvedPage, ResolvedRecordType } from '@erp/config';
import type { RecordRow } from '@erp/records/model';
import type { RuntimeApi } from '../data/index.ts';
import { renderPdf } from './pdf.tsx';
import { printNeeds, printTree } from './tree.ts';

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

const recordKey = (typeId: string, id: string) => `${typeId}/${id}`;

/** The print context: the records the blocks need, and the labels of the records they point to. */
export async function loadPrintContext(env: PrintEnv): Promise<PrintContext> {
  const walk = { registry: env.registry, features: env.features, scope: env.scope };
  const needs = printNeeds(env.page.root, walk).filter(
    (n): n is Extract<DataNeed, { kind: 'record' }> => n.kind === 'record',
  );
  const rows = new Map<string, RecordRow>();
  await Promise.all(
    needs.map(async (n) => {
      const row = (await env.api.records.get({ typeId: n.typeId, id: n.id })) as RecordRow | null;
      if (row) rows.set(recordKey(n.typeId, n.id), row);
    }),
  );
  // Reference fields print the label of the record they point to.
  const wanted = new Map<string, Set<string>>();
  for (const row of rows.values()) {
    const type = env.recordTypes.find((x) => x.id === row.typeId);
    for (const f of type?.fields ?? []) {
      const v = row.values[f.id];
      if (f.type === 'reference' && f.targetTypeId && typeof v === 'string') {
        const set = wanted.get(f.targetTypeId) ?? new Set<string>();
        set.add(v);
        wanted.set(f.targetTypeId, set);
      }
    }
  }
  const labels = new Map<string, string>();
  await Promise.all(
    [...wanted].map(async ([typeId, ids]) => {
      const found = await env.api.records.labels({ typeId, ids: [...ids] });
      for (const [id, label] of Object.entries(found)) labels.set(recordKey(typeId, id), label);
    }),
  );
  return {
    lang: env.lang,
    scope: env.scope,
    recordTypes: env.recordTypes,
    record: (typeId, id) => rows.get(recordKey(typeId, id)) ?? null,
    label: (typeId, id) => labels.get(recordKey(typeId, id)),
    t: env.t,
  };
}

/** The PDF of the open page. */
export async function makePagePdf(env: PrintEnv): Promise<Blob> {
  const ctx = await loadPrintContext(env);
  const tree = printTree(
    env.page.root,
    { registry: env.registry, features: env.features, scope: env.scope },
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
