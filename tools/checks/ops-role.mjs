// Fails when product code (packages/*/src, apps/*/{src,server}) outside the places of the background
// work of the staff side uses the reach of a tick (track T12H, Q12.92): a staff request opens no
// tenant database. Comments do not count. Three things are refused:
//  (a) the names `withTickReach`, `tenantReach`, `tenantReachPool` and the property `tenantRole`;
//  (b) a string or a name that begins with OPS_PLATFORM_DATABASE_URL or OPS_TENANT_DATABASE_URL;
//  (c) the string `ops` or `erp_ops` used as a database role: inside the parentheses of a call that
//      takes one, as the value of a `role` or `...Role`, or in a statement that names `DbRole`.
//      Every other `'ops'` (a path, an error key, a list of operations) passes.
//
// The files are read by their syntax tree (@swc/core) and not by `tokens()` of lib.mjs, which takes
// the quote inside a regular expression for the start of a string and would miss the code after it.
//
// Not seen: a handler that calls a function of an allowed tick file, which then uses the reach; a
// name put together at run time; a role that arrives in a variable of another name. The first is what
// the test packages/server-admin/test/reach/no-tenant-db.test.ts holds: no staff request opens a
// tenant database.
import { createRequire } from 'node:module';
import { codeExtensions, finish, isTestPath, read, rootFromArgs, sourceFiles } from './lib.mjs';

const root = rootFromArgs();

const NAMES = new Set(['withTickReach', 'tenantReach', 'tenantReachPool']);
const PROPERTY = 'tenantRole';
const URL_NAME = /^OPS_(?:PLATFORM|TENANT)_DATABASE_URL/;
const ROLE = new Set(['ops', 'erp_ops']);
const ROLE_NAME = /^role$|Role$/;
const ROLE_CALLS = new Set([
  'getTenantDb',
  'platformApi',
  'authDb',
  'openTenantPool',
  'loadDbEnv',
  'tenantDatabaseIds',
  'withConn',
  'setDbRole',
]);
// Only a file that can hold a hit is parsed: by a word of the rules, or by an escape that hides one.
const worthParsing =
  /withTickReach|tenantReach|tenantRole|OPS_(?:PLATFORM|TENANT)|['"`](?:erp_)?ops['"`]|\\[ux]/;

const STAFF = 'packages/server-admin/src/';
const TICK_FOLDERS = ['lifecycle', 'fleet', 'experiments', 'restore', 'jobs', 'ops', 'staff-tasks'];
/** What the job runner may use: it asks the reach before it takes a job. */
const RUNNER = new Set(['tenantRole', 'withTickReach', 'tenantReach']);

function allowed(rel) {
  if (rel.startsWith(STAFF)) {
    const inside = rel.slice(STAFF.length);
    if (inside.split('/').includes('procedures')) return false;
    return inside === 'app.ts' || TICK_FOLDERS.some((f) => inside.startsWith(`${f}/`));
  }
  return rel === 'apps/admin/server/worker.ts' || rel.startsWith('packages/db/src/');
}

let parseSync;
function parse(rel, text) {
  parseSync ??= createRequire(import.meta.url)('@swc/core').parseSync;
  // The parser counts bytes from a start of its own: a first statement marks where the file begins.
  const code = `0;${text.replace(/^\uFEFF/, '').replace(/^#!/, '//')}`;
  const tree = parseSync(code, { syntax: 'typescript', tsx: /x$|\.[cm]?js$/.test(rel) });
  const bytes = Buffer.from(code);
  const lineAt = (start) =>
    bytes
      .subarray(0, start - tree.span.start)
      .toString()
      .split('\n').length;
  return { tree, lineAt };
}

const isNode = (value) => typeof value?.type === 'string';
/**
 * The nodes directly below `node`. The parser gives some parts no type of their own, the arguments of
 * a call and the function of a class method, a getter or a setter: what stands in them counts here.
 */
const childrenOf = (node) =>
  Object.entries(node)
    .filter(([key]) => key !== 'span')
    .flatMap(([, value]) => (Array.isArray(value) ? value : [value]))
    .flatMap((v) => (v && typeof v === 'object' && !isNode(v) ? childrenOf(v) : [v]))
    .filter(isNode);

/** Where `node` starts. A property of an object has no span of its own: its first part has one. */
const startOf = (node) => node.span?.start ?? childrenOf(node).map(startOf).find(Boolean);

/** The name an identifier, a string key or a computed string key stands for. */
function keyName(key) {
  if (!key) return undefined;
  if (key.type === 'Computed') return keyName(key.expression);
  if (key.type === 'Identifier' || key.type === 'StringLiteral') return key.value;
  return undefined;
}

/** The property a node names, if it is one that names a property. */
function propertyOf(node, parent) {
  switch (node.type) {
    case 'MemberExpression':
      return node.property;
    case 'KeyValueProperty':
    case 'KeyValuePatternProperty':
    case 'AssignmentPatternProperty':
    case 'ClassProperty':
    case 'TsPropertySignature':
    case 'MethodProperty':
    case 'GetterProperty':
    case 'SetterProperty':
    case 'ClassMethod':
      return node.key;
    case 'Identifier':
      // `{ tenantRole }`: the name stands for the property itself.
      return parent?.type === 'ObjectExpression' ? node : undefined;
    default:
      return undefined;
  }
}

/** The text of a string or of a template without an expression; otherwise undefined. */
function wholeString(node) {
  if (node.type === 'StringLiteral') return node.value;
  if (node.type === 'TemplateLiteral' && node.quasis.length === 1) {
    return node.quasis[0].cooked;
  }
  return undefined;
}

const WRAPPERS = new Set([
  'ParenthesisExpression',
  'TsAsExpression',
  'TsConstAssertion',
  'TsSatisfiesExpression',
  'TsNonNullExpression',
  'TsTypeAssertion',
]);

/** Whether the value of `parent` is `child` itself or one of the values it chooses from. */
function hands(parent, child) {
  if (WRAPPERS.has(parent.type)) return true;
  if (parent.type === 'ConditionalExpression') return child !== parent.test;
  return parent.type === 'BinaryExpression' && ['||', '??', '&&'].includes(parent.operator);
}

/** The name `holder` gives to `value`, when it is a property, a variable or a constant. */
function nameOfValue(holder, value) {
  switch (holder?.type) {
    case 'KeyValueProperty':
    case 'ClassProperty':
      return holder.value === value ? keyName(holder.key) : undefined;
    case 'VariableDeclarator':
      return holder.init === value ? keyName(holder.id) : undefined;
    case 'AssignmentExpression':
    case 'AssignmentPattern': {
      if (holder.right !== value) return undefined;
      const { left } = holder;
      return left.type === 'MemberExpression' ? keyName(left.property) : keyName(left);
    }
    case 'AssignmentPatternProperty':
      return holder.value === value ? keyName(holder.key) : undefined;
    case 'JSXAttribute':
      return holder.value === value ? keyName(holder.name) : undefined;
    default:
      return undefined;
  }
}

/** The name of the called function: also of `f?.()`, `a?.f()` and `f!()`. */
function calledName(call) {
  let { callee } = call;
  while (WRAPPERS.has(callee.type) || callee.type === 'OptionalChainingExpression') {
    callee = callee.base ?? callee.expression;
  }
  return callee.type === 'MemberExpression' ? keyName(callee.property) : keyName(callee);
}

/** Whether `DbRole` is named in `node`: used, used by its module (`db.DbRole`) or declared. */
const namesDbRole = (node) =>
  (node.type === 'Identifier' && node.value === 'DbRole') || childrenOf(node).some(namesDbRole);

/** Why the string `node` below `above` (outermost first) is used as a role; otherwise undefined. */
function roleUse(node, above) {
  for (let i = above.length - 1; i >= 0; i--) {
    const call = above[i];
    if (call.type !== 'CallExpression' || above[i + 1] === call.callee) continue;
    if (node === call.callee) continue;
    if (ROLE_CALLS.has(calledName(call))) return `given to ${calledName(call)}()`;
  }
  let value = node;
  let i = above.length - 1;
  while (i >= 0 && hands(above[i], value)) value = above[i--];
  const name = nameOfValue(above[i], value);
  if (name !== undefined && ROLE_NAME.test(name)) return `the value of ${name}`;
  const statement = above.findLast((n) => /(?:Statement|Declaration)$/.test(n.type));
  if (statement && namesDbRole(statement)) return 'in a statement that names DbRole';
  return undefined;
}

const errors = [];
const files = sourceFiles(root, { extensions: codeExtensions, skip: isTestPath }).filter((rel) =>
  /^(?:packages\/[^/]+\/src|apps\/[^/]+\/(?:src|server))\//.test(rel),
);
for (const rel of files) {
  if (allowed(rel)) continue;
  const text = read(root, rel);
  if (!worthParsing.test(text)) continue;
  let parsed;
  try {
    parsed = parse(rel, text);
  } catch (error) {
    errors.push(`${rel}: cannot be parsed (${String(error?.message ?? error).split('\n')[0]})`);
    continue;
  }
  const runner = rel.startsWith('packages/jobs/src/') ? RUNNER : new Set();
  const found = new Set();
  const hit = (node, what) =>
    found.add(
      `${rel}:${parsed.lineAt(startOf(node))}: ${what}: a staff request opens no tenant database: docs/HOWTO.md`,
    );
  const visit = (node, above) => {
    const parent = above.at(-1);
    const string = wholeString(node);
    const word =
      node.type === 'Identifier' || node.type === 'StringLiteral'
        ? node.value
        : node.type === 'TemplateElement'
          ? node.cooked
          : undefined;
    if (node.type === 'Identifier' && NAMES.has(word) && !runner.has(word)) hit(node, word);
    const property = propertyOf(node, parent);
    if (property) {
      const name = keyName(property);
      // A name written as a string (`x['withTickReach']`); identifiers are met above.
      const quoted = property.type === 'Computed' || property.type === 'StringLiteral';
      if (name === PROPERTY && !runner.has(name)) hit(node, `the property ${name}`);
      else if (quoted && NAMES.has(name) && !runner.has(name)) hit(node, name);
    }
    if (word !== undefined && URL_NAME.test(word)) hit(node, word);
    if (ROLE.has(string)) {
      const use = roleUse(node, above);
      if (use) hit(node, `the role '${string}' ${use}`);
    }
    above.push(node);
    for (const child of childrenOf(node)) visit(child, above);
    above.pop();
  };
  visit(parsed.tree, []);
  errors.push(...found);
}
finish('ops-role', errors, `${files.length} files`);
