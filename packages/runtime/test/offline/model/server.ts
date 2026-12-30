// The fake server of the reference model (T21AS07): one record type with three text fields and one
// reference field, following docs/contracts/records.md exactly where the queue meets it:
// §6.8 (create, `id_taken`, also for a removed row), §6.9 (`expectedVersion`: equal applies, older
// merges when no field the patch changes to a new value was changed since that version, read from
// the history; a gap without history or more than 50 versions is `CONFLICT` without `fields`;
// newer is `CONFLICT`), §6.10 (a remove with any other version is `CONFLICT`, never merged; a
// record a live record references is `CONFLICT` with `reason: 'referenced'`, checked last), §6.11
// (order: `NOT_FOUND`, `FORBIDDEN`, `VALIDATION`, `CONFLICT`; `current` and sorted `fields`), and
// §6.14 (the same command id from the same user for the same action and object writes nothing and
// answers as `get` finds the record now, a remove as a successful remove; another user, action or
// object is `VALIDATION` `key_reused`; a refused write leaves no claim; ids kept 14 days).
// Errors have the shape `classify` reads: oRPC-like `{ code, status, message, data }`.
import type { RecordRow, Values, ValuesPatch } from '@erp/records/model';

export const TYPE_ID = 'deal';
export const TEXT_FIELDS = ['a', 'b', 'c'] as const;
/** A reference to another record of the type; `onDelete: 'block'`. */
export const REF_FIELD = 'ref';
export const DEVICE_USER = 'user-device';
export const COLLEAGUE = 'user-colleague';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Command ids are kept 14 days (§6.14, `records.commands.sweep`). */
export const COMMAND_KEEP_MS = 14 * DAY_MS;
/** More versions than this between `expectedVersion` and the stored one never merge (§6.9). */
const MERGE_SPAN_MAX = 50;

const STATUS: Record<string, number> = {
  NOT_FOUND: 404,
  FORBIDDEN: 403,
  VALIDATION: 400,
  CONFLICT: 409,
};

/** An API error as the oRPC client throws it. */
export class FakeApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly data: unknown;
  constructor(code: string, data?: unknown) {
    super(code);
    this.name = 'ORPCError';
    this.code = code;
    this.status = STATUS[code] ?? 400;
    this.data = data;
  }
}

/** What one write did to the stored row. */
export type Write =
  | { kind: 'create'; values: Values }
  | { kind: 'update'; patch: ValuesPatch }
  | { kind: 'remove' };

/** One write the server made. */
export interface Application {
  commandId: string | null;
  userId: string;
  recordId: string;
  /** The version after the write. */
  version: number;
  write: Write;
}

interface Stored {
  row: RecordRow;
  deleted: boolean;
}

interface HistoryRow {
  version: number;
  /** The field ids whose value changed. */
  fields: string[];
}

interface Claim {
  userId: string;
  action: 'create' | 'update' | 'remove';
  object: string;
  recordId: string;
  at: number;
}

export interface UpdateInput {
  commandId?: string;
  expectedVersion: number;
  values: ValuesPatch;
}

export interface RemoveInput {
  commandId?: string;
  expectedVersion: number;
}

export class FakeServer {
  private readonly rows = new Map<string, Stored>();
  private readonly history = new Map<string, HistoryRow[]>();
  private readonly claims = new Map<string, Claim>();
  /** Writes per command id: a second one is a command applied twice. */
  readonly applications = new Map<string, number>();
  /** Every write, in order. */
  readonly log: Application[] = [];
  /**
   * The device's next command that is not a repeat is refused with `FORBIDDEN` (a permission
   * lost for a moment); the colleague's writes carry no command id and are not touched.
   */
  refuseNext = false;
  /** §6.8: what a create gets for a field its values do not name; `null` is a name. */
  defaults: Values = {};

  constructor(private readonly now: () => number) {}

  /** `get` (§6.6): the live row, or `null`. */
  get(id: string): RecordRow | null {
    const stored = this.rows.get(id);
    return stored && !stored.deleted ? structuredClone(stored.row) : null;
  }

  /** The id of every row ever created, removed ones too. */
  ids(): string[] {
    return [...this.rows.keys()];
  }

  /** Every live row. */
  live(): RecordRow[] {
    return [...this.rows.values()].filter((s) => !s.deleted).map((s) => structuredClone(s.row));
  }

  /** True when a live record other than `id` points at it through the reference field. */
  referenced(id: string): boolean {
    for (const s of this.rows.values()) {
      if (!s.deleted && s.row.id !== id && s.row.values[REF_FIELD] === id) return true;
    }
    return false;
  }

  create(
    userId: string,
    input: { commandId?: string; id: string; values: ValuesPatch },
  ): RecordRow {
    const { commandId, id } = input;
    const repeat = commandId ? this.repeat(commandId, userId, 'create', `type:${TYPE_ID}`) : null;
    if (repeat) return this.answerNow(repeat.recordId);
    this.forbidden(commandId);
    if (this.rows.has(id)) throw validation('id', 'id_taken');
    const at = new Date(this.now()).toISOString();
    const values = withoutNulls({ ...this.defaults, ...input.values });
    const row: RecordRow = {
      id,
      typeId: TYPE_ID,
      ownerId: userId,
      createdAt: at,
      createdBy: userId,
      updatedAt: at,
      updatedBy: userId,
      version: 1,
      values,
    };
    this.rows.set(id, { row, deleted: false });
    this.history.set(id, [{ version: 1, fields: Object.keys(values).sort() }]);
    this.applied(commandId, userId, 'create', `type:${TYPE_ID}`, id, 1, {
      kind: 'create',
      values: structuredClone(values),
    });
    return structuredClone(row);
  }

  /** §6.9. `historyless`: the write leaves no history row (a write without the store). */
  update(userId: string, id: string, input: UpdateInput, historyless = false): RecordRow {
    const { commandId, expectedVersion: exp } = input;
    const object = `record:${id}`;
    const repeat = commandId ? this.repeat(commandId, userId, 'update', object) : null;
    if (repeat) return this.answerNow(repeat.recordId);
    const stored = this.liveRow(id);
    this.forbidden(commandId);
    checkVersion(exp);
    const cur = stored.row.version;
    if (exp > cur) throw conflict(stored.row);
    const changed = Object.keys(input.values).filter(
      (f) => !sameValue(stored.row.values[f], input.values[f]),
    );
    if (exp < cur) {
      const rows = (this.history.get(id) ?? []).filter((h) => h.version > exp && h.version <= cur);
      if (cur - exp > MERGE_SPAN_MAX || rows.length !== cur - exp) throw conflict(stored.row);
      const touched = new Set(rows.flatMap((h) => h.fields));
      const clashing = changed.filter((f) => touched.has(f)).sort();
      if (clashing.length > 0) throw conflict(stored.row, { fields: clashing });
    }
    const values = withoutNulls({ ...stored.row.values, ...input.values });
    const version = cur + 1;
    stored.row = {
      ...stored.row,
      values,
      version,
      updatedAt: new Date(this.now()).toISOString(),
      updatedBy: userId,
    };
    if (!historyless) this.history.get(id)?.push({ version, fields: changed.sort() });
    this.applied(commandId, userId, 'update', object, id, version, {
      kind: 'update',
      patch: structuredClone(input.values),
    });
    return structuredClone(stored.row);
  }

  /** §6.10: answers `null` as the API answers `{ id }`. */
  remove(userId: string, id: string, input: RemoveInput): null {
    const { commandId, expectedVersion: exp } = input;
    const object = `record:${id}`;
    const repeat = commandId ? this.repeat(commandId, userId, 'remove', object) : null;
    if (repeat) return null;
    const stored = this.liveRow(id);
    this.forbidden(commandId);
    checkVersion(exp);
    if (exp !== stored.row.version) throw conflict(stored.row);
    if (this.referenced(id)) throw new FakeApiError('CONFLICT', { reason: 'referenced' });
    const version = stored.row.version + 1;
    stored.deleted = true;
    stored.row = { ...stored.row, version, updatedBy: userId };
    this.history.get(id)?.push({ version, fields: [] });
    this.applied(commandId, userId, 'remove', object, id, version, { kind: 'remove' });
    return null;
  }

  private liveRow(id: string): Stored {
    const stored = this.rows.get(id);
    if (!stored || stored.deleted) throw new FakeApiError('NOT_FOUND');
    return stored;
  }

  private forbidden(commandId: string | undefined): void {
    if (!this.refuseNext || commandId === undefined) return;
    this.refuseNext = false;
    throw new FakeApiError('FORBIDDEN');
  }

  /** The earlier claim of a repeated command id (§6.14); `key_reused` for another use of it. */
  private repeat(commandId: string, userId: string, action: Claim['action'], object: string) {
    this.sweep();
    const claim = this.claims.get(commandId);
    if (!claim) return null;
    if (claim.userId !== userId || claim.action !== action || claim.object !== object) {
      throw validation('commandId', 'key_reused');
    }
    return claim;
  }

  /** A repeated create or update answers as `get` finds the record now. */
  private answerNow(id: string): RecordRow {
    const row = this.get(id);
    if (!row) throw new FakeApiError('NOT_FOUND');
    return row;
  }

  /** `records.commands.sweep`: ids older than 14 days are forgotten. */
  private sweep(): void {
    const limit = this.now() - COMMAND_KEEP_MS;
    for (const [id, claim] of this.claims) if (claim.at < limit) this.claims.delete(id);
  }

  private applied(
    commandId: string | undefined,
    userId: string,
    action: Claim['action'],
    object: string,
    recordId: string,
    version: number,
    write: Write,
  ): void {
    if (commandId) {
      this.claims.set(commandId, { userId, action, object, recordId, at: this.now() });
      this.applications.set(commandId, (this.applications.get(commandId) ?? 0) + 1);
    }
    this.log.push({ commandId: commandId ?? null, userId, recordId, version, write });
  }
}

function checkVersion(exp: number): void {
  if (!Number.isInteger(exp) || exp < 1) throw validation('expectedVersion', 'out_of_range');
}

function validation(path: string, code: string): FakeApiError {
  return new FakeApiError('VALIDATION', { issues: [{ path, code }] });
}

function conflict(current: RecordRow, extra: { fields?: string[] } = {}): FakeApiError {
  return new FakeApiError('CONFLICT', { current: structuredClone(current), ...extra });
}

function withoutNulls(values: ValuesPatch): Values {
  const out: Values = {};
  for (const [field, value] of Object.entries(values)) if (value !== null) out[field] = value;
  return out;
}

function sameValue(stored: unknown, next: unknown): boolean {
  if (next === null) return stored === undefined;
  return JSON.stringify(stored) === JSON.stringify(next);
}
