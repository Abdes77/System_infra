// A printed table (`DocNode` of the kind `table`) on the page: the cells the PDF prints, with a
// caption, row and column headings and a foot. It scrolls inside a frame that a keyboard reaches and
// the caption names; the head stays in view.
import type { DocNode } from '@erp/print';
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import { TABLE_HEAD_CLASS } from '../tableHead.ts';

export type TableNode = Extract<DocNode, { kind: 'table' }>;

export interface ReportTableProps {
  /** What the table is: read out with it, and the name of the frame it scrolls in. */
  caption: string;
  node: TableNode;
  /** By column: what is wrong with it, under its heading (only for who builds the page). */
  problems?: readonly (string | undefined)[];
}

export function ReportTable({ caption, node, problems = [] }: ReportTableProps) {
  const headers = node.headerColumns ?? 0;
  const at = (i: number) =>
    node.align?.[i] === 'end' ? 'text-end' : node.align?.[i] === 'center' ? 'text-center' : '';
  /** The cells of a row; a heading names the row, and an empty one in the foot names nothing. */
  const cells = (row: readonly string[]) =>
    row.map((text, i) =>
      i < headers && text !== '' ? (
        <TableHead
          key={i}
          scope="row"
          className={`h-auto px-3 py-2 ${i === 0 ? 'font-semibold' : 'font-normal'} ${at(i)}`}
        >
          {/* As wide as its text, up to 20 rem; what is longer wraps. */}
          <bdi className="block w-max max-w-80 whitespace-normal wrap-anywhere">{text}</bdi>
        </TableHead>
      ) : (
        // One line per currency.
        <TableCell key={i} className={`px-3 whitespace-pre tabular-nums ${at(i)}`}>
          <bdi>{text}</bdi>
        </TableCell>
      ),
    );
  return (
    <section
      data-slot="report-table"
      aria-label={caption}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region has to be reachable by keyboard
      tabIndex={0}
      className="max-h-[70dvh] overflow-auto rounded-xl border bg-card outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 [&>div]:overflow-visible"
    >
      <Table>
        <TableCaption className="sr-only">{caption}</TableCaption>
        <TableHeader>
          <TableRow>
            {node.columns.map((heading, i) => (
              <TableHead
                key={i}
                scope="col"
                className={`sticky top-0 z-10 shadow-[inset_0_-1px_0_var(--border)] ${TABLE_HEAD_CLASS} ${at(i)}`}
              >
                <bdi>{heading}</bdi>
                {problems[i] ? (
                  <p
                    data-slot="report-problem"
                    className="ms-auto w-56 pb-2 text-xs font-normal tracking-normal whitespace-normal text-destructive normal-case"
                  >
                    {problems[i]}
                  </p>
                ) : null}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {node.rows.map((row, r) => (
            // A printed row has no id: its place is all there is.
            <TableRow key={r}>{cells(row)}</TableRow>
          ))}
        </TableBody>
        {node.foot ? (
          <TableFooter>
            {node.foot.map((row, r) => (
              <TableRow key={r}>{cells(row)}</TableRow>
            ))}
          </TableFooter>
        ) : null}
      </Table>
    </section>
  );
}
