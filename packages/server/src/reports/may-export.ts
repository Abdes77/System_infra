// Whether something shown may leave as a file (a screen as a PDF): the one place that says so, for
// the workspace (`mayExport`: data may leave as CSV or as a report export with these two features)
// and for a person (`mayExportTypes`: the rule of `docs/contracts/permissions.md` 3.11).
import { NotFoundError } from '@erp/records';
import type { ExportAccess } from '../print/access.ts';

export const mayExport = (ctx: { features: readonly string[] }): boolean =>
  ctx.features.includes('records.csv') || ctx.features.includes('reports.export');

/**
 * Whether the person may export records of at least one of the types; true when none is named.
 * `exporting` is their `exportAccess`. A condition on the right ("only won deals") counts as yes:
 * it is about records and is applied where they are read. An unknown type counts as no. No row is
 * read.
 */
export async function mayExportTypes(
  exporting: Pick<ExportAccess, 'store'>,
  typeIds: readonly string[],
): Promise<boolean> {
  if (typeIds.length === 0) return true;
  for (const typeId of typeIds) {
    try {
      if (await exporting.store.allows(typeId, 'read')) return true;
    } catch (error) {
      if (!(error instanceof NotFoundError)) throw error;
    }
  }
  return false;
}
