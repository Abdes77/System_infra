// A workspace with a posted US invoice is deleted (T15US13): the document stands in the retained files
// with the reference of the provider's calculation and the row of each jurisdiction, as it was posted
// by the real posting. What the files are and how they are written is `documents.test.ts`.
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { storedInvoice, storedRows } from '../../../server/test/invoicing/support.ts';
import {
  ACCOUNT,
  ADDRESS,
  postUs,
  usWorkspace,
} from '../../../server/test/invoicing/us-tax/support.ts';
import '../../src/index.ts';
import { createDeleteRunner } from '../../src/lifecycle/delete.ts';
import { createOperation } from '../../src/lifecycle/operations.ts';
import {
  quietly,
  registered,
  retainedLines,
  runToEnd,
  setStatus,
  stubStores,
} from './delete-support.ts';

const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

describe('the deletion of a workspace with a posted US invoice', () => {
  it('keeps the invoice with its calculation and its rows per jurisdiction', async () => {
    stubStores();
    const us = await usWorkspace();
    const { tenantId } = us.w.ws;
    try {
      const { id } = await us.draft(ADDRESS.CA);
      expect((await postUs(us.admin, { id })).refused).toBeNull();
      const [invoice, taxes] = [
        await storedInvoice(tenantId, id),
        await storedRows(tenantId, 'rt_invoice_tax', id),
      ];
      expect(taxes).toHaveLength(3);
      await setStatus(tenantId, 'closed');
      const operation = await createOperation(tenantId, 'delete', { requestedBy: newId() });
      const runner = createDeleteRunner({ cancelSubscriptions: false });
      const { state } = await quietly(() => runToEnd(operation.id, { runner }));
      expect(state).toBe('done');
      const files = (await registered(tenantId)).filter((file) => file.kind === 'documents');
      expect(files).toHaveLength(1);
      const [, ...documents] = await retainedLines(files[0]?.object_key as string);
      expect(documents).toHaveLength(1);
      const [kept] = documents as {
        document: Record<string, unknown>;
        children: Record<string, Record<string, unknown>[]>;
      }[];
      expect(kept?.document).toMatchObject({
        id,
        number: invoice.number,
        tax_total: 775,
        tax_calculation_ref: expect.stringMatching(/^taxcalc_fake_/),
        tax_account_ref: ACCOUNT,
        buyer_region: 'CA',
      });
      expect(kept?.document.tax_calculation_ref).toBe(invoice.tax_calculation_ref);
      const facts = (row: Record<string, unknown>) => [
        row.line_id,
        row.jurisdiction_level,
        row.jurisdiction_region,
        row.jurisdiction_name,
        Number(row.rate),
        Number(row.taxable),
        Number(row.tax),
        row.taxability_reason,
      ];
      const sorted = (rows: Record<string, unknown>[]) =>
        rows.map(facts).sort((a, b) => String(a).localeCompare(String(b)));
      const rows = kept?.children.rt_invoice_tax ?? [];
      expect(sorted(rows)).toEqual(sorted(taxes));
      expect(rows.map((row) => row.jurisdiction_level).sort()).toEqual(['city', 'county', 'state']);
    } finally {
      await us.close();
    }
  }, 180_000);
});
