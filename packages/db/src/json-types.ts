// The one JSON encoding of every connection of the product. The driver's own serialiser for a json
// or jsonb parameter is `JSON.stringify`, also for a text: `JSON.stringify(x)` given for `$1::jsonb`
// was stored as a JSON string instead of the document. With these types a text is sent as it is (it
// is the JSON text already) and every other value is encoded once, so `$1`, `$1::json`, `$1::jsonb`
// and `$1::text::jsonb` store the same for a text. A text that is no JSON is refused by the
// database. Every connection of the driver takes them (`pnpm check` runs `json-types`; the ones without
// them are listed there, each with its reason); `packages/db/test/json-encoding.test.ts` holds what
// each kind of connection stores.

const asJsonText = (value: unknown): string =>
  typeof value === 'string' ? value : JSON.stringify(value);
const parse = (text: string): unknown => JSON.parse(text);

/** The `types` option of the driver: json (oid 114) and jsonb (oid 3802). */
export const JSON_TYPES = {
  json: { to: 114, from: [114, 3802], serialize: asJsonText, parse },
  jsonb: { to: 3802, from: [] as number[], serialize: asJsonText, parse },
};
