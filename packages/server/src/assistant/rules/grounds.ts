// Helpers for the `grounds` of a `read` row: which records an output holds, by record type id.
// An output without the shape of its schema throws: an answer whose records are unknown must never
// pass for one that holds none.
//
// The value of a link field is the id of another record, whose type the output does not say. The
// record it stands in is named; the linked one is not, as these helpers cannot know its type.
import type { Schema } from '@orpc/server';
import type { Grounds } from './types.ts';

type SchemaIn<P, K extends 'inputSchema' | 'outputSchema'> = P extends { '~orpc': infer D }
  ? K extends keyof D
    ? NonNullable<D[K]>
    : never
  : never;
type InputOf<P> = SchemaIn<P, 'inputSchema'> extends Schema<infer I, unknown> ? I : undefined;
type OutputOf<P> = SchemaIn<P, 'outputSchema'> extends Schema<unknown, infer O> ? O : never;

/**
 * The `grounds` of the procedure `P` of the contract, with its own output and input types:
 * `groundsOf<TenantContract['records']['list']>((output) => rowsGrounds(output.rows))`.
 */
export function groundsOf<P>(
  of: (output: OutputOf<P>, input: InputOf<P>) => Grounds | 'overflow',
): (output: unknown, input: unknown) => Grounds | 'overflow' {
  return (output, input) => of(output as OutputOf<P>, input as InputOf<P>);
}

/** `ids` as records of `typeId`, each once and in lower case, as the database writes them. */
export function idsOf(typeId: string, ids: readonly string[]): Grounds {
  const unique = [...new Set(ids.map((id) => id.toLowerCase()))];
  return unique.length === 0 ? {} : { [typeId.toLowerCase()]: unique };
}

/** All records of several grounds, each once. */
export function mergeGrounds(...all: readonly Grounds[]): Grounds {
  const byType = new Map<string, Set<string>>();
  for (const grounds of all) {
    for (const [typeId, ids] of Object.entries(grounds)) {
      const known = byType.get(typeId) ?? new Set<string>();
      for (const id of ids) known.add(id);
      byType.set(typeId, known);
    }
  }
  return Object.fromEntries([...byType].map(([typeId, ids]) => [typeId, [...ids]]));
}

/** The record of a row of the record store; `null` (no readable record) names none. */
export function rowGrounds(row: { typeId: string; id: string } | null): Grounds {
  return row === null ? {} : idsOf(row.typeId, [row.id]);
}

export function rowsGrounds(rows: readonly { typeId: string; id: string }[]): Grounds {
  return mergeGrounds(...rows.map(rowGrounds));
}

/**
 * The records of a page whose cursor can hold the id of a record it does not show (a filter left
 * that record out): the rows, or `overflow` when the cursor holds another id than theirs.
 */
export function pageGrounds(
  rows: readonly { typeId: string; id: string }[],
  nextCursor: string | null | undefined,
): Grounds | 'overflow' {
  if (nextCursor) {
    const { id } = JSON.parse(Buffer.from(nextCursor, 'base64url').toString('utf8'));
    if (!rows.some((row) => row.id === id)) return 'overflow';
  }
  return rowsGrounds(rows);
}

/** The records the handler told, for rows that do not say their type; what told nothing is unknown. */
export function toldGrounds(
  _output: unknown,
  _input: unknown,
  told?: Grounds,
): Grounds | 'overflow' {
  if (told !== undefined) return told;
  return 'overflow';
}

/** The record something else points at (`record` of an approval or a run); `null` names none. */
export function refGrounds(ref: { typeId: string; recordId: string } | null): Grounds {
  return ref === null ? {} : idsOf(ref.typeId, [ref.recordId]);
}
