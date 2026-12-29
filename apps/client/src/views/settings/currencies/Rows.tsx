// The rows of a section: a table, and below the phone width one card per row.
import { TABLE_HEAD_CLASS } from '@erp/blocks';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@erp/ui';
import { usePhone } from '@erp/ui/page-parts';
import type { ReactNode } from 'react';

export type Row = {
  key: string;
  /** Names the row: its heading in the table, the first line of the card. */
  head: ReactNode;
  /** One for every column after the first; null leaves it empty. */
  cells: ReactNode[];
};

export function Rows({ label, columns, rows }: { label: string; columns: string[]; rows: Row[] }) {
  if (usePhone())
    return (
      <ul aria-label={label} className="flex flex-col gap-2.5">
        {rows.map((row) => (
          <li
            key={row.key}
            data-row={row.key}
            className="flex flex-col items-start gap-1.5 rounded-xl border bg-card px-4 py-3.5 text-sm text-card-foreground"
          >
            <span className="font-bold">{row.head}</span>
            {row.cells.map((cell, i) =>
              cell === null ? null : <div key={columns[i + 1]}>{cell}</div>,
            )}
          </li>
        ))}
      </ul>
    );
  return (
    <div className="overflow-hidden rounded-xl border bg-card text-card-foreground">
      <Table aria-label={label}>
        <TableHeader>
          <TableRow>
            {columns.map((column) => (
              <TableHead key={column} className={TABLE_HEAD_CLASS}>
                {column}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.key} data-row={row.key}>
              <th scope="row" className="px-3 py-2 text-start align-middle text-sm font-bold">
                {row.head}
              </th>
              {row.cells.map((cell, i) => (
                <TableCell key={columns[i + 1]} className="px-3 whitespace-normal">
                  {cell}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
