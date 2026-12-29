// pnpm api:openapi: the OpenAPI 3.1 document of the public API (docs/design/part-09.md 2.3 to 2.5
// and 4.1), written to packages/api-contract/openapi/v1.json; `--stdout` prints the same text
// instead. Made by oRPC's own generator (`OpenAPIGenerator` of @orpc/openapi with the Zod 4
// converter of @orpc/zod) from `publicContract(contract)`: every operation is `POST
// /<group>/<name>` (the generator's default for a procedure without `.route()`), with the error
// codes of errors.ts as responses, a bearer key on every operation and `x-feature` from the
// procedure's meta. The check `public-api` compares the committed file with `openapiDocument`.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { OpenAPIGenerator } from '@orpc/openapi';
import { ZodToJsonSchemaConverter } from '@orpc/zod/zod4';
import { tenantContractModule } from '../contract/current.mjs';

export const DOCUMENT_PATH = 'packages/api-contract/openapi/v1.json';

/** The name of the bearer security scheme applied to every operation. */
export const SECURITY_SCHEME = 'bearerAuth';

/** `value` with the keys of every object sorted; array order kept. */
export function sortKeys(value) {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((k) => [k, sortKeys(value[k])]),
    );
  }
  return value;
}

/** The text of the file: keys sorted at every level, two-space indentation, one newline. */
export const documentText = (doc) => `${JSON.stringify(sortKeys(doc), null, 2)}\n`;

/** `QUERY_LIMIT` to `QueryLimit`. */
const pascal = (code) =>
  code
    .toLowerCase()
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join('');

/** Every `$ref` string under `value`. */
function refsOf(value, out = []) {
  if (Array.isArray(value)) for (const v of value) refsOf(v, out);
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (k === '$ref' && typeof v === 'string') out.push(v);
      else refsOf(v, out);
    }
  }
  return out;
}

/** Drops the common schemas no operation and no other kept schema refers to. */
function dropUnusedSchemas(doc, names) {
  const schemas = doc.components?.schemas ?? {};
  let changed = true;
  while (changed) {
    changed = false;
    for (const name of names) {
      if (!(name in schemas)) continue;
      const ref = `#/components/schemas/${name}`;
      const others = { paths: doc.paths, schemas: { ...schemas, [name]: undefined } };
      if (!refsOf(others).includes(ref)) {
        delete schemas[name];
        changed = true;
      }
    }
  }
}

/**
 * Names the error answers that several operations repeat word for word: the schema of `NOT_FOUND`
 * becomes the component `NotFoundError` and every place refers to it by `$ref`, as the generator
 * itself does for `UndefinedError` only. A code whose schema differs between operations stays
 * written out.
 */
function nameRepeatedErrors(doc) {
  const found = new Map();
  for (const item of Object.values(doc.paths ?? {})) {
    for (const op of Object.values(item)) {
      for (const response of Object.values(op?.responses ?? {})) {
        const any = response?.content?.['application/json']?.schema?.oneOf;
        if (!Array.isArray(any)) continue;
        any.forEach((schema, i) => {
          const code = schema?.properties?.code?.const;
          if (typeof code !== 'string') return;
          const entry = found.get(code) ?? { texts: new Set(), places: [], schema };
          entry.texts.add(JSON.stringify(sortKeys(schema)));
          entry.places.push([any, i]);
          found.set(code, entry);
        });
      }
    }
  }
  for (const [code, { texts, places, schema }] of found) {
    if (texts.size !== 1 || places.length < 2) continue;
    const name = `${pascal(code)}Error`;
    if (name in doc.components.schemas) throw new Error(`openapi: ${name} is named twice`);
    doc.components.schemas[name] = schema;
    for (const [any, i] of places) any[i] = { $ref: `#/components/schemas/${name}` };
  }
}

/**
 * The OpenAPI document of the public procedures of `root`, keys sorted. `mod` is
 * `tenantContractModule(root)`, loaded when omitted.
 */
export async function openapiDocument(root, mod) {
  const m = mod ?? (await tenantContractModule(root));
  const contract = m.publicContract(m.contract);
  // Named components used by `$ref`: the recursive schemas (a `z.lazy` has no other finite
  // form), the record row, money and the `data` of the error codes (each would otherwise be
  // repeated in every operation). One that no public schema reaches is dropped again below.
  const common = {
    ExprNode: m.schemas.exprNodeSchema,
    Json: m.schemas.jsonSchema,
    Money: m.schemas.moneySchema,
    RecordRow: m.schemas.recordRowSchema,
    ...Object.fromEntries(
      Object.entries(m.ERRORS)
        .filter(([, e]) => e.data !== undefined)
        .map(([code, e]) => [`${pascal(code)}Data`, e.data]),
    ),
  };
  // Named for answers: the generator matches a component by its strategy too, and these schemas'
  // answer form is not their request form. `publicApi.schema` holds the access of a record type
  // four times, each with the condition it may carry.
  const answers = {
    ExprNodeResult: m.schemas.exprNodeSchema,
    ResolvedAccess: m.schemas.resolvedAccessSchema,
  };
  const generator = new OpenAPIGenerator({ schemaConverters: [new ZodToJsonSchemaConverter()] });
  const doc = await generator.generate(contract, {
    info: { title: 'Workspace API', version: '1' },
    servers: [
      {
        url: 'https://{workspace}/api/v1',
        variables: { workspace: { default: 'example.vanyre.app' } },
      },
    ],
    security: [{ [SECURITY_SCHEME]: [] }],
    components: {
      securitySchemes: { [SECURITY_SCHEME]: { type: 'http', scheme: 'bearer' } },
    },
    commonSchemas: Object.fromEntries([
      ...Object.entries(common).map(([name, schema]) => [name, { schema }]),
      ...Object.entries(answers).map(([name, schema]) => [name, { schema, strategy: 'output' }]),
      // The generator's own entry for the error without a code of errors.ts, which every error
      // response of every operation allows.
      ['UndefinedError', { error: 'UndefinedError' }],
    ]),
  });
  dropUnusedSchemas(doc, [...Object.keys(common), ...Object.keys(answers)]);
  nameRepeatedErrors(doc);

  // `x-feature`: the feature key of each operation (`operationId` is the dotted path).
  const features = new Map(
    m
      .contractToJson(contract)
      .procedures.map((p) => [p.path, p.meta?.feature])
      .filter(([, f]) => typeof f === 'string'),
  );
  for (const item of Object.values(doc.paths ?? {})) {
    for (const op of Object.values(item)) {
      if (!op || typeof op !== 'object' || typeof op.operationId !== 'string') continue;
      const feature = features.get(op.operationId);
      if (feature === undefined) {
        throw new Error(`${op.operationId}: no feature in the procedure's meta`);
      }
      op['x-feature'] = feature;
    }
  }
  return sortKeys(doc);
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  const text = documentText(await openapiDocument(root));
  if (process.argv.includes('--stdout')) process.stdout.write(text);
  else {
    const file = join(root, DOCUMENT_PATH);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
    console.log(`api:openapi: wrote ${DOCUMENT_PATH} (${Buffer.byteLength(text)} bytes)`);
  }
}
