// Cursors with stages (Q41.907): the name of a stage, then its values, as `stage:value:value`.
import { refuse } from './refuse.ts';

/** What a value of a stage is. */
export type CursorValue = 'whole' | 'id' | 'text';
/** The stages of one list, each with the values its cursor carries. */
export type CursorStages = Readonly<Record<string, readonly CursorValue[]>>;

type ValuesOf<K extends readonly CursorValue[]> = {
  -readonly [I in keyof K]: K[I] extends 'whole' ? number : string;
};
/** One member per stage, told apart by `stage`. */
export type CursorPlace<S extends CursorStages> = {
  [N in keyof S]: { stage: N; values: ValuesOf<S[N]> };
}[keyof S];

/** The cursor of `stage`. */
export function cursorOf(stage: string, ...values: (string | number)[]): string {
  const parts = values.map((value) => {
    if (typeof value === 'number') {
      if (!Number.isSafeInteger(value) || value < 0) refuse('cursor', 'cursor');
      return String(value);
    }
    // Half a character cannot be written into the cursor.
    if (typeof value !== 'string' || /\p{Cs}/u.test(value)) refuse('cursor', 'cursor');
    return encodeURIComponent(value);
  });
  if (!/^\w+$/.test(stage)) refuse('cursor', 'cursor');
  return [stage, ...parts].join(':');
}

/**
 * Reads a cursor made by `cursorOf` for one of `stages`. Refuses every other text: another stage,
 * another number of values, a value of another kind, or a text written differently.
 */
export function readCursor<const S extends CursorStages>(
  cursor: string,
  stages: S,
): CursorPlace<S> {
  if (typeof cursor !== 'string') refuse('cursor', 'cursor');
  const [stage = '', ...parts] = cursor.split(':');
  const kinds = Object.hasOwn(stages, stage) ? stages[stage] : undefined;
  if (kinds === undefined || kinds.length !== parts.length) refuse('cursor', 'cursor');
  const values = parts.map((part, i) => readValue(part, kinds[i] as CursorValue));
  if (cursorOf(stage, ...values) !== cursor) refuse('cursor', 'cursor');
  return { stage, values } as unknown as CursorPlace<S>;
}

function readValue(part: string, kind: CursorValue): string | number {
  if (kind !== 'text' && !/^\d+$/.test(part)) refuse('cursor', 'cursor');
  if (kind === 'whole') return Number(part);
  try {
    return decodeURIComponent(part);
  } catch {
    return refuse('cursor', 'cursor');
  }
}
