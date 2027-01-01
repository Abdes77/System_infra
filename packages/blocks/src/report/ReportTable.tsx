// A printed table (`DocNode` of the kind `table`) on the page: the cells the PDF prints, with a
// caption, row and column headings and a foot. It scrolls inside a frame that a keyboard reaches and
// the caption names; the head stays in view.
import { useTranslation } from '@erp/i18n';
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
 * do not stay with it, and the next cell's ground would paint over a line outside the cell. The
 * other cells of such a table draw the line under them the same way (`UNDER`), so that it is one
 * line; the last row has none, the frame closes it. The lines are a style: a shadow knows left and
 * right only, and each of the four as a class would stand in the stylesheet of the first load.
 */
const STUCK = 'sticky start-0';
const stuckLines = (dir: 'ltr' | 'rtl', last: boolean) => ({
  boxShadow: `inset ${dir === 'rtl' ? '1px' : '-1px'} ${last ? '0' : '-1px'} 0 var(--border)`,
});

/** The ground of a row under the pointer (`hover:bg-muted/50` on the card), solid as `FOOT_GROUND`. */
const HOVERED =
  'transition-colors [tr:hover>&]:bg-[color-mix(in_oklab,var(--muted)_50%,var(--card))]';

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

/** The line under a cell that is not in the column that stays. */
const UNDER = 'shadow-[inset_0_-1px_0_var(--border)]';

export function ReportTable({
  caption,
  node,
  problems = [],
  stickFirst = false,
  rows,
  seen = true,
}: ReportTableProps) {
  const { i18n } = useTranslation();
  const dir = i18n.dir();
  const headers = node.headerColumns ?? 0;
  const at = (i: number) => alignOf(node, i);
  /** The cells of a row; a heading names the row, and an empty one in the foot names nothing. */
  const cells = (row: readonly string[], last: boolean, ground?: typeof FOOT_GROUND) =>
    row.map((text, i) => {
      const first = stickFirst && i === 0;
      const stuck = first
        ? `${STUCK} z-[1] bg-card ${ground ? '' : HOVERED}`
        : stickFirst && !last
          ? UNDER
          : '';
      const style = first ? { ...stuckLines(dir, last), ...ground } : undefined;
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
  const table = (
    <section
      data-slot="report-table"
      aria-label={caption}
      // A scrolling region has to be reachable by keyboard.
      tabIndex={seen ? 0 : undefined}
      className={`rounded-xl border bg-card outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 [&>div]:overflow-visible ${
        seen ? 'overflow-auto' : ''
      }`}
      style={seen ? { maxHeight: '70dvh' } : undefined}
    >
      <Table>
        <TableCaption className="sr-only">{caption}</TableCaption>
        <TableHeader>
          {/* A style: `TableHeader` gives its rows their border by a rule of its own. */}
          <TableRow style={stickFirst ? { borderWidth: 0 } : undefined}>
            {node.columns.map((heading, i) => (
              <TableHead
                key={i}
                scope="col"
                style={stickFirst && i === 0 ? stuckLines(dir, false) : undefined}
                className={`sticky top-0 ${TABLE_HEAD_CLASS} ${at(i)} ${
                  stickFirst && i === 0 ? `${STUCK} z-20` : `${UNDER} z-10`
                }`}
              >
                <bdi className={stickFirst && i === 0 ? wrapped(true) : undefined}>{heading}</bdi>
                {problems[i] ? (
                  <p
                    data-slot="report-problem"
                    className="ms-auto w-56 pb-2 text-xs font-normal whitespace-normal text-destructive max-sm:hidden"
                    style={{ letterSpacing: 'normal', textTransform: 'none' }}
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
              <TableRow key={r} className={stickFirst ? 'border-0' : undefined}>
                {cells(row, !node.foot && r === node.rows.length - 1)}
              </TableRow>
            ))}
        </TableBody>
        {node.foot ? (
          <TableFooter className={stickFirst ? 'border-0' : undefined}>
            {node.foot.map((row, r) => (
              <TableRow
                key={r}
                className={stickFirst ? 'border-0 hover:bg-transparent' : undefined}
              >
                {cells(row, r === (node.foot?.length ?? 0) - 1, FOOT_GROUND)}
              </TableRow>
            ))}
          </TableFooter>
        ) : null}
      </Table>
    </section>
  );
  if (!problems.some(Boolean)) return table;
  // On a phone the headings lie beside each other out of sight: the problems stand above the table,
  // each with its heading, where they are read without scrolling.
  return (
    <>
      <ul data-slot="report-problems" className="flex flex-col gap-1 text-sm sm:hidden">
        {problems.map((problem, i) =>
          problem ? (
            <li key={i} className="wrap-anywhere text-destructive">
              <bdi className="font-semibold">{node.columns[i]}</bdi>: {problem}
            </li>
          ) : null,
        )}
      </ul>
      {table}
    </>
  );
}
