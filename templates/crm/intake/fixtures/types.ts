// The shape of the fixture exports. Each export holds the files of one system and, for every
// row, the values a careful person would want in the records.
import type { Cell, IntakeValue, RowIssue } from '../../../../packages/intake/src/index.ts';

export interface ExportColumn {
  header: string;
  /**
   * The value keys the column fills, `ownerId` among them. `null`: no field, for one of the
   * reasons a profile may give (the old system's own, a duplicate, private, another scale), a
   * second choice for a field that has its first, or a column of the customer's own.
   */
  to: string[] | 'sourceId' | 'currency' | null;
  /** A column of the customer's own, which no profile names: `to` is `null`. */
  own?: true;
}

export interface ExpectedRow {
  sourceId: string | null;
  values: Record<string, IntakeValue>;
  issues: { to: string; code: RowIssue['code'] }[];
  /** Required fields of the template that this row leaves empty: the store would refuse it. */
  missingRequired: string[];
  /** The plan format cannot say this row rightly: counted beside KIMP1a, not in it. */
  limit?: 'ids-joined' | 'client-rows';
}

export interface ExportTable {
  /** The file the table is in: a name of `VendorExport.files`. */
  file: string;
  /** The name the reader gives the table. */
  name: string;
  /** The table of the profile that must recognise it; `null`: a table of no profile. */
  profileTable: string | null;
  /** The record type; `null`: no records, then every `to` is `null` and `expected` is empty. */
  type: string | null;
  columns: ExportColumn[];
  rows: Cell[][];
  expected: ExpectedRow[];
}

export interface VendorExport {
  id: string;
  profile: string;
  language: 'en' | 'sv';
  files: { name: string; content: Uint8Array }[];
  tables: ExportTable[];
}
