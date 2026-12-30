// The renderer of generated migrations (design docs/design/part-33.md 2.5, 2.6, 4.1, 5.1).
// It is the only path from data to DDL: a plan is validated again by `parseTypeTablePlan`, ids
// become names only through `generatedTableName` and `fieldColumn`, column kinds and base column
// types and defaults are looked up in fixed maps, and every other word is a fixed word of these
// templates. `checkRenderedSql` then parses the text against the grammar of the templates, so a
// rendered or replayed migration holds nothing else. Pure: no database, no environment.
import {
  type ColumnKind,
  fieldColumn,
  GeneratedPlanError,
  generatedTableName,
  parseTypeTablePlan,
  planHash,
  type TypeTablePlan,
} from './plan.ts';

/** A column of the json records table (catalog), copied onto a generated table. */
export interface BaseColumn {
  name: string;
  type: string;
  notNull: boolean;
  default: string | null;
}

export type GeneratedMigrationKind = 'create' | 'columns' | 'index' | 'parity';

export interface RenderedMigration {
  name: string;
  kind: GeneratedMigrationKind;
  sql: string;
  noTransaction: boolean;
  tableName: string;
}

/** The first line of a migration that runs outside a transaction (as the migration files). */
export const NO_TRANSACTION_LINE = '-- erp:no-transaction';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const BASE_NAME = /^[a-z][a-z0-9_]{0,62}$/;
const TABLE = /^rt_m_[0-9a-f]{40}$/;
const FIELD_COLUMN = /^f_[0-9a-f]{32}(_currency)?$/;
/** The fixed suffixes of constraint and index names: `p` is the field's 1-based plan position. */
const OBJECT_SUFFIX = /^(pkey|cv|cx|c[1-9][0-9]{0,2}|type|owner|created|i[1-9][0-9]{0,2}u?)$/;
const MONEY_SUFFIX = /^c[1-9][0-9]{0,2}$/;
const INDEX_SUFFIX = /^(type|owner|created|i[1-9][0-9]{0,2}u?)$/;
/** The column index of a field; with `u` it is the index on the whole value of a text. */
const COLUMN_INDEX_SUFFIX = /^i[1-9][0-9]{0,2}$/;
const WHOLE_INDEX_SUFFIX = /^i[1-9][0-9]{0,2}u$/;
const MAX_NAME = 63;

/** The base column types the renderer accepts (catalog `format_type` spelling). */
const BASE_TYPES: Readonly<Record<string, string>> = {
  uuid: 'uuid',
  integer: 'integer',
  bigint: 'bigint',
  text: 'text',
  'timestamp with time zone': 'timestamp with time zone',
  boolean: 'boolean',
  jsonb: 'jsonb',
  numeric: 'numeric',
  date: 'date',
};
const INTEGER_DEFAULT = /^(0|[1-9][0-9]{0,17})$/;
/**
 * The other defaults, as `pg_get_expr` writes them. `tools/checks/record-tables.mjs` reads these
 * three constants: a migration may not add a column to a json records table outside them.
 */
const FIXED_DEFAULTS = new Set(['now()', "'{}'::jsonb", 'false', 'true', "''::text"]);

/** The type of a field column per kind (records.md 2.1); money adds `<col>_currency text`. */
const KIND_TYPES: Readonly<Record<ColumnKind, string>> = {
  text: 'text',
  numeric: 'numeric',
  money: 'bigint',
  date: 'date',
  timestamptz: 'timestamptz',
  boolean: 'boolean',
  jsonb: 'jsonb',
  uuid: 'uuid',
};
/**
 * The most characters a text may have to be in the index on its whole value (`_i<p>u`). An index
 * row takes at most 2,704 bytes and 500 characters are at most 2,000, so no text makes a save fail:
 * a longer one is only in the column index, by its md5 (`_i<p>`, 32 characters for any value). Under
 * row security a comparison is the condition of an index only when its functions are leakproof, as
 * `md5(text)` and `texteq` are and `left` is not (docs/DECISIONS.md, TS10BS13a). A lookup must
 * repeat the condition `500 >= length(f)` and the collation "C" to be answered by the whole value.
 */
export const WHOLE_TEXT_LENGTH = 500;
/** Kinds without a field index (2.5: unselective, or an extension the migrator may not create). */
const UNINDEXED: ReadonlySet<ColumnKind> = new Set(['boolean', 'jsonb']);

/** Base columns every generated table needs: the key, the checks and the base indexes use them. */
const REQUIRED_BASE = [
  'tenant_id',
  'id',
  'type_id',
  'owner_id',
  'created_at',
  'version',
  'deleted_at',
];
const KEY_BASE = new Set(['tenant_id', 'id', 'type_id']);
/** Names a base column may not take: the json columns, the extra column, the generated prefixes. */
const RESERVED_BASE = new Set(['data', 'data_long', 'extra']);

function refuse(message: string): never {
  throw new GeneratedPlanError('generated_plan_invalid', message);
}

function q(identifier: string): string {
  // Every identifier reaching here is built from a checked id or a checked base name; the guard
  // keeps the quoting closed even if a caller inside this file passed something else.
  if (!/^[a-z0-9_]+$/.test(identifier) || identifier.length > MAX_NAME) {
    refuse('identifier outside the patterns');
  }
  return `"${identifier}"`;
}

function checkKeys(input: unknown, keys: readonly string[], what: string): Record<string, unknown> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    refuse(`${what} is not an object`);
  }
  const record = input as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!keys.includes(key)) refuse(`${what} has an unknown member`);
  }
  return record;
}

function checkId(id: unknown, what: string): string {
  if (typeof id !== 'string' || !UUID.test(id)) {
    throw new GeneratedPlanError('generated_id_invalid', `${what} is not a lower-case uuid`);
  }
  return id;
}

function checkN(n: unknown): number {
  if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 1) {
    refuse('n is not a safe integer of at least 1');
  }
  return n;
}

function checkBaseColumns(input: unknown, what: string): BaseColumn[] {
  if (!Array.isArray(input)) refuse(`${what} is not a list`);
  const seen = new Set<string>();
  return input.map((raw, i) => {
    const column = checkKeys(raw, ['name', 'type', 'notNull', 'default'], `${what}[${i}]`);
    const { name, type, notNull } = column;
    const fallback = column.default;
    if (typeof name !== 'string' || !BASE_NAME.test(name)) {
      refuse(`${what}[${i}] name outside the pattern`);
    }
    if (RESERVED_BASE.has(name) || name.startsWith('f_') || name.startsWith('rt_m_')) {
      refuse(`${what}[${i}] name is reserved`);
    }
    if (seen.has(name)) refuse(`${what}[${i}] name repeated`);
    seen.add(name);
    if (typeof type !== 'string' || !Object.hasOwn(BASE_TYPES, type)) {
      refuse(`${what}[${i}] type outside the fixed map`);
    }
    if (typeof notNull !== 'boolean') refuse(`${what}[${i}] notNull is not a boolean`);
    if (
      fallback !== null &&
      (typeof fallback !== 'string' ||
        !(FIXED_DEFAULTS.has(fallback) || INTEGER_DEFAULT.test(fallback)))
    ) {
      refuse(`${what}[${i}] default outside the fixed set`);
    }
    return { name, type: BASE_TYPES[type] as string, notNull, default: fallback };
  });
}

/** One column definition from a checked base column: name, type, `not null`, default. */
function baseColumnSql(column: BaseColumn): string {
  let out = `${q(column.name)} ${column.type}`;
  if (column.notNull) out += ' not null';
  if (column.default !== null) out += ` default ${column.default}`;
  return out;
}

interface PlannedColumn {
  position: number;
  kind: ColumnKind;
  text: boolean;
  indexed: boolean;
  column: string;
}

function planned(plan: TypeTablePlan): PlannedColumn[] {
  return plan.columns.map((c, i) => ({
    position: i + 1,
    kind: c.kind,
    text: c.text,
    indexed: c.indexed,
    column: fieldColumn(c.fieldId),
  }));
}

function fieldColumnsSql(c: PlannedColumn): string[] {
  const out = [`${q(c.column)} ${KIND_TYPES[c.kind]}`];
  if (c.kind === 'money') out.push(`${q(`${c.column}_currency`)} text`);
  return out;
}

function moneyCheckSql(table: string, c: PlannedColumn): string {
  return (
    `constraint ${q(`${table}_c${c.position}`)} check ((${q(c.column)} is null) = ` +
    `(${q(`${c.column}_currency`)} is null))`
  );
}

const ref = (table: string) => `${q('tenant')}.${q(table)}`;
const LIVE = `where ${q('deleted_at')} is null`;

/** What an index holds between the type and the id, and which texts it leaves out, if any. */
interface IndexParts {
  suffix: string;
  middle: string[];
  /** The text column whose values above `WHOLE_TEXT_LENGTH` characters are not in the index. */
  upTo?: string;
}

/**
 * The base and field indexes of a table, each `(tenant_id, type_id, …, id) where deleted_at is null`,
 * and for the whole value of a text `and 500 >= length(f)`.
 */
function indexSql(table: string, index: IndexParts, concurrently: boolean): string {
  const head = concurrently ? 'create index concurrently if not exists' : 'create index';
  const columns = [q('tenant_id'), q('type_id'), ...index.middle, q('id')].join(', ');
  const short = index.upTo ? ` and ${WHOLE_TEXT_LENGTH} >= length(${q(index.upTo)})` : '';
  return `${head} ${q(`${table}_${index.suffix}`)} on ${ref(table)} (${columns}) ${LIVE}${short}`;
}

/**
 * The field indexes of one column of 2.5's table: zero, one, or two (text with `text: true`). The
 * column index of a text holds the md5 of the value, for a lookup of any length that then compares
 * the value on the row. The second one holds the whole value up to `WHOLE_TEXT_LENGTH` characters,
 * so a lookup is answered from the index alone. Its order is that of the bytes, which no new
 * version of a collation changes; no index serves sorting by a text.
 */
function fieldIndexes(c: PlannedColumn): IndexParts[] {
  if (UNINDEXED.has(c.kind)) return [];
  if (c.kind === 'money') {
    return [
      {
        suffix: `i${c.position}`,
        middle: [`${q(`${c.column}_currency`)} collate "C"`, q(c.column)],
      },
    ];
  }
  const column = c.kind === 'text' ? `md5(${q(c.column)})` : q(c.column);
  const out: IndexParts[] = [{ suffix: `i${c.position}`, middle: [column] }];
  if (c.kind === 'text' && c.text) {
    out.push({
      suffix: `i${c.position}u`,
      middle: [`${q(c.column)} collate "C"`],
      upTo: c.column,
    });
  }
  return out;
}

function finish(
  table: string,
  kind: GeneratedMigrationKind,
  n: number,
  statements: string[],
  noTransaction = false,
): RenderedMigration {
  const body = statements.map((s) => `${s};`).join('\n');
  const sql = noTransaction ? `${NO_TRANSACTION_LINE}\n${body}\n` : `${body}\n`;
  if (!isOfKind(kind, checkRenderedSql(sql))) refuse('the statements are not those of the kind');
  return { name: `g_${table}_${kind}_${n}`, kind, sql, noTransaction, tableName: table };
}

function planOf(input: unknown): TypeTablePlan {
  return parseTypeTablePlan(input);
}

function columnOf(columns: PlannedColumn[], plan: TypeTablePlan, fieldId: unknown, what: string) {
  const id = checkId(fieldId, what);
  const index = plan.columns.findIndex((c) => c.fieldId === id);
  if (index < 0) refuse(`${what} is not a field of the plan`);
  return columns[index] as PlannedColumn;
}

/** `create`: the table of 2.5, its checks, protect, comment, the base and field indexes. */
export function renderCreate(i: {
  tenantId: string;
  plan: TypeTablePlan;
  base: BaseColumn[];
  n: number;
}): RenderedMigration {
  const input = checkKeys(i, ['tenantId', 'plan', 'base', 'n'], 'input');
  const tenantId = checkId(input.tenantId, 'tenant id');
  const plan = planOf(input.plan);
  const base = checkBaseColumns(input.base, 'base');
  const n = checkN(input.n);
  const names = new Map(base.map((c) => [c.name, c]));
  for (const name of REQUIRED_BASE) {
    const column = names.get(name);
    if (!column) refuse('base lacks a required column');
    if (KEY_BASE.has(name) && (column.type !== 'uuid' || !column.notNull)) {
      refuse('base key column is not a uuid not null');
    }
  }
  const table = generatedTableName(tenantId, plan.typeId);
  const columns = planned(plan);

  const definitions = [
    ...base.map(baseColumnSql),
    ...columns.flatMap(fieldColumnsSql),
    `${q('extra')} jsonb not null default '{}'::jsonb`,
    `constraint ${q(`${table}_pkey`)} primary key (${q('tenant_id')}, ${q('id')})`,
    `constraint ${q(`${table}_cv`)} check (${q('version')} >= 1)`,
    `constraint ${q(`${table}_cx`)} check (jsonb_typeof(${q('extra')}) = 'object')`,
    ...columns.filter((c) => c.kind === 'money').map((c) => moneyCheckSql(table, c)),
  ];
  const comment = JSON.stringify({ tenantId, typeId: plan.typeId, plan: planHash(plan) });
  const statements = [
    `create table ${ref(table)} (\n  ${definitions.join(',\n  ')}\n)`,
    `select tenant_fn.protect('tenant.${table}')`,
    `comment on table ${ref(table)} is '${comment}'`,
    indexSql(table, { suffix: 'type', middle: [] }, false),
    indexSql(table, { suffix: 'owner', middle: [q('owner_id')] }, false),
    indexSql(table, { suffix: 'created', middle: [q('created_at')] }, false),
    ...columns
      .filter((c) => c.indexed)
      .flatMap((c) => fieldIndexes(c).map((x) => indexSql(table, x, false))),
  ];
  return finish(table, 'create', n, statements);
}

/** `columns`: `add column` for the given fields of the plan, nullable, and their money checks. */
export function renderColumns(i: {
  tenantId: string;
  plan: TypeTablePlan;
  fieldIds: string[];
  n: number;
}): RenderedMigration {
  const input = checkKeys(i, ['tenantId', 'plan', 'fieldIds', 'n'], 'input');
  const tenantId = checkId(input.tenantId, 'tenant id');
  const plan = planOf(input.plan);
  const n = checkN(input.n);
  if (!Array.isArray(input.fieldIds) || input.fieldIds.length === 0) {
    refuse('fieldIds is not a non-empty list');
  }
  const table = generatedTableName(tenantId, plan.typeId);
  const all = planned(plan);
  const chosen = input.fieldIds.map((id, k) => columnOf(all, plan, id, `fieldIds[${k}]`));
  if (new Set(chosen.map((c) => c.position)).size !== chosen.length) {
    refuse('fieldIds repeats a field');
  }
  chosen.sort((a, b) => a.position - b.position);
  const statements = [
    ...chosen.flatMap((c) =>
      fieldColumnsSql(c).map((d) => `alter table ${ref(table)} add column ${d}`),
    ),
    // The new columns are null in every row, so `not valid` skips a scan under the table lock and
    // still checks every later write.
    ...chosen
      .filter((c) => c.kind === 'money')
      .map((c) => `alter table ${ref(table)} add ${moneyCheckSql(table, c)} not valid`),
  ];
  return finish(table, 'columns', n, statements);
}

/**
 * `index`: one `create index concurrently if not exists`, outside a transaction. The field must
 * be `indexed` in the plan and of an indexed kind. A text field with `text: true` has two indexes
 * (2.5); `variant: 'whole'` renders the second, on the whole value, the default the column index.
 */
export function renderIndex(i: {
  tenantId: string;
  plan: TypeTablePlan;
  fieldId: string;
  n: number;
  variant?: 'column' | 'whole';
}): RenderedMigration {
  const input = checkKeys(i, ['tenantId', 'plan', 'fieldId', 'n', 'variant'], 'input');
  const tenantId = checkId(input.tenantId, 'tenant id');
  const plan = planOf(input.plan);
  const n = checkN(input.n);
  const variant = input.variant ?? 'column';
  if (variant !== 'column' && variant !== 'whole') refuse('variant outside the enum');
  const table = generatedTableName(tenantId, plan.typeId);
  const column = columnOf(planned(plan), plan, input.fieldId, 'fieldId');
  if (!column.indexed) refuse('fieldId is not indexed in the plan');
  const indexes = fieldIndexes(column);
  const chosen = variant === 'whole' ? indexes[1] : indexes[0];
  if (!chosen) refuse('the field has no index of that variant');
  return finish(table, 'index', n, [indexSql(table, chosen, true)], true);
}

/** `parity`: `add column` per system column the records table has and the generated table lacks. */
export function renderParity(i: {
  tenantId: string;
  typeId: string;
  missing: BaseColumn[];
  n: number;
}): RenderedMigration {
  const input = checkKeys(i, ['tenantId', 'typeId', 'missing', 'n'], 'input');
  const tenantId = checkId(input.tenantId, 'tenant id');
  const typeId = checkId(input.typeId, 'type id');
  const missing = checkBaseColumns(input.missing, 'missing');
  const n = checkN(input.n);
  if (missing.length === 0) refuse('missing is empty');
  for (const column of missing) {
    // The migration rule: a new not-null column on an existing table needs a default.
    if (column.notNull && column.default === null)
      refuse('missing column not null without default');
  }
  const table = generatedTableName(tenantId, typeId);
  const statements = missing.map((c) => `alter table ${ref(table)} add column ${baseColumnSql(c)}`);
  return finish(table, 'parity', n, statements);
}

// ---------------------------------------------------------------------------------------------
// The final check: the grammar of the templates above, nothing else.

type Token =
  | { t: 'word'; v: string }
  | { t: 'ident'; v: string }
  | { t: 'string'; v: string }
  | { t: 'number'; v: string }
  | { t: 'punct'; v: string };

function sqlRefused(why: string): never {
  throw new GeneratedPlanError('generated_plan_invalid', `rendered sql refused (${why})`);
}

function tokenize(sql: string): Token[] {
  const out: Token[] = [];
  let k = 0;
  // The one comment allowed: the no-transaction line, exactly, as the very first line.
  if (sql.startsWith(`${NO_TRANSACTION_LINE}\n`)) k = NO_TRANSACTION_LINE.length + 1;
  while (k < sql.length) {
    const ch = sql[k] as string;
    if (ch === ' ' || ch === '\n') {
      k++;
      continue;
    }
    if (/[a-z_]/.test(ch)) {
      const m = /^[a-z_][a-z0-9_]*/.exec(sql.slice(k)) as RegExpExecArray;
      out.push({ t: 'word', v: m[0] });
      k += m[0].length;
      continue;
    }
    if (/[0-9]/.test(ch)) {
      const m = /^[0-9]+/.exec(sql.slice(k)) as RegExpExecArray;
      if (/^[a-z_]/.test(sql.slice(k + m[0].length))) sqlRefused('malformed number');
      out.push({ t: 'number', v: m[0] });
      k += m[0].length;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const end = sql.indexOf(ch, k + 1);
      if (end < 0) sqlRefused('unterminated quote');
      if (sql[end + 1] === ch) sqlRefused('escaped quote');
      const v = sql.slice(k + 1, end);
      if (ch === '"' && (v.length === 0 || v.length > MAX_NAME)) sqlRefused('name length');
      out.push({ t: ch === '"' ? 'ident' : 'string', v });
      k = end + 1;
      continue;
    }
    const two = sql.slice(k, k + 2);
    if (two === '>=' || two === '::') {
      out.push({ t: 'punct', v: two });
      k += 2;
      continue;
    }
    if ('(),.;='.includes(ch)) {
      out.push({ t: 'punct', v: ch });
      k++;
      continue;
    }
    // `--`, `/*`, `$`, `\`, tabs, carriage returns and everything else.
    sqlRefused('character outside the templates');
  }
  return out;
}

const COLUMN_TYPES = [
  ['uuid'],
  ['integer'],
  ['bigint'],
  ['text'],
  ['timestamp', 'with', 'time', 'zone'],
  ['timestamptz'],
  ['boolean'],
  ['jsonb'],
  ['numeric'],
  ['date'],
];
const JSON_COMMENT =
  /^\{"tenantId":"([0-9a-f-]{36})","typeId":"([0-9a-f-]{36})","plan":"[0-9a-f]{64}"\}$/;

/** What one statement of rendered SQL is, and the columns it makes, adds or uses, in order. */
export interface RenderedStatement {
  kind:
    | 'create_table'
    | 'protect'
    | 'comment'
    | 'index'
    | 'index_concurrently'
    | 'add_base_column'
    | 'add_field_column'
    | 'add_check';
  columns: string[];
}

/** The statements of each kind of migration, in the order its template writes them. */
const STATEMENTS: Readonly<Record<GeneratedMigrationKind, RegExp>> = {
  create: /^create_table protect comment( index)+$/,
  columns: /^add_field_column( add_field_column)*( add_check)*$/,
  index: /^index_concurrently$/,
  parity: /^add_base_column( add_base_column)*$/,
};

/** Whether `statements` (of `checkRenderedSql`) are those a migration of `kind` holds. */
export function isOfKind(
  kind: GeneratedMigrationKind,
  statements: readonly RenderedStatement[],
): boolean {
  return STATEMENTS[kind].test(statements.map((s) => s.kind).join(' '));
}

/** What every `create` has whatever its plan: the key, two checks and three indexes. */
const CREATE_OBJECTS = ['pkey', 'cv', 'cx', 'type', 'owner', 'created'];

interface ParseState {
  table: string | null;
  created: boolean;
  /** The suffixes of the constraints and indexes named so far. */
  objects: Set<string>;
}

/** A cursor over one statement's tokens; each `expect…` consumes or refuses. */
class Statement {
  private k = 0;
  constructor(
    private readonly tokens: Token[],
    private readonly state: ParseState,
  ) {}
  private peek(offset = 0): Token | undefined {
    return this.tokens[this.k + offset];
  }
  isWord(...words: string[]): boolean {
    return words.every((w, j) => {
      const t = this.peek(j);
      return t?.t === 'word' && t.v === w;
    });
  }
  word(...words: string[]): void {
    for (const w of words) {
      const t = this.peek();
      if (t?.t !== 'word' || t.v !== w) sqlRefused('unexpected word');
      this.k++;
    }
  }
  takeWord(...words: string[]): boolean {
    if (!this.isWord(...words)) return false;
    this.k += words.length;
    return true;
  }
  punct(p: string): void {
    const t = this.peek();
    if (t?.t !== 'punct' || t.v !== p) sqlRefused('unexpected punctuation');
    this.k++;
  }
  isPunct(p: string): boolean {
    const t = this.peek();
    return t?.t === 'punct' && t.v === p;
  }
  private ident(): string {
    const t = this.peek();
    if (t?.t !== 'ident') sqlRefused('identifier expected');
    this.k++;
    return t.v;
  }
  private string(): string {
    const t = this.peek();
    if (t?.t !== 'string') sqlRefused('string expected');
    this.k++;
    return t.v;
  }
  private sameTable(hex: string): void {
    if (this.state.table === null) this.state.table = hex;
    else if (this.state.table !== hex) sqlRefused('more than one table');
  }
  /** `"tenant"."rt_m_<40 hex>"`. */
  table(): string {
    if (this.ident() !== 'tenant') sqlRefused('schema outside tenant');
    this.punct('.');
    const name = this.ident();
    if (!TABLE.test(name)) sqlRefused('table name outside the pattern');
    this.sameTable(name);
    return name;
  }
  /** `"rt_m_<40 hex>_<fixed suffix>"` of the statement's table, not named before; the suffix. */
  objectName(): string {
    const name = this.ident();
    const table = name.slice(0, 45);
    const suffix = name.slice(46);
    if (!TABLE.test(table) || name[45] !== '_' || !OBJECT_SUFFIX.test(suffix)) {
      sqlRefused('object name outside the pattern');
    }
    this.sameTable(table);
    if (this.state.objects.has(suffix)) sqlRefused('object name repeated');
    this.state.objects.add(suffix);
    return suffix;
  }
  /** A column: `f_<32 hex>[_currency]` or a base name (never another reserved prefix). */
  column(exact?: string): string {
    const name = this.ident();
    if (exact !== undefined) {
      if (name !== exact) sqlRefused('unexpected column');
      return name;
    }
    const field = FIELD_COLUMN.test(name);
    const base =
      BASE_NAME.test(name) &&
      !name.startsWith('f_') &&
      !name.startsWith('rt_m_') &&
      !RESERVED_BASE.has(name);
    if (!field && !base && name !== 'extra') sqlRefused('column name outside the patterns');
    return name;
  }
  /** Answers the column's name. */
  private columnDefinition(): string {
    const name = this.column();
    const type = COLUMN_TYPES.find((words) => this.isWord(...words));
    if (!type) sqlRefused('column type outside the map');
    this.word(...type);
    this.takeWord('not', 'null');
    if (this.takeWord('default')) {
      if (this.takeWord('now')) {
        this.punct('(');
        this.punct(')');
      } else if (this.peek()?.t === 'number') {
        const v = (this.peek() as Token).v;
        if (!INTEGER_DEFAULT.test(v)) sqlRefused('default outside the set');
        this.k++;
      } else if (!this.takeWord('false') && !this.takeWord('true')) {
        const v = this.string();
        if (v !== '{}' && v !== '') sqlRefused('default outside the set');
        this.punct('::');
        this.word(v === '' ? 'text' : 'jsonb');
      }
    }
    return name;
  }
  /** Answers the two columns of the pair. */
  private moneyCheck(): string[] {
    this.punct('(');
    this.punct('(');
    const value = this.column();
    this.word('is', 'null');
    this.punct(')');
    this.punct('=');
    this.punct('(');
    const currency = this.column(`${value}_currency`);
    this.word('is', 'null');
    this.punct(')');
    this.punct(')');
    if (!FIELD_COLUMN.test(value) || value.endsWith('_currency')) sqlRefused('money check');
    return [value, currency];
  }
  /** A constraint of a `create table`; its name says which one it is. */
  private constraint(): void {
    this.word('constraint');
    const suffix = this.objectName();
    if (suffix === 'pkey') {
      this.word('primary', 'key');
      this.punct('(');
      this.column('tenant_id');
      this.punct(',');
      this.column('id');
      this.punct(')');
      return;
    }
    this.word('check');
    if (suffix === 'cv') {
      this.punct('(');
      this.column('version');
      this.punct('>=');
      const one = this.peek();
      if (one?.t !== 'number' || one.v !== '1') sqlRefused('version check');
      this.k++;
      this.punct(')');
      return;
    }
    if (suffix === 'cx') {
      this.punct('(');
      this.word('jsonb_typeof');
      this.punct('(');
      this.column('extra');
      this.punct(')');
      this.punct('=');
      if (this.string() !== 'object') sqlRefused('extra check');
      this.punct(')');
      return;
    }
    this.moneyConstraint(suffix);
  }
  private moneyConstraint(suffix: string): string[] {
    if (!MONEY_SUFFIX.test(suffix)) sqlRefused('constraint under the name of another object');
    return this.moneyCheck();
  }
  private createTable(): RenderedStatement {
    this.word('create', 'table');
    this.table();
    this.punct('(');
    const columns: string[] = [];
    for (;;) {
      if (this.isWord('constraint')) this.constraint();
      else columns.push(this.columnDefinition());
      if (this.isPunct(')')) break;
      this.punct(',');
    }
    this.punct(')');
    this.state.created = true;
    return { kind: 'create_table', columns };
  }
  private alterTable(): RenderedStatement {
    this.word('alter', 'table');
    this.table();
    this.word('add');
    if (this.takeWord('column')) {
      const name = this.columnDefinition();
      if (name === 'extra') sqlRefused('the extra column outside its create');
      const kind = FIELD_COLUMN.test(name) ? 'add_field_column' : 'add_base_column';
      return { kind, columns: [name] };
    }
    this.word('constraint');
    const suffix = this.objectName();
    this.word('check');
    const columns = this.moneyConstraint(suffix);
    this.takeWord('not', 'valid');
    return { kind: 'add_check', columns };
  }
  /** `"f_<32 hex>"`: the value of a field, never a currency or a base column. */
  private textColumn(): string {
    const name = this.column();
    if (!FIELD_COLUMN.test(name) || name.endsWith('_currency')) sqlRefused('text index column');
    return name;
  }
  /** `md5("f_<32 hex>")`: the one call an index may hold. Answers the column's name. */
  private textDigest(): string {
    this.word('md5');
    this.punct('(');
    const name = this.textColumn();
    this.punct(')');
    return name;
  }
  /** `and 500 >= length("f_<32 hex>")`, of the column the index holds. */
  private wholeOnly(column: string): void {
    this.word('and');
    const most = this.peek();
    if (most?.t !== 'number' || most.v !== String(WHOLE_TEXT_LENGTH)) sqlRefused('text length');
    this.k++;
    this.punct('>=');
    this.word('length');
    this.punct('(');
    this.column(column);
    this.punct(')');
  }
  private createIndex(alone: boolean): RenderedStatement {
    this.word('create', 'index');
    const concurrently = this.takeWord('concurrently');
    if (concurrently) this.word('if', 'not', 'exists');
    // A plain index only on a table this SQL created (in its transaction); one built concurrently
    // only alone, outside a transaction: the two cases the migration check allows.
    if (concurrently !== alone) sqlRefused('index outside its migration kind');
    if (!concurrently && !this.state.created) sqlRefused('index on an existing table');
    const suffix = this.objectName();
    if (!INDEX_SUFFIX.test(suffix)) sqlRefused('index under the name of a constraint');
    this.word('on');
    this.table();
    this.punct('(');
    const columns = [this.column('tenant_id')];
    this.punct(',');
    columns.push(this.column('type_id'));
    this.punct(',');
    // The column of an index on a whole text; its name is taken by that form alone.
    let whole: string | null = null;
    if (WHOLE_INDEX_SUFFIX.test(suffix)) {
      whole = this.textColumn();
      columns.push(whole);
      this.word('collate');
      if (this.ident() !== 'C') sqlRefused('collation');
      this.punct(',');
      columns.push(this.column('id'));
    } else if (this.isWord('md5')) {
      // Only the column index of a text, and nothing beside it but the id.
      if (!COLUMN_INDEX_SUFFIX.test(suffix)) sqlRefused('text index under another name');
      columns.push(this.textDigest());
      this.punct(',');
      columns.push(this.column('id'));
    } else {
      for (;;) {
        const name = this.column();
        columns.push(name);
        // The currency of a money index is the one other column with a collation: a whole text
        // without the limit on its length would make the save of a long one fail.
        if (this.takeWord('collate')) {
          const currency = FIELD_COLUMN.test(name) && name.endsWith('_currency');
          if (!currency || this.ident() !== 'C') sqlRefused('collation');
        }
        if (name === 'id' && this.isPunct(')')) break;
        this.punct(',');
      }
    }
    this.punct(')');
    this.word('where');
    this.column('deleted_at');
    this.word('is', 'null');
    if (whole !== null) this.wholeOnly(whole);
    return { kind: concurrently ? 'index_concurrently' : 'index', columns };
  }
  private protect(): RenderedStatement {
    this.word('select', 'tenant_fn');
    this.punct('.');
    this.word('protect');
    this.punct('(');
    const target = this.string();
    if (!target.startsWith('tenant.') || !TABLE.test(target.slice(7))) sqlRefused('protect');
    this.sameTable(target.slice(7));
    this.punct(')');
    return { kind: 'protect', columns: [] };
  }
  private comment(): RenderedStatement {
    this.word('comment', 'on');
    this.word('table');
    const table = this.table();
    this.word('is');
    const m = JSON_COMMENT.exec(this.string());
    if (!m || !UUID.test(m[1] as string) || !UUID.test(m[2] as string)) sqlRefused('comment');
    if (generatedTableName(m[1] as string, m[2] as string) !== table) {
      sqlRefused('comment names another table');
    }
    return { kind: 'comment', columns: [] };
  }
  parse(alone: boolean): RenderedStatement {
    let read: RenderedStatement;
    if (this.isWord('create', 'index')) read = this.createIndex(alone);
    else if (alone) sqlRefused('the no-transaction line before another statement than an index');
    else if (this.isWord('create', 'table')) read = this.createTable();
    else if (this.isWord('alter', 'table')) read = this.alterTable();
    else if (this.isWord('select')) read = this.protect();
    else if (this.isWord('comment')) read = this.comment();
    else sqlRefused('statement outside the templates');
    if (this.k !== this.tokens.length) sqlRefused('trailing tokens');
    return read;
  }
}

/**
 * Throws `GeneratedPlanError` unless `sql` is what one of the templates writes, on one generated
 * table: a `create` (`create table` with its key and fixed checks, then once each its
 * `tenant_fn.protect` and its comment, then its indexes, the three base ones among them), or
 * `alter table … add column` and the money checks of added columns, or, behind the no-transaction
 * first line and only there, one concurrent index. Two indexes of a text have a form of their own:
 * `_i<p>` may hold the call `md5("f_<hex>")`, and `_i<p>u` is `"f_<hex>" collate "C"` with
 * `and 500 >= length("f_<hex>")` of the same column behind the `where`, nothing else. Identifiers
 * are double-quoted and match the table, object, field or base patterns (at most 63 characters);
 * that line is the only comment. Answers the statements, so a caller can hold them against the kind
 * the SQL is said to be (`isOfKind`) and follow the columns.
 */
export function checkRenderedSql(sql: string): RenderedStatement[] {
  if (typeof sql !== 'string') sqlRefused('not a string');
  const noTransaction = sql.startsWith(`${NO_TRANSACTION_LINE}\n`);
  const tokens = tokenize(sql);
  const statements: Token[][] = [[]];
  for (const token of tokens) {
    if (token.t === 'punct' && token.v === ';') statements.push([]);
    else (statements[statements.length - 1] as Token[]).push(token);
  }
  if ((statements.pop() as Token[]).length > 0) sqlRefused('statement without a semicolon');
  if (statements.length === 0) sqlRefused('no statement');
  if (noTransaction && statements.length !== 1) sqlRefused('no-transaction holds one statement');
  const state: ParseState = { table: null, created: false, objects: new Set() };
  const read = statements.map((statement) => {
    if (statement.length === 0) sqlRefused('empty statement');
    return new Statement(statement, state).parse(noTransaction);
  });
  // The order of a template, whole: a table created in schema `tenant` is protected in the same
  // transaction (CLAUDE.md, Data) and has its key, checks, comment and base indexes, so a replayed
  // ledger row can never leave a generated table without them.
  const kinds = Object.keys(STATEMENTS) as GeneratedMigrationKind[];
  if (!kinds.some((kind) => isOfKind(kind, read))) sqlRefused('not the statements of a template');
  if (state.created && !CREATE_OBJECTS.every((suffix) => state.objects.has(suffix))) {
    sqlRefused('created table without its key, checks or base indexes');
  }
  return read;
}
