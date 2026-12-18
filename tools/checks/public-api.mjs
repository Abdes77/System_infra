// A public procedure (meta `publicApi: true`, callable with an API key under /api/v1) must be one
// a key can safely call. The rule (the same words as the JSDoc of `ProcedureMeta.publicApi`): a
// public procedure fails when `scope !== 'tenant'`, when `grant !== undefined` (an empty list
// too), or when `lockExempt === true`.
// The contract comes from the source through tsx (`tenantContractModule`), loaded once. A root
// with a `current/` folder (a selftest fixture) gives it as `current/contract.json`, a
// `ContractJson`, and the generator's output as `current/openapi.json`.
//
// The document rules (T09DS02, docs/design/part-09.md 2.5): the committed
// packages/api-contract/openapi/v1.json (or the file named by `--document=<file>`) must equal what
// `pnpm api:openapi` writes, and its paths must be exactly `/<group>/<name>` of the public
// procedures, each with the single method `post`. A fixture without that file skips them.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DOCUMENT_PATH, openapiDocument, sortKeys } from '../api/openapi.mjs';
import { tenantContractModule } from '../contract/current.mjs';
import { finish, repoRoot } from './lib.mjs';

const args = process.argv.slice(2);
const root = args.find((a) => !a.startsWith('--')) ?? repoRoot;
const documentArg = args.find((a) => a.startsWith('--document='))?.slice('--document='.length);
const errors = [];
const fixture = existsSync(join(root, 'current'));

let json;
let mod;
if (fixture) {
  json = JSON.parse(readFileSync(join(root, 'current', 'contract.json'), 'utf8'));
} else {
  mod = await tenantContractModule(root);
  json = mod.contractToJson(mod.contract);
}

const publicProcedures = json.procedures.filter((p) => p.meta?.publicApi === true);
for (const p of publicProcedures) {
  const meta = p.meta;
  if (meta.scope !== 'tenant') {
    errors.push(
      `${p.path}: public procedure has scope ${JSON.stringify(meta.scope ?? null)}; the rule needs scope 'tenant'`,
    );
  }
  if (meta.grant !== undefined) {
    errors.push(
      `${p.path}: public procedure has a grant (${JSON.stringify(meta.grant)}); the rule allows none, an empty list included`,
    );
  }
  if (meta.lockExempt === true) {
    errors.push(`${p.path}: public procedure is lockExempt; the rule allows none`);
  }
}

// ---------- the document rules ----------

const HTTP_METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];
const MAX_BYTES = 300_000;
const REPAIR = `run \`pnpm api:openapi\`, then commit \`${DOCUMENT_PATH}\``;
const documentFile = documentArg ? resolve(documentArg) : join(root, DOCUMENT_PATH);
const runDocumentRules = !fixture || documentArg !== undefined || existsSync(documentFile);
let documentNote = '';

if (runDocumentRules) {
  let committed;
  if (!existsSync(documentFile)) {
    errors.push(`${DOCUMENT_PATH} is missing; ${REPAIR}`);
  } else {
    const raw = readFileSync(documentFile, 'utf8');
    // The document stays small enough to serve and read (docs/design/part-09.md 4.1).
    if (Buffer.byteLength(raw) >= MAX_BYTES) {
      errors.push(
        `${DOCUMENT_PATH} is ${Buffer.byteLength(raw)} bytes (limit ${MAX_BYTES}); make repeated schemas named components in tools/api/openapi.mjs`,
      );
    }
    try {
      committed = JSON.parse(raw);
    } catch (e) {
      errors.push(`${DOCUMENT_PATH} is not JSON (${e.message}); ${REPAIR}`);
    }
  }
  const generated = fixture
    ? JSON.parse(readFileSync(join(root, 'current', 'openapi.json'), 'utf8'))
    : await openapiDocument(root, mod);
  if (committed !== undefined) {
    if (JSON.stringify(sortKeys(committed)) !== JSON.stringify(sortKeys(generated))) {
      errors.push(`${DOCUMENT_PATH} differs from what the generator writes; ${REPAIR}`);
    }
    // A published path is a promise: exactly POST /<group>/<name> of each public procedure.
    const dotted = fixture ? publicProcedures.map((p) => p.path) : mod.publicPaths(mod.contract);
    const want = new Set(dotted.map((p) => `/${p.split('.').join('/')}`));
    const paths = committed.paths && typeof committed.paths === 'object' ? committed.paths : {};
    for (const [path, item] of Object.entries(paths)) {
      if (!want.has(path)) {
        errors.push(
          `${path}: path is not /<group>/<name> of a public procedure; a published path is fixed (docs/design/part-09.md 2.5)`,
        );
        continue;
      }
      const methods = Object.keys(item ?? {}).filter((k) => HTTP_METHODS.includes(k));
      for (const m of methods.filter((m) => m !== 'post')) {
        errors.push(`${path}: method ${m} is not allowed; every operation is POST`);
      }
      if (!methods.includes('post')) errors.push(`${path}: has no post operation`);
    }
    for (const path of [...want].sort()) {
      if (!(path in paths)) errors.push(`${path}: public procedure missing from the document`);
    }
    // The recursive filter is a named component reached by `$ref`, never inlined.
    const list = paths['/records/list']?.post?.requestBody?.content?.['application/json']?.schema;
    if (list && !JSON.stringify(list.properties?.filter ?? {}).includes('"$ref"')) {
      errors.push(
        '/records/list: the filter of the request body reaches no $ref; pass the recursive filter schema as a common schema in tools/api/openapi.mjs',
      );
    }
    documentNote = `, ${Object.keys(paths).length} paths in ${DOCUMENT_PATH}`;
  }
}

finish('public-api', errors, `${publicProcedures.length} public procedures${documentNote}`);
