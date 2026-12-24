// The expected model of the reference-model test (T21AS07, Q21.11). It is written from the user's
// side and never calls the engine's merge or rebase code: per record it keeps the user's changes
// in order (each field a change sets is one `UserWrite`, with the version of the record the user
// saw when making it), the decisions the user took on them, and the colleague's writes. From these
// it judges every write the server makes for the device and computes the final row each record
// must have.
//
// What it takes from the engine is only what the user sees: which queued item now carries a change
// (the item `enqueue` answers), so a decision on an item is a decision on the changes in it. What
// the item then sends is checked against the changes it carries.
import type { Values, ValuesPatch } from '@erp/records/model';
import { type Application, type FakeServer, REF_FIELD, type Write } from './server.ts';

/** The pseudo-field of a create (`true`) and a remove (`false`). */
export const EXISTS = '@exists';

/**
 * `open`: the write must reach the server; `superseded`: a later change of the same field (or a
 * remove) in the same item replaced it before it was sent; `dropped`: the user discarded it or took
 * theirs; `cancelled`: a remove cancelled the unsent create it belonged to.
 */
type Fate = 'open' | 'superseded' | 'dropped' | 'cancelled';

interface UserWrite {
  k: number;
  recordId: string;
  field: string;
  /** The value set (`null` clears); for `EXISTS`, `true` (create) or `false` (remove). */
  value: ValuesPatch[string];
  /** The version of the record the user saw (0: not saved yet); after "keep mine", `current`'s. */
  seen: number;
  fate: Fate;
  /** The versions the server wrote it at. */
  landed: number[];
}

/** The changes one queued item carries, as the model sees them. */
interface Carrier {
  seq: number;
  recordId: string;
  kind: 'create' | 'update' | 'remove';
  firstK: number;
  lastK: number;
  writes: Map<string, UserWrite>;
  /** Still in the queue for the user (not yet answered applied, not discarded). */
  live: boolean;
  landedOnce: boolean;
}

interface Event {
  version: number;
  write: Write;
  by: 'device' | 'colleague';
}

export class Model {
  readonly divergences: string[] = [];
  private readonly writes: UserWrite[] = [];
  private readonly carriers = new Map<number, Carrier>();
  /** Per record, every write the server is expected to have made, colleague's and device's. */
  private readonly events = new Map<string, Event[]>();
  /** Per record, the highest change index that reached the server. */
  private readonly landedUpTo = new Map<string, number>();
  /** Per record created on the device: where its create stands. */
  private readonly creates = new Map<string, 'queued' | 'landed' | 'dropped' | 'cancelled'>();

  /** `defaults`: what the server gives a create for each field it does not name (§6.8). */
  constructor(private readonly defaults: Values = {}) {}

  diverge(message: string): void {
    this.divergences.push(message);
  }

  // ---- the user's changes -------------------------------------------------------------------

  create(k: number, recordId: string, values: Values, seq: number): void {
    if (this.carriers.has(seq)) {
      this.diverge(`create of ${recordId} (change ${k}) answered the existing item ${seq}`);
      return;
    }
    const carrier = this.carrier(seq, recordId, 'create', k);
    this.put(carrier, this.write(k, recordId, EXISTS, true, 0));
    for (const [field, value] of Object.entries(values)) {
      this.put(carrier, this.write(k, recordId, field, value, 0));
    }
    this.creates.set(recordId, 'queued');
  }

  update(k: number, recordId: string, patch: ValuesPatch, seen: number, seq: number): void {
    const carrier = this.joined(k, recordId, seq, 'update');
    if (!carrier) return;
    for (const [field, value] of Object.entries(patch)) {
      this.put(carrier, this.write(k, recordId, field, value, seen));
    }
  }

  /** `seq` null: the engine answered that the remove cancelled the record's unsent create. */
  remove(k: number, recordId: string, seen: number, seq: number | null): void {
    if (seq === null) {
      const latest = this.liveOf(recordId).at(-1);
      if (latest?.kind !== 'create') {
        this.diverge(
          `remove of ${recordId} (change ${k}) cancelled something that is no unsent create`,
        );
        return;
      }
      for (const w of latest.writes.values()) w.fate = 'cancelled';
      latest.live = false;
      this.write(k, recordId, EXISTS, false, seen).fate = 'cancelled';
      this.creates.set(recordId, 'cancelled');
      return;
    }
    const carrier = this.joined(k, recordId, seq, 'remove');
    if (!carrier) return;
    if (carrier.kind === 'create') {
      this.diverge(`remove of ${recordId} (change ${k}) merged into its unsent create ${seq}`);
      return;
    }
    // The update becomes a remove (design 2.11): what it changed is replaced by the remove.
    for (const w of carrier.writes.values()) w.fate = 'superseded';
    carrier.writes.clear();
    carrier.kind = 'remove';
    this.put(carrier, this.write(k, recordId, EXISTS, false, seen));
  }

  /** True when a remove of the record waits in the queue (the record is gone on the device). */
  removeQueued(recordId: string): boolean {
    return this.liveOf(recordId).some((c) => c.kind === 'remove');
  }

  /** True when some change of the record waits in the queue. */
  queued(recordId: string): boolean {
    return this.liveOf(recordId).length > 0;
  }

  /** True when the record's create waits in the queue and has not reached the server. */
  createQueued(recordId: string): boolean {
    return this.creates.get(recordId) === 'queued';
  }

  /** The fields the item carries, as the model has them (for "keep mine" / "take theirs"). */
  fieldsOf(seq: number): string[] {
    const carrier = this.carriers.get(seq);
    return carrier ? [...carrier.writes.keys()].filter((f) => f !== EXISTS).sort() : [];
  }

  // ---- the user's decisions -----------------------------------------------------------------

  /** Answers whether the item must be gone (nothing kept). */
  resolve(
    seq: number,
    keep: Readonly<Record<string, 'mine' | 'theirs'>>,
    current: number,
  ): boolean {
    const carrier = this.liveCarrier(seq, 'resolve');
    if (!carrier) return false;
    for (const [field, w] of carrier.writes) {
      const choice =
        carrier.kind === 'remove'
          ? Object.values(keep).includes('mine')
            ? 'mine'
            : 'theirs'
          : keep[field];
      if (choice === 'mine') {
        w.seen = current;
      } else {
        w.fate = 'dropped';
        carrier.writes.delete(field);
      }
    }
    if (carrier.writes.size > 0) return false;
    carrier.live = false;
    return true;
  }

  /** The user discarded the item; a discarded create takes the record's later changes with it. */
  discard(seq: number): void {
    const carrier = this.liveCarrier(seq, 'discard');
    if (!carrier) return;
    this.drop(carrier);
    if (carrier.kind !== 'create') return;
    for (const later of this.liveOf(carrier.recordId)) if (later.seq > seq) this.drop(later);
    if (this.creates.get(carrier.recordId) === 'queued')
      this.creates.set(carrier.recordId, 'dropped');
  }

  /** The queue was told the item was applied: it leaves the queue. */
  settledApplied(seq: number): void {
    const carrier = this.liveCarrier(seq, 'applied answer');
    if (carrier) carrier.live = false;
  }

  // ---- the server ---------------------------------------------------------------------------

  /** A write of the colleague (or the records there at the start). */
  colleague(app: Application): void {
    this.event(app.recordId, { version: app.version, write: app.write, by: 'colleague' });
  }

  /** A write the server made for a command sent for item `seq`. */
  applied(seq: number, app: Application): void {
    const carrier = this.carriers.get(seq);
    if (!carrier?.live) {
      this.diverge(
        `item ${seq} was applied (${app.write.kind} of ${app.recordId}) after the user discarded it or it was answered`,
      );
      return;
    }
    const expected = contentOf(carrier, this.defaults);
    if (app.recordId !== carrier.recordId || canonical(app.write) !== canonical(expected)) {
      this.diverge(
        `item ${seq} wrote ${canonical(app.write)} to ${app.recordId}; the changes it carries say ${canonical(expected)} to ${carrier.recordId}`,
      );
    }
    const id = carrier.recordId;
    if (!carrier.landedOnce) {
      const upTo = this.landedUpTo.get(id) ?? -1;
      if (carrier.firstK < upTo) {
        this.diverge(
          `record ${id}: change ${carrier.firstK} reached the server after change ${upTo}`,
        );
      }
      this.landedUpTo.set(id, Math.max(upTo, carrier.lastK));
      carrier.landedOnce = true;
    }
    if (expected.kind !== 'remove') {
      const values = expected.kind === 'create' ? expected.values : expected.patch;
      const named = values[REF_FIELD];
      if (typeof named === 'string') {
        const state = this.creates.get(named);
        if (state === 'queued')
          this.diverge(`item ${seq} names ${named} before its create was sent`);
        if (state === 'dropped')
          this.diverge(`item ${seq} names ${named}, whose create the user discarded`);
      }
    }
    if (expected.kind !== 'create') this.checkClashes(carrier, app.version);
    for (const w of carrier.writes.values()) w.landed.push(app.version);
    if (expected.kind === 'create') this.creates.set(id, 'landed');
    this.event(id, { version: app.version, write: expected, by: 'device' });
  }

  /**
   * Every write of the carrier that changes the value of its field, landing at `version`, with a
   * colleague's write of that field after the version the user saw, is a clash applied silently.
   */
  private checkClashes(carrier: Carrier, version: number): void {
    const events = this.events.get(carrier.recordId) ?? [];
    const before = replay(events.filter((e) => e.version < version));
    for (const w of carrier.writes.values()) {
      if (w.field !== EXISTS && sameValue(before.values[w.field], w.value)) continue;
      const clash = events.find(
        (e) =>
          e.by === 'colleague' &&
          e.version > w.seen &&
          e.version < version &&
          touches(e.write, w.field),
      );
      if (clash) {
        this.diverge(
          `record ${carrier.recordId}: change ${w.k} (${w.field}, seen at version ${w.seen}) was applied at version ${version} over the colleague's change at version ${clash.version} without a conflict`,
        );
      }
    }
  }

  // ---- the end of a sequence ----------------------------------------------------------------

  finish(server: FakeServer, queueLength: number): void {
    if (queueLength > 0) this.diverge(`the queue holds ${queueLength} items after the drain`);
    for (const [commandId, count] of server.applications) {
      if (count > 1) this.diverge(`command ${commandId} was applied ${count} times`);
    }
    for (const w of this.writes) {
      if (w.fate === 'open' && w.landed.length === 0) {
        this.diverge(
          `change ${w.k} of ${w.recordId} (${w.field}) was lost: never applied, never discarded`,
        );
      }
    }
    const ids = new Set([...server.ids(), ...this.events.keys()]);
    for (const id of [...ids].sort()) {
      const events = this.events.get(id) ?? [];
      const versions = events.map((e) => e.version);
      if (new Set(versions).size !== versions.length) {
        this.diverge(`record ${id}: two writes at one version (${versions.join(', ')})`);
      }
      const expected = replay(events);
      const row = server.get(id);
      const got = row ? canonical(row.values) : 'none';
      const want = expected.exists ? canonical(expected.values) : 'none';
      if (got !== want)
        this.diverge(`record ${id}: the server holds ${got}, the model says ${want}`);
    }
  }

  // ---- helpers ------------------------------------------------------------------------------

  private write(
    k: number,
    recordId: string,
    field: string,
    value: ValuesPatch[string],
    seen: number,
  ) {
    const w: UserWrite = { k, recordId, field, value, seen, fate: 'open', landed: [] };
    this.writes.push(w);
    return w;
  }

  private carrier(seq: number, recordId: string, kind: Carrier['kind'], k: number): Carrier {
    const carrier: Carrier = {
      seq,
      recordId,
      kind,
      firstK: k,
      lastK: k,
      writes: new Map(),
      live: true,
      landedOnce: false,
    };
    this.carriers.set(seq, carrier);
    return carrier;
  }

  /** The carrier a change joined: the item answered, new or one the change was merged into. */
  private joined(k: number, recordId: string, seq: number, kind: 'update' | 'remove') {
    const known = this.carriers.get(seq);
    if (!known) return this.carrier(seq, recordId, kind, k);
    if (!known.live || known.recordId !== recordId || known.kind === 'remove') {
      this.diverge(
        `${kind} of ${recordId} (change ${k}) was merged into item ${seq}, which cannot take it`,
      );
      return null;
    }
    known.lastK = k;
    return known;
  }

  /** A later write of a field replaces an earlier one in the same item. */
  private put(carrier: Carrier, w: UserWrite): void {
    const earlier = carrier.writes.get(w.field);
    if (earlier) earlier.fate = 'superseded';
    carrier.writes.set(w.field, w);
  }

  private drop(carrier: Carrier): void {
    for (const w of carrier.writes.values()) w.fate = 'dropped';
    carrier.live = false;
  }

  private liveOf(recordId: string): Carrier[] {
    return [...this.carriers.values()]
      .filter((c) => c.live && c.recordId === recordId)
      .sort((a, b) => a.seq - b.seq);
  }

  private liveCarrier(seq: number, what: string): Carrier | null {
    const carrier = this.carriers.get(seq);
    if (carrier?.live) return carrier;
    this.diverge(`${what} of item ${seq}, which the user does not have in the queue`);
    return null;
  }

  private event(recordId: string, event: Event): void {
    const list = this.events.get(recordId) ?? [];
    list.push(event);
    this.events.set(recordId, list);
  }
}

/** What an item carrying these changes must write: a field the user cleared gets no default. */
function contentOf(carrier: Carrier, defaults: Values): Write {
  if (carrier.kind === 'remove') return { kind: 'remove' };
  const fields = [...carrier.writes.values()].filter((w) => w.field !== EXISTS);
  if (carrier.kind === 'update') {
    return { kind: 'update', patch: Object.fromEntries(fields.map((w) => [w.field, w.value])) };
  }
  const values: Values = { ...defaults };
  for (const w of fields) {
    if (w.value === null) delete values[w.field];
    else values[w.field] = w.value;
  }
  return { kind: 'create', values };
}

/** The record after these writes, in version order. */
function replay(events: readonly Event[]): { exists: boolean; values: Values } {
  let exists = false;
  let values: Values = {};
  for (const e of [...events].sort((a, b) => a.version - b.version)) {
    if (e.write.kind === 'create') {
      exists = true;
      values = { ...e.write.values };
    } else if (e.write.kind === 'update') {
      for (const [field, value] of Object.entries(e.write.patch)) {
        if (value === null) delete values[field];
        else values[field] = value;
      }
    } else {
      exists = false;
    }
  }
  return { exists, values };
}

function touches(write: Write, field: string): boolean {
  if (field === EXISTS || write.kind !== 'update') return true;
  return Object.hasOwn(write.patch, field);
}

function sameValue(stored: unknown, next: unknown): boolean {
  if (next === null) return stored === undefined;
  return canonical(stored) === canonical(next);
}

/** JSON with sorted keys, so two equal values print the same. */
function canonical(value: unknown): string {
  return (
    JSON.stringify(value, (_key, v: unknown) =>
      v && typeof v === 'object' && !Array.isArray(v)
        ? Object.fromEntries(
            Object.entries(v as Record<string, unknown>).sort(([a], [b]) =>
              a < b ? -1 : a > b ? 1 : 0,
            ),
          )
        : v,
    ) ?? 'undefined'
  );
}
