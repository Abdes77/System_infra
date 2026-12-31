// A rollback never takes data of a module or a pack out of sight (configuration.md §7.15; design part
// 48, D2). Both stores ask here, so whoever rolls back meets the same refusal.
//
// Asked twice for one rollback. First everything, before the change opens: a read of its own for each
// layer, of at most 4 seconds, since it may have to read every record of a type. Then, under the lock
// of the state row, only what an index answers: a record saved in between. The first look belongs to
// one published version; when the lock finds another one, it is made anew.
//
// `rollback` finds out under the lock whether anything has to be asked at all: `refuseHiddenData`
// then ends the change (`LookNeeded`, nothing is written), and `withDataLook` looks and starts it
// again. So a rollback that hides nothing sends no statement more, and the refusals that come first
// (§7.15) come first. Server only.
import { TENANT_TABLES, type TenantDb, ValidationError, type ValidationIssue } from '@erp/db';
import {
  type ChoiceInput,
  indexedChoiceCount,
  type PresenceTx,
  presenceOf,
  valueCount,
} from '@erp/records/presence';
import { metBy } from '../compose.ts';
import {
  CONFIG_SCHEMA_VERSION,
  ConfigConflictError,
  type LayerManifest,
  type LiveObject,
  type LocalizedText,
  type Pin,
  type RawLayer,
} from '../contract.ts';
import { effectiveConfig, toSchemaView } from '../format/index.ts';
import { own } from '../module-file.ts';
import { rawLayersOf } from './layers.ts';

/** How long the read of one layer may take, all its statements together. */
export const LAYER_READ_MS = 4_000;
/** Where counting ends: a `count` above it only says that there are more. */
export const LAYER_COUNT_MAX = 1_000;
/** How often everything is asked before a rollback gives up on a configuration that keeps moving. */
const LOOKS_MAX = 3;

/** A module or a pack whose data a list of pins would take out of sight. */
export interface LayerData {
  /** The key of the layer. */
  key: string;
  name: LocalizedText;
  kind: 'module' | 'pack';
  /** Its entries, at most `LAYER_COUNT_MAX` + 1; null: some, and nobody knows how many. */
  count: number | null;
  /** The layer stays, and only what it lacks then has the data. */
  lowered?: true;
}

export interface LayerDataIssue extends ValidationIssue, LayerData {}

/**
 * The refusal `layer_has_data` (§7.15): one issue for each layer, which says what there is to tell and
 * has no sentence. `layerHasDataText` of `@erp/server` makes the sentence.
 */
export class LayerHasDataError extends ValidationError {
  declare readonly issues: LayerDataIssue[];
  constructor(layers: readonly (LayerData & { message?: string })[]) {
    super(layers.map((layer) => ({ ...layer, path: `pins.${layer.key}`, code: 'layer_has_data' })));
  }
}

// ---------- what would go out of sight ----------

/** What of one layer the other list of pins does not have. */
interface Lacking {
  layer: RawLayer;
  lowered: boolean;
  types: string[];
  tables: string[];
  /** By record type: the fields on types that stay, and the class fields with the classes. */
  values: Map<string, { fieldIds: string[]; choices: ChoiceInput[] }>;
}

type FieldObject = LiveObject<'field'>;
const isField = (o: LiveObject): o is FieldObject => o.kind === 'field';
const NOTHING = { schemaVersion: CONFIG_SCHEMA_VERSION, objects: [] };
const objectsOf = (layers: readonly RawLayer[]): LiveObject[] =>
  effectiveConfig({ layers, doc: NOTHING }).objects;

/** The versions of a list by template. */
const versionsOf = (pins: readonly Pin[]): Map<string, number> =>
  new Map(pins.map((pin) => [pin.templateId, pin.version]));

/** What a layer brings that can hold data. */
interface Parts {
  types: string[];
  fields: FieldObject[];
  tables: string[];
  classes: string[];
}

/** The parts of a layer: all of them, or those that are there with these modules (`when`, §3.7). */
function partsOf(layer: RawLayer, modules?: ReadonlySet<unknown>): Parts {
  const met = modules ? metBy(layer, modules) : () => true;
  const objects = objectsOf([layer]).filter((o) => met(o.id));
  return {
    types: objects.filter((o) => o.kind === 'record_type').map((o) => o.id),
    fields: objects.filter(isField),
    tables: layer.kind === 'module' ? [...(layer.manifest as LayerManifest).tables] : [],
    classes: (layer.pack?.unit?.classes ?? []).map((unitClass) => unitClass.key),
  };
}

const without = <T>(all: readonly T[], kept: readonly T[] = []): T[] => {
  const there = new Set(kept);
  return all.filter((one) => !there.has(one));
};

const modulesOf = (layers: readonly RawLayer[]): Set<unknown> =>
  new Set(layers.filter((layer) => layer.kind === 'module').map((layer) => layer.key));

/** The fields that hold a class, by record type, as the modules name them (`extensible`). */
function classFields(layers: readonly RawLayer[]): { typeId: string; fieldId: string }[] {
  return layers.flatMap((layer) => {
    if (layer.kind !== 'module') return [];
    const { types, extensible } = layer.manifest as LayerManifest;
    const fields = objectsOf([layer]).filter(isField);
    return Object.entries(types).flatMap(([typeId, typeKey]) => {
      const key = own(own(extensible, typeKey), 'class');
      const field = fields.find((f) => f.body.typeId === typeId && f.key === key);
      return field ? [{ typeId, fieldId: field.id }] : [];
    });
  });
}

/**
 * What each module and pack of `from` has and `to` lacks, in the order of the pins. A layer that
 * leaves lacks all it has, one that stays what its other version does not bring, or what is there
 * only with a module that leaves (`when`). A base is never asked about (§7.15).
 */
function lackingOf(from: readonly RawLayer[], to: readonly RawLayer[]): Lacking[] {
  const [before, after] = [modulesOf(from), modulesOf(to)];
  const known = new Map(objectsOf(from).map((o) => [o.id, o]));
  // The rows of a table that stores a type are the records of that type.
  const stored = new Set(
    [...known.values()].map((o) => (o.kind === 'record_type' ? o.body.table : undefined)),
  );
  const holders = classFields(from);
  const asked = from.filter((layer) => layer.kind !== 'base');
  return asked.map((layer) => {
    const stays = to.find((other) => other.templateId === layer.templateId);
    const parts = partsOf(layer, stays && before);
    const kept = stays && partsOf(stays, after);
    const types = without(parts.types, kept?.types);
    const values: Lacking['values'] = new Map();
    const at = (typeId: string) => {
      const found = values.get(typeId) ?? { fieldIds: [], choices: [] };
      values.set(typeId, found);
      return found;
    };
    const keptFields = new Set(kept?.fields.map((field) => field.id));
    for (const { id, body } of parts.fields) {
      // A type of its own that goes too is counted by its rows; one that is not there has none.
      if (keptFields.has(id) || types.includes(body.typeId)) continue;
      if (known.get(body.typeId)?.kind === 'record_type') at(body.typeId).fieldIds.push(id);
    }
    const options = without(parts.classes, kept?.classes);
    if (options.length > 0) {
      for (const { typeId, fieldId } of holders) at(typeId).choices.push({ fieldId, options });
    }
    const tables = without(parts.tables, kept?.tables).filter((table) => !stored.has(table));
    return { layer, lowered: stays !== undefined, types, tables, values };
  });
}

/** Whether `to` takes a module or a pack away or lowers one; asks nothing when no pin moves back. */
async function hidesLayers(from: readonly Pin[], to: readonly Pin[]): Promise<boolean> {
  const versions = versionsOf(to);
  const back = ({ templateId, version }: Pin) => (versions.get(templateId) ?? 0) < version;
  if (!from.some(back)) return false;
  return (await rawLayersOf(from)).some((layer) => layer.kind !== 'base' && back(layer));
}

// ---------- the questions ----------

type Schema = ReturnType<typeof toSchemaView>;

/** The rows of a table of a module's own, at most `limit`: its key begins with the tenant. */
async function rowsOf(tx: PresenceTx, table: string, limit: number): Promise<number> {
  // The name comes from data: only one of our own tables may stand in a statement.
  if (!Object.hasOwn(TENANT_TABLES, table)) throw new Error('a layer names an unknown table');
  const rows = await tx.query(
    `select count(*)::int as n
       from (select 1 from tenant."${table}" where tenant_id = $1::uuid limit $2::int) found`,
    [tx.tenantId, limit],
  );
  return Number(rows[0]?.n ?? 0);
}

type Ask = (limit: number) => Promise<number>;

/** The sum of the answers; no question more once `limit` is reached. */
async function summed(asks: readonly Ask[], limit: number): Promise<number> {
  let sum = 0;
  for (const ask of asks) {
    if (sum >= limit) break;
    sum += await ask(limit - sum);
  }
  return sum;
}

/** What an index answers: rows of the tables, live records of the types, live units of the classes. */
function indexedAsks(tx: PresenceTx, schema: Schema, { tables, types, values }: Lacking): Ask[] {
  return [
    ...tables.map(
      (table): Ask =>
        (limit) =>
          rowsOf(tx, table, limit),
    ),
    ...types.map(
      (typeId): Ask =>
        (limit) =>
          presenceOf(tx, schema, { typeId, live: true, limit }),
    ),
    ...[...values].flatMap(([typeId, { choices }]) =>
      choices.map(
        (choice): Ask =>
          (limit) =>
            indexedChoiceCount(tx, { ...choice, typeId, limit }),
      ),
    ),
  ];
}

/** Everything: deleted records too, since they can be restored, and every value. */
function allAsks(tx: PresenceTx, schema: Schema, { tables, types, values }: Lacking): Ask[] {
  return [
    ...tables.map(
      (table): Ask =>
        (limit) =>
          rowsOf(tx, table, limit),
    ),
    ...types.map(
      (typeId): Ask =>
        (limit) =>
          presenceOf(tx, schema, { typeId, live: false, limit }),
    ),
    ...[...values].map(
      ([typeId, asked]): Ask =>
        (limit) =>
          valueCount(tx, schema, { typeId, ...asked, limit }),
    ),
  ];
}

/** `tx` with one time limit over all its statements: each may take what is left of it. */
function within(tx: PresenceTx, ms: number): PresenceTx {
  const end = performance.now() + ms;
  return {
    tenantId: tx.tenantId,
    async query(text, params) {
      const left = Math.max(1, Math.ceil(end - performance.now()));
      await tx.query(`select set_config('statement_timeout', $1, true)`, [`${left}ms`]);
      return tx.query(text, params);
    },
  };
}

/** SQLSTATE `query_canceled`: a statement ran into its time limit. */
const ranOut = (error: unknown): boolean =>
  (error as { code?: unknown } | null | undefined)?.code === '57014';

/**
 * The entries of one layer in a read of its own; null when it ran into its limit. First what an index
 * answers: with more than can be told found there, no record is read.
 */
async function countOf(db: TenantDb, schema: Schema, lacking: Lacking): Promise<number | null> {
  const limit = LAYER_COUNT_MAX + 1;
  try {
    return await db.read(async (tx) => {
      const limited = within(tx, LAYER_READ_MS);
      const found = await summed(indexedAsks(limited, schema, lacking), limit);
      return found >= limit ? found : summed(allAsks(limited, schema, lacking), limit);
    });
  } catch (error) {
    if (ranOut(error)) return null;
    throw error;
  }
}

export interface LayerDataOptions {
  /**
   * `full`: everything, each layer in a read of its own. `indexed`: only what an index answers, so
   * without deleted records and without values the record index does not keep; `count` is null then.
   */
  mode: 'full' | 'indexed';
  /** Of `indexed`: the transaction to ask in; absent: a read of its own. */
  tx?: PresenceTx;
}

/**
 * The modules and packs of `from` that have data `to` would take out of sight, in the order of their
 * pins; none when `to` takes no such layer away and lowers none.
 */
export async function leavingLayersWithData(
  db: TenantDb,
  from: readonly Pin[],
  to: readonly Pin[],
  { mode, tx }: LayerDataOptions,
): Promise<LayerData[]> {
  if (!(await hidesLayers(from, to))) return [];
  const layers = await rawLayersOf(from);
  const schema = toSchemaView(effectiveConfig({ layers, doc: NOTHING }));
  const found: LayerData[] = [];
  const add = ({ layer, lowered }: Lacking, count: number | null): void => {
    const name = layer.pack?.name ?? (layer.manifest as LayerManifest).name;
    found.push({
      ...{ key: layer.key, name: { ...name }, kind: layer.kind as LayerData['kind'], count },
      ...(lowered ? { lowered: true as const } : {}),
    });
  };
  const all = lackingOf(layers, await rawLayersOf(to)).filter(
    ({ types, tables, values }) => types.length + tables.length + values.size > 0,
  );
  if (mode === 'full') {
    for (const lacking of all) {
      const count = await countOf(db, schema, lacking);
      if (count !== 0) add(lacking, count);
    }
    return found;
  }
  const ask = async (on: PresenceTx): Promise<void> => {
    for (const lacking of all) {
      if ((await summed(indexedAsks(on, schema, lacking), 1)) > 0) add(lacking, null);
    }
  };
  await (tx ? ask(tx) : db.read(ask));
  return found;
}

// ---------- the two looks of a rollback ----------

/** What the full look found, and the published version it was made for. */
export interface DataLook {
  version: number;
  found: LayerData[];
}

/** Ends a change under its lock, with nothing written: this version has not been looked at yet. */
class LookNeeded extends Error {
  constructor(
    readonly version: number,
    readonly from: readonly Pin[],
    readonly to: readonly Pin[],
  ) {
    super('the data of the layers has to be looked at first');
    this.name = 'LookNeeded';
  }
}

/**
 * In the transaction of a rollback, under the lock of the state row: refuses with
 * `LayerHasDataError` when `to` would hide data of a layer of the `published` version. Without a full
 * look at this very version the change ends instead, and `withDataLook` starts it again.
 */
export async function refuseHiddenData(
  tx: PresenceTx,
  db: TenantDb,
  published: { version: number; pins: readonly Pin[] },
  to: readonly Pin[],
  look: DataLook | undefined,
): Promise<void> {
  if (!(await hidesLayers(published.pins, to))) return;
  if (look?.version !== published.version) {
    throw new LookNeeded(published.version, published.pins, to);
  }
  const found =
    look.found.length > 0
      ? look.found
      : await leavingLayersWithData(db, published.pins, to, { mode: 'indexed', tx });
  if (found.length > 0) throw new LayerHasDataError(found);
}

/**
 * Runs a rollback, and again with a full look when it asks for one: at most three looks, then
 * somebody publishes faster than we can look and the answer is `stale_base`.
 */
export async function withDataLook<T>(
  db: TenantDb,
  write: (look: DataLook | undefined) => Promise<T>,
): Promise<T> {
  let look: DataLook | undefined;
  for (let looks = 0; ; looks += 1) {
    try {
      return await write(look);
    } catch (error) {
      if (!(error instanceof LookNeeded)) throw error;
      if (looks >= LOOKS_MAX) throw new ConfigConflictError('stale_base');
      const found = await leavingLayersWithData(db, error.from, error.to, { mode: 'full' });
      look = { version: error.version, found };
    }
  }
}
