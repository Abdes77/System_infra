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
import type { ReactNode } from 'react';
import { TABLE_HEAD_CLASS } from '../tableHead.ts';

export type TableNode = Extract<DocNode, { kind: 'table' }>;

export interface ReportTableProps {
  /** What the table is: read out with it, and the name of the frame it scrolls in. */
  caption: string;
  node: TableNode;
  /** By column: what is wrong with it, under its heading (only for who builds the page). */
  problems?: readonly (string | undefined)[];
  /** The first column stays in view while the table is scrolled sideways, as the head does. */
  stickFirst?: boolean;
  /** Rows the caller draws itself (`TableRow`s) in place of those of `node`. */
  rows?: ReactNode;
  /**
   * False: hidden from the eye by the caller, for a reader only, so no stop of the Tab key. It does
   * not scroll either: a browser makes a region that scrolls a stop by itself.
   */
  seen?: boolean;
}

/** Where the text of a column stands. */
export const alignOf = ({ align }: Pick<TableNode, 'align'>, i: number): string =>
  align?.[i] === 'end' ? 'text-end' : align?.[i] === 'center' ? 'text-center' : '';

/**
 * A cell of the column that stays, with its own line beside and under it: the borders of the table
 * do not stay with it, and the next cell's ground would paint over a line outside the cell.
 */
const STUCK =
  'sticky start-0 shadow-[inset_-1px_-1px_0_var(--border)] rtl:shadow-[inset_1px_-1px_0_var(--border)]';

/**
 * The ground of the foot (`bg-muted/50` on the card), solid: what scrolls under a cell is hidden. A
 * style, not a class: a class of its own would stand in the stylesheet of the first load.
 */
const FOOT_GROUND = { background: 'color-mix(in oklab, var(--muted) 50%, var(--card))' };

/**
 * The text of a heading that may be long: as wide as it is, up to 20 rem, then it wraps. In a column
 * that stays it leaves room for the figures beside it on a phone.
 */
const wrapped = (stays: boolean) =>
  `block w-max max-w-80 whitespace-normal wrap-anywhere ${stays ? 'max-sm:max-w-28' : ''}`;

/** The line under the other head cells, which stay at the top only. */
const UNDER = 'shadow-[inset_0_-1px_0_var(--border)]';

export function ReportTable({
  caption,
  node,
  problems = [],
  stickFirst = false,
  rows,
  seen = true,
}: ReportTableProps) {
  const headers = node.headerColumns ?? 0;
  const at = (i: number) => alignOf(node, i);
  /** The cells of a row; a heading names the row, and an empty one in the foot names nothing. */
  const cells = (row: readonly string[], ground?: typeof FOOT_GROUND) =>
    row.map((text, i) => {
      const first = stickFirst && i === 0;
      const stuck = first ? `${STUCK} z-[1] bg-card` : '';
      const style = first ? ground : undefined;
      return i < headers && text !== '' ? (
        <TableHead
          key={i}
          scope="row"
          style={style}
          className={`h-auto px-3 py-2 ${i === 0 ? 'font-semibold' : 'font-normal'} ${at(i)} ${stuck}`}
        >
          <bdi className={wrapped(stickFirst)}>{text}</bdi>
        </TableHead>
      ) : (
        // One line per currency.
        <TableCell
          key={i}
          style={style}
          className={`px-3 whitespace-pre tabular-nums ${at(i)} ${stuck}`}
        >
          <bdi>{text}</bdi>
        </TableCell>
      );
    });
  return (
    <section
      data-slot="report-table"
      aria-label={caption}
      // A scrolling region has to be reachable by keyboard.
      tabIndex={seen ? 0 : undefined}
      className={`rounded-xl border bg-card outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 [&>div]:overflow-visible ${
        seen ? 'max-h-[70dvh] overflow-auto' : ''
      }`}
    >
      <Table>
        <TableCaption className="sr-only">{caption}</TableCaption>
        <TableHeader>
          <TableRow>
            {node.columns.map((heading, i) => (
              <TableHead
                key={i}
                scope="col"
                className={`sticky top-0 ${TABLE_HEAD_CLASS} ${at(i)} ${
                  stickFirst && i === 0 ? `${STUCK} z-20` : `${UNDER} z-10`
                }`}
              >
                <bdi className={stickFirst && i === 0 ? wrapped(true) : undefined}>{heading}</bdi>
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
          {rows ??
            node.rows.map((row, r) => (
              // A printed row has no id: its place is all there is.
              <TableRow key={r}>{cells(row)}</TableRow>
            ))}
        </TableBody>
        {node.foot ? (
          <TableFooter>
            {node.foot.map((row, r) => (
              <TableRow key={r}>{cells(row, FOOT_GROUND)}</TableRow>
            ))}
          </TableFooter>
        ) : null}
      </Table>
    </section>
  );
}
