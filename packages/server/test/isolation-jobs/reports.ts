// The isolation entries of the report export jobs (packages/server/test/isolation-jobs/README.md,
// step T10BS04). `reports.export.pdf` and `reports.export.xlsx` run on their queued topics. A's
// event names A's queued output of the job's format (the valid event); the others name B's output
// of that format and C's tenant id in place of A's: the row is read in A only, so B's and C's ids
// find nothing and nothing of B or C changes. What a run produced is the file of A's output, built
// as A's owner: for the PDF the documents the fake renderer kept during the run, for the
// spreadsheet the XML parts of the workbook stored under A's output. Without A's file the case
// would prove nothing, so `produced` throws when it is missing.
import { getTenantDb } from '@erp/db';
import { strFromU8, unzipSync } from 'fflate';
import { objectStore } from '../../src/adapters/object-store.ts';
import { readFakePdfs } from '../../src/adapters/pdf.ts';
import { readOutput } from '../../src/print/outputs.ts';
import type { TenantIds } from '../isolation-inputs/types.ts';
import type { JobInputs } from './types.ts';

const PDF_TOPIC = 'job.reports.export.pdf';
const XLSX_TOPIC = 'job.reports.export.xlsx';

/** When the PDF case wrote its events: the fake renderer's documents from then on are its. */
let pdfFrom = '';

/** The bytes of A's output `outputId`; throws when the run did not make them. */
async function fileOf(a: TenantIds, outputId: string): Promise<Uint8Array> {
  const row = await readOutput(getTenantDb(a.tenantId), outputId);
  if (row?.state !== 'done' || !row.fileId) {
    throw new Error(`reports.export made no file of A's output ${outputId}`);
  }
  const bytes = await objectStore()?.read({ tenantId: a.tenantId, fileId: row.fileId });
  if (!bytes || bytes.byteLength === 0) {
    throw new Error(`reports.export stored no bytes of A's output ${outputId}`);
  }
  return bytes;
}

export const jobs: JobInputs = {
  'reports.export.pdf': {
    events: ({ a, b, c }) => {
      pdfFrom = new Date().toISOString();
      return [
        { topic: PDF_TOPIC, payload: { outputId: a.reportPdfOutputId } },
        { topic: PDF_TOPIC, payload: { outputId: b.reportPdfOutputId } },
        { topic: PDF_TOPIC, payload: { outputId: c.tenantId } },
      ];
    },
    produced: async ({ a }) => {
      await fileOf(a, a.reportPdfOutputId);
      const made = readFakePdfs().filter((p) => p.at >= pdfFrom);
      if (!made.some((p) => p.html.includes(`${a.subdomain} report`))) {
        throw new Error("reports.export.pdf made no document of A's report");
      }
      return made;
    },
  },
  'reports.export.xlsx': {
    events: ({ a, b, c }) => [
      { topic: XLSX_TOPIC, payload: { outputId: a.reportXlsxOutputId } },
      { topic: XLSX_TOPIC, payload: { outputId: b.reportXlsxOutputId } },
      { topic: XLSX_TOPIC, payload: { outputId: c.tenantId } },
    ],
    produced: async ({ a }) => {
      const parts = unzipSync(await fileOf(a, a.reportXlsxOutputId));
      const xml = Object.fromEntries(
        Object.entries(parts).map(([name, bytes]) => [name, strFromU8(bytes)]),
      );
      if (!Object.values(xml).some((text) => text.includes(`${a.subdomain} table`))) {
        throw new Error("reports.export.xlsx made no workbook of A's report");
      }
      return xml;
    },
  },
};
