// The keys a section may name: only what the pack itself defines, and the neutral fields of a unit.
import { z } from 'zod';
import { UNIT_FIELDS } from '../lists.ts';
import type { PackRefs } from '../types.ts';
import { refuse, registered } from './helpers.ts';

function oneOf(keys: Iterable<string>): z.ZodType<string> {
  const known = new Set(keys);
  return registered(
    'reference',
    z.string().superRefine((key, ctx) => {
      if (!known.has(key)) refuse(ctx, 'not_defined');
    }),
  );
}

/** A class of the pack; with `any` also `'*'`: every class, those made without the pack too. */
export function classRef(refs: PackRefs, options?: { readonly any?: true }): z.ZodType<string> {
  return oneOf(options?.any ? ['*', ...refs.classes] : refs.classes);
}

/**
 * A field on the record type `on`: one the pack adds there and, for `unit`, a neutral one. Without
 * `on`: any field of the pack and any neutral one of a unit.
 */
export function fieldRef(refs: PackRefs, on?: string): z.ZodType<string> {
  const own = refs.fields.filter((field) => on === undefined || field.on === on);
  const neutral = on === undefined || on === 'unit' ? UNIT_FIELDS : [];
  return oneOf([...own, ...neutral].map((field) => field.key));
}

export function identifierRef(refs: PackRefs): z.ZodType<string> {
  return oneOf(refs.identifiers);
}
