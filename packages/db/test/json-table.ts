// What a connection stores for a JSON parameter: one table of values and forms, asked of every
// kind of connection (json-encoding.test.ts here; the staff store's connection in
// packages/server-admin/test/json-encoding.test.ts). The rows are really stored, in a table of a
// scratch database that every role may use.
import type { SqlRunner } from '../src/contract.ts';
import { connect } from '../src/migrate.ts';
import { platformUrlFor } from './registry/scratch.ts';

/** Refused by the database: the text is no JSON (or an array through `text`, the driver's `{...}`). */
export const REFUSED = 'refused: invalid input syntax for type json';

export const FORMS = {
  'bare $n, json': 'insert into json_encoding.t (j) values ($1) returning j as v',
  'bare $n, jsonb': 'insert into json_encoding.t (b) values ($1) returning b as v',
  '$n::json': 'insert into json_encoding.t (j) values ($1::json) returning j as v',
  '$n::jsonb': 'insert into json_encoding.t (b) values ($1::jsonb) returning b as v',
  '$n::text::jsonb': 'insert into json_encoding.t (b) values ($1::text::jsonb) returning b as v',
} as const;
export type Form = keyof typeof FORMS;

const OBJECT = { a: 1, b: { c: 'x "y"' }, d: [1, 'å'] };
const ARRAY = [{ a: 1 }, 'b', null];

/** Each value given, and what is stored: `[jsonb_typeof, the value read back]`. */
export const VALUES: { name: string; given: unknown; stored: [string | null, unknown] | string }[] =
  [
    { name: 'object', given: OBJECT, stored: ['object', OBJECT] },
    { name: 'array', given: ARRAY, stored: ['array', ARRAY] },
    { name: 'text of an object', given: JSON.stringify(OBJECT), stored: ['object', OBJECT] },
    { name: 'text of an array', given: JSON.stringify(ARRAY), stored: ['array', ARRAY] },
    { name: 'text of a string', given: '"abc"', stored: ['string', 'abc'] },
    { name: 'text of null', given: 'null', stored: ['null', null] },
    { name: 'plain text', given: 'abc', stored: REFUSED },
    { name: 'null', given: null, stored: [null, null] },
    { name: 'number', given: 12.5, stored: ['number', 12.5] },
    { name: 'boolean', given: true, stored: ['boolean', true] },
  ];

/** What is stored for `name` through `form`: an array that travels as text is refused. */
export function expected(name: string, form: Form, asText: readonly Form[]): unknown {
  if (name === 'array' && asText.includes(form)) return REFUSED;
  return VALUES.find((v) => v.name === name)?.stored;
}

/** Makes the table in the scratch database `db`, open to the app roles. */
export async function createJsonTable(db: string): Promise<void> {
  const sql = connect(platformUrlFor('migrator', db).toString());
  try {
    await sql
      .unsafe(
        `create schema json_encoding;
         create table json_encoding.t (j json, b jsonb);
         grant usage on schema json_encoding to erp_client, erp_admin, erp_finder_import;
         grant select, insert on json_encoding.t to erp_client, erp_admin, erp_finder_import;`,
      )
      .simple();
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/** Runs `fn` in one transaction (or on one statement) of the connection that is asked. */
export type Run = <T>(fn: (conn: SqlRunner) => Promise<T>) => Promise<T>;

/** What `run`'s connection stores for `given` through `form`, each in a transaction of its own. */
export async function storedBy(run: Run, form: Form, given: unknown): Promise<unknown> {
  try {
    const [row] = await run((conn) =>
      conn.query<{ t: string | null; v: unknown }>(
        `with x as (${FORMS[form]}) select jsonb_typeof(v::jsonb) as t, v from x`,
        [given],
      ),
    );
    return [row?.t ?? null, row?.v ?? null];
  } catch (error) {
    return `refused: ${(error as Error).message}`;
  }
}

/** Every cell of one connection: `{ value: { form: what is stored } }`. */
export async function cellsOf(run: Run): Promise<Record<string, Record<string, unknown>>> {
  const out: Record<string, Record<string, unknown>> = {};
  for (const { name, given } of VALUES) {
    const row: Record<string, unknown> = {};
    out[name] = row;
    for (const form of Object.keys(FORMS) as Form[]) row[form] = await storedBy(run, form, given);
  }
  return out;
}

/** The cells every connection must have; `asText` are the forms whose parameter travels as text. */
export function expectedCells(
  asText: readonly Form[] = ['$n::text::jsonb'],
): Record<string, Record<string, unknown>> {
  const forms = Object.keys(FORMS) as Form[];
  return Object.fromEntries(
    VALUES.map(({ name }) => [
      name,
      Object.fromEntries(forms.map((form) => [form, expected(name, form, asText)])),
    ]),
  );
}
