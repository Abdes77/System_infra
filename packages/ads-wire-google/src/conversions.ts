// The conversions of an account that take results from outside (Q41.623, and `listConversions` and
// `createConversion` in docs/research/advertising-wire-google.md).
import { madeIn } from './create/links.ts';
import { readCursor, writeCursor } from './cursor.ts';
import { quoted, select } from './gaql.ts';
import { digits } from './ids.ts';
import { operation } from './operation.ts';
import { digitsAt, type JsonObject, listAt, objectAt, textAt, Unreadable } from './read.ts';
import { mutate, search } from './request.ts';
import type { WireOperations } from './wire.ts';

const TYPE = 'UPLOAD_CLICKS';
const ROWS = 500;
const STAGE = 'conversion';

/** The last id given, `0` at the start. The cursor is not signed: its id is checked again. */
const lastOf = (cursor: string | null): string =>
  cursor === null ? '0' : digits(readCursor(cursor, [STAGE]).token, 'cursor');

export const listConversions: NonNullable<WireOperations['listConversions']> = operation({
  effect: 'read',
  build(ctx, { cursor }) {
    const query = select({
      fields: ['conversion_action.id', 'conversion_action.name'],
      from: 'conversion_action',
      where: [
        `conversion_action.type = ${quoted(TYPE)}`,
        `conversion_action.status = ${quoted('ENABLED')}`,
        // Those of a manager that tracks for this account are listed too, but take no results (C12).
        `conversion_action.owner_customer = ${quoted(`customers/${digits(ctx.accountId, 'accountId')}`)}`,
        `conversion_action.id > ${lastOf(cursor)}`,
      ],
      orderBy: 'conversion_action.id',
      limit: ROWS,
    });
    return search(ctx, query);
  },
  read(_ctx, { cursor }, json) {
    let last = lastOf(cursor);
    const items = (listAt(json, 'results') as JsonObject[]).map((row) => {
      const action = objectAt(row, 'conversionAction');
      const id = digitsAt(action, 'id');
      // The ids must rise, else a page could come back for ever or leave a conversion out.
      if (BigInt(id) <= BigInt(last)) throw new Unreadable('results is out of order');
      last = id;
      return { id, name: textAt(action, 'name') };
    });
    const nextCursor = items.length >= ROWS ? writeCursor(STAGE, last) : null;
    return { ok: true, value: { items, nextCursor } };
  },
});

/** Bidding goes by `qualified` alone, so that it does not count one person twice. */
const KINDS = {
  qualified: { category: 'QUALIFIED_LEAD', primaryForGoal: true },
  won: { category: 'CONVERTED_LEAD', primaryForGoal: false },
} as const;

export const createConversion: NonNullable<WireOperations['createConversion']> = operation({
  effect: 'change',
  check(_ctx, { name, kind }) {
    if (typeof name !== 'string' || name.trim() === '') throw new TypeError('name is empty');
    if (!Object.hasOwn(KINDS, kind)) throw new TypeError('kind is not known');
  },
  build(ctx, { name, kind }) {
    const create = {
      name,
      type: TYPE,
      status: 'ENABLED',
      ...KINDS[kind],
      countingType: 'ONE_PER_CLICK',
      clickThroughLookbackWindowDays: '90',
      // Each result brings its own value.
      valueSettings: { alwaysUseDefaultValue: false },
    };
    return mutate(ctx, [{ conversionActionOperation: { create } }]);
  },
  read(ctx, _input, json) {
    const [first] = listAt(json, 'mutateOperationResponses');
    const made = objectAt(first as JsonObject, 'conversionActionResult');
    return { ok: true, value: { id: digits(madeIn(ctx, made, 'conversionActions'), 'id') } };
  },
});
