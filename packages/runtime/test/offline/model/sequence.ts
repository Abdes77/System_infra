// One sequence of the reference-model test (T21AS07, Q21.11): a device with the real queue on
// `memoryQueueStorage`, the fake server, a colleague, and up to 40 steps drawn by the seeded
// generator; then the drain, where every answer arrives and every remaining decision is taken.
// A send goes through the engine as the replayer does it: `next`, `markSending`, the server,
// `classify`, `settle`, and `verifyCreate` after an `id_taken`.
import type { RecordRow, Values, ValuesPatch } from '@erp/records/model';
import {
  classify,
  createOfflineQueue,
  memoryQueueStorage,
  OFFLINE_QUEUE_TEXT,
  type OfflineQueue,
  type QueueItem,
  QueueRecordGoneError,
} from '../../../src/index.ts';
import { Model } from './expected.ts';
import { rng } from './prng.ts';
import { COLLEAGUE, DEVICE_USER, FakeServer, REF_FIELD, TEXT_FIELDS, TYPE_ID } from './server.ts';

export interface Counts {
  sequences: number;
  divergences: number;
  lost: number;
  timeouts: number;
  restarts: number;
  old: number;
  conflicts: number;
  nofields: number;
  referenced: number;
  refs: number;
  verifies: number;
  /** `enqueue` refusals the model expected (a change of a record removed on the device, a create of a queued id). */
  refusals: number;
}

export function emptyCounts(): Counts {
  return {
    sequences: 0,
    divergences: 0,
    lost: 0,
    timeouts: 0,
    restarts: 0,
    old: 0,
    conflicts: 0,
    nofields: 0,
    referenced: 0,
    refs: 0,
    verifies: 0,
    refusals: 0,
  };
}

export const MAX_STEPS = 40;
const START = Date.UTC(2026, 11, 1, 9, 0, 0);
const DAY_MS = 24 * 60 * 60 * 1000;
const DRAIN_ROUNDS = 400;

type Mode = 'normal' | 'lost' | 'timeout' | 'cut' | 'drain';

/** The step kinds and their weights. */
const STEPS = [
  ['create', 12],
  ['update', 22],
  ['remove', 5],
  ['send', 24],
  ['lost', 5],
  ['timeout', 4],
  ['cut', 2],
  ['restart', 2],
  ['colleagueUpdate', 9],
  ['colleagueRemove', 2],
  ['forbid', 2],
  ['decide', 7],
  ['refresh', 3],
  ['wait', 4],
  ['longWait', 2],
] as const;
type StepKind = (typeof STEPS)[number][0];
const WEIGHT = STEPS.reduce((sum, [, w]) => sum + w, 0);

/** Runs sequence `seed`; answers null, or the failure naming the seed and its steps. */
export async function runSequence(seed: number, counts: Counts): Promise<string | null> {
  const r = rng(seed);
  let clock = START;
  const now = () => clock;
  const server = new FakeServer(now);
  // Every second seed: a field with a default, which a create that does not name it gets.
  if (seed % 2 === 1) server.defaults = { b: 'default' };
  const model = new Model(server.defaults);
  const storage = memoryQueueStorage();
  const steps: string[] = [];
  const log = (line: string) => steps.push(line);
  let commandIds = 0;
  let records = 0;
  let changes = 0;
  let colleagueValues = 0;
  const open = () =>
    createOfflineQueue({
      storage,
      profile: { tenantId: 'tenant', userId: DEVICE_USER },
      newId: () => `00000000-0000-4000-8000-${(++commandIds).toString(16).padStart(12, '0')}`,
      now,
      random: r.next,
    });
  let queue: OfflineQueue = await open();
  /** The records the user can change, with the version of each the device knows (0: unsaved). */
  const device = new Map<string, number>();
  /** Items the drain already sent again once after a refusal. */
  const retriedInDrain = new Set<number>();

  /** Feeds the model every write the server made since `from`. */
  function observe(from: number, seq: number | null): void {
    for (const app of server.log.slice(from)) {
      if (app.userId === COLLEAGUE) model.colleague(app);
      else if (seq === null) model.diverge(`the server wrote for the device outside a send`);
      else model.applied(seq, app);
    }
  }

  const newRecordId = () => `rec-${++records}`;

  // ---- the start: records on the server the device already knows ----------------------------
  const initial = r.between(1, 3);
  for (let i = 0; i < initial; i += 1) {
    const id = newRecordId();
    const values: Values = { a: `c${++colleagueValues}` };
    if (i > 0 && r.chance(0.3)) values[REF_FIELD] = 'rec-1';
    const from = server.log.length;
    server.create(COLLEAGUE, { id, values });
    observe(from, null);
    device.set(id, 1);
  }
  log(`start: ${[...device.keys()].join(', ')}`);

  // ---- the steps --------------------------------------------------------------------------

  function draw(): StepKind {
    let at = r.next() * WEIGHT;
    for (const [kind, weight] of STEPS) {
      at -= weight;
      if (at < 0) return kind;
    }
    return 'send';
  }

  function textFields(min: number, max: number): string[] {
    const fields = [...TEXT_FIELDS];
    const count = r.between(min, max);
    const chosen: string[] = [];
    while (chosen.length < count) chosen.push(fields.splice(r.int(fields.length), 1)[0] as string);
    return chosen.sort();
  }

  function otherRecord(not: string): string | null {
    const candidates = [...device.keys()].filter((id) => id !== not);
    for (const row of server.live()) {
      if (row.id !== not && !candidates.includes(row.id)) candidates.push(row.id);
    }
    if (candidates.length === 0) return null;
    // Prefer a record whose create is still queued, so references between creates happen.
    const queued = candidates.filter((id) => model.createQueued(id));
    return queued.length > 0 && r.chance(0.6) ? r.pick(queued) : r.pick(candidates);
  }

  async function userCreate(): Promise<void> {
    const held = [...device.keys()].filter((id) => model.queued(id));
    if (held.length > 0 && r.chance(0.04)) {
      // A create of an id the queue holds is a programming error: refused, nothing written.
      const id = r.pick(held);
      try {
        await queue.enqueue({ kind: 'create', typeId: TYPE_ID, recordId: id, values: { a: 'x' } });
        model.diverge(`enqueue took a create of ${id}, which the queue holds`);
      } catch (error) {
        if (error instanceof TypeError) counts.refusals += 1;
        else model.diverge(`a create of a queued id threw ${String(error)}`);
      }
      log(`create of the queued id ${id}: refused`);
      return;
    }
    const k = ++changes;
    const id = newRecordId();
    const values: Values = {};
    for (const field of textFields(1, 3)) values[field] = `u${k}`;
    if (r.chance(0.35)) {
      const target = otherRecord(id);
      if (target) {
        values[REF_FIELD] = target;
        if (model.createQueued(target)) counts.refs += 1;
      }
    }
    const item = await queue.enqueue({ kind: 'create', typeId: TYPE_ID, recordId: id, values });
    if (!item) {
      model.diverge(`create of ${id} answered no item`);
      return;
    }
    model.create(k, id, values, item.seq);
    device.set(id, 0);
    log(`#${k} create ${id} ${JSON.stringify(values)} -> item ${item.seq}`);
  }

  async function userUpdate(): Promise<void> {
    if (device.size === 0) return;
    const id = r.pick([...device.keys()]);
    const k = ++changes;
    const patch: ValuesPatch = {};
    for (const field of textFields(1, 2)) patch[field] = r.chance(0.08) ? null : `u${k}`;
    if (r.chance(0.12)) patch[REF_FIELD] = r.chance(0.2) ? null : otherRecord(id);
    const base = device.get(id) ?? 0;
    const gone = model.removeQueued(id);
    let item: QueueItem | null;
    try {
      item = await queue.enqueue({
        kind: 'update',
        typeId: TYPE_ID,
        recordId: id,
        base,
        values: patch,
      });
    } catch (error) {
      if (gone && error instanceof QueueRecordGoneError) {
        counts.refusals += 1;
        log(`#${k} update ${id}: refused, removed on the device`);
      } else {
        model.diverge(`update of ${id} (change ${k}) threw ${String(error)}`);
      }
      return;
    }
    if (gone) model.diverge(`update of ${id} (change ${k}) was queued after its remove`);
    if (!item) {
      model.diverge(`update of ${id} (change ${k}) answered no item`);
      return;
    }
    model.update(k, id, patch, base, item.seq);
    log(`#${k} update ${id} ${JSON.stringify(patch)} base ${base} -> item ${item.seq}`);
  }

  async function userRemove(): Promise<void> {
    if (device.size === 0) return;
    const id = r.pick([...device.keys()]);
    const k = ++changes;
    const base = device.get(id) ?? 0;
    const gone = model.removeQueued(id);
    let item: QueueItem | null;
    try {
      item = await queue.enqueue({ kind: 'remove', typeId: TYPE_ID, recordId: id, base });
    } catch (error) {
      if (gone && error instanceof QueueRecordGoneError) {
        counts.refusals += 1;
        log(`#${k} remove ${id}: refused, removed on the device`);
      } else {
        model.diverge(`remove of ${id} (change ${k}) threw ${String(error)}`);
      }
      return;
    }
    if (gone) model.diverge(`remove of ${id} (change ${k}) was queued after its remove`);
    model.remove(k, id, base, item?.seq ?? null);
    if (!item) device.delete(id);
    log(`#${k} remove ${id} base ${base} -> ${item ? `item ${item.seq}` : 'cancelled its create'}`);
  }

  /** The API call of one item; the model sees what the server wrote. */
  function call(item: QueueItem): { row: RecordRow | null } | { error: unknown } {
    const from = server.log.length;
    try {
      const commandId = item.commandId;
      let row: RecordRow | null;
      if (item.kind === 'create') {
        row = server.create(DEVICE_USER, {
          commandId,
          id: item.recordId,
          values: item.values as ValuesPatch,
        });
      } else if (item.kind === 'update') {
        row = server.update(DEVICE_USER, item.recordId, {
          commandId,
          expectedVersion: item.base ?? 0,
          values: item.values as ValuesPatch,
        });
      } else {
        row = server.remove(DEVICE_USER, item.recordId, {
          commandId,
          expectedVersion: item.base ?? 0,
        });
      }
      return { row };
    } catch (error) {
      return { error };
    } finally {
      observe(from, item.seq);
    }
  }

  async function settleApplied(item: QueueItem, row: RecordRow | null): Promise<void> {
    await queue.settle(item.seq, { kind: 'applied', row });
    model.settledApplied(item.seq);
    if (item.kind === 'remove') {
      device.delete(item.recordId);
    } else if (device.has(item.recordId)) {
      // A verified create came without a row: the app reads the record again.
      const version = row?.version ?? server.get(item.recordId)?.version;
      if (version !== undefined) device.set(item.recordId, version);
    }
  }

  async function send(mode: Mode): Promise<void> {
    const picked = queue.next(clock, { ignoreBackoff: mode !== 'drain' && r.chance(0.3) });
    if (!picked) {
      log(`${mode} send: nothing to send`);
      return;
    }
    const item = await queue.markSending(picked.seq);
    if (!item) {
      model.diverge(`markSending answered null for item ${picked.seq}, which next answered`);
      return;
    }
    if (mode === 'timeout') {
      // Aborted before the server saw it (the replayer's time-out): `retry`.
      counts.timeouts += 1;
      await queue.settle(item.seq, { kind: 'retry' });
      log(`send item ${item.seq} (${item.kind} ${item.recordId}): timed out unseen`);
      return;
    }
    let answer = call(item);
    const said = 'row' in answer ? 'applied' : (answer.error as { code?: string }).code;
    if (mode === 'cut') {
      // The app closed while the item was `sending`: the next start finds it so.
      counts.restarts += 1;
      queue = await open();
      log(
        `send item ${item.seq} (${item.kind} ${item.recordId} base ${item.base}): server ${said}, cut by a restart`,
      );
      return;
    }
    if (mode === 'lost') {
      // Counted when the server wrote or answered the write (a repeat): the case the queue must
      // not apply twice nor lose. A lost refusal is sent again too, but is not counted.
      if ('row' in answer) counts.lost += 1;
      answer = { error: new TypeError('Failed to fetch') };
    }
    log(
      `send item ${item.seq} (${item.kind} ${item.recordId} base ${item.base}): server ${said}${mode === 'lost' ? ', answer lost' : ''}`,
    );
    if (mode !== 'drain' && r.chance(0.15)) {
      // The user changes something while the answer is on its way (the item is `sending`).
      log('  while it is sending:');
      const roll = r.next();
      if (roll < 0.7) await userUpdate();
      else if (roll < 0.85) await userRemove();
      else await userCreate();
    }
    await deliver(item, answer, mode);
  }

  async function deliver(item: QueueItem, answer: ReturnType<typeof call>, mode: Mode) {
    if ('row' in answer) {
      await settleApplied(item, answer.row);
      return;
    }
    const outcome = classify(answer.error, item);
    if (outcome.kind === 'verify') {
      counts.verifies += 1;
      if (mode !== 'drain' && r.chance(0.1)) {
        await queue.settle(item.seq, { kind: 'retry' });
        log(`  verify of ${item.recordId}: answer lost`);
        return;
      }
      const row = server.get(item.recordId);
      const mine = row !== null && row.createdBy === DEVICE_USER;
      log(`  verify of ${item.recordId}: ${mine ? 'made by the user' : 'not the user’s'}`);
      if (mine) {
        await settleApplied(item, null);
      } else {
        await queue.settle(item.seq, {
          kind: 'refused',
          problem: { code: 'id_taken', message: OFFLINE_QUEUE_TEXT.idTaken },
        });
      }
      return;
    }
    if (outcome.kind === 'conflict') {
      counts.conflicts += 1;
      // A conflict without `fields` on an update: a gap without history (§6.9). A remove's
      // conflict never has `fields`, so it is not counted here.
      if (item.kind === 'update' && !outcome.problem.fields) counts.nofields += 1;
      const current = outcome.problem.current;
      if (current && device.has(item.recordId)) device.set(item.recordId, current.version);
    }
    if (outcome.kind === 'refused' && outcome.problem.reason === 'referenced')
      counts.referenced += 1;
    await queue.settle(item.seq, outcome);
  }

  function colleagueUpdate(): void {
    const rows = server.live();
    if (rows.length === 0) return;
    const row = r.pick(rows);
    const values: ValuesPatch = {};
    for (const field of textFields(1, 2)) values[field] = `c${++colleagueValues}`;
    if (r.chance(0.1)) {
      const target = r.pick(rows).id;
      if (target !== row.id && target !== row.values[REF_FIELD]) values[REF_FIELD] = target;
    }
    const historyless = r.chance(0.06);
    const from = server.log.length;
    server.update(COLLEAGUE, row.id, { expectedVersion: row.version, values }, historyless);
    observe(from, null);
    log(
      `colleague updates ${row.id} ${JSON.stringify(values)} -> v${row.version + 1}${historyless ? ' (no history)' : ''}`,
    );
  }

  function colleagueRemove(): void {
    const rows = server.live().filter((row) => !server.referenced(row.id));
    if (rows.length === 0) return;
    const row = r.pick(rows);
    const from = server.log.length;
    server.remove(COLLEAGUE, row.id, { expectedVersion: row.version });
    observe(from, null);
    log(`colleague removes ${row.id}`);
  }

  function refresh(): void {
    if (device.size === 0) return;
    const id = r.pick([...device.keys()]);
    const row = server.get(id);
    const known = device.get(id) ?? 0;
    if (row) device.set(id, row.version);
    else if (known > 0) device.delete(id);
    log(`device reads ${id}: ${row ? `v${row.version}` : 'none'}`);
  }

  /** The items that wait for the user. */
  function waitingForUser(): QueueItem[] {
    return queue
      .items()
      .filter(
        (i) =>
          i.state === 'conflict' ||
          i.state === 'refused' ||
          i.state === 'old' ||
          (i.state === 'held' && i.problem?.waitReason !== undefined),
      );
  }

  async function decide(item: QueueItem, drain: boolean): Promise<void> {
    if (item.state === 'conflict') {
      const current = item.problem?.current;
      if (!current) {
        model.diverge(`item ${item.seq} is a conflict without the current row`);
        await discard(item);
        return;
      }
      const keep: Record<string, 'mine' | 'theirs'> = {};
      if (item.kind === 'remove') {
        keep.remove = r.chance(0.6) ? 'mine' : 'theirs';
      } else {
        const fields = model.fieldsOf(item.seq);
        const sent = Object.keys(item.values ?? {}).sort();
        if (fields.join() !== sent.join()) {
          model.diverge(
            `item ${item.seq} carries ${sent.join()}, the user changed ${fields.join()}`,
          );
        }
        for (const field of fields) keep[field] = r.chance(0.6) ? 'mine' : 'theirs';
      }
      const gone = model.resolve(item.seq, keep, current.version);
      const answer = await queue.resolveConflict(item.seq, keep);
      if ((answer === null) !== gone) {
        model.diverge(
          `resolving item ${item.seq} with ${JSON.stringify(keep)} answered ${answer ? 'an item' : 'nothing'}`,
        );
      }
      log(`user resolves item ${item.seq} on v${current.version}: ${JSON.stringify(keep)}`);
      if (answer && !drain && r.chance(0.3)) {
        // The resolved command meets a refusal too, so a decision on it can follow.
        server.refuseNext = true;
        log('the server will refuse the next command (FORBIDDEN)');
      }
      return;
    }
    if (item.state === 'refused' || item.state === 'old') {
      if (item.state === 'old') counts.old += 1;
      const again = drain
        ? item.state === 'old' || (!retriedInDrain.has(item.seq) && r.chance(0.3))
        : r.chance(item.state === 'old' ? 0.6 : 0.5);
      if (again) {
        if (drain) retriedInDrain.add(item.seq);
        await queue.retry(item.seq);
        log(`user sends ${item.state} item ${item.seq} again`);
        return;
      }
    }
    await discard(item);
  }

  async function discard(item: QueueItem): Promise<void> {
    model.discard(item.seq);
    await queue.discard(item.seq);
    log(`user discards ${item.state} item ${item.seq} (${item.kind} ${item.recordId})`);
    if (item.kind !== 'create') return;
    device.delete(item.recordId);
    const left = queue.items().filter((i) => i.recordId === item.recordId);
    if (left.length > 0) {
      model.diverge(
        `discarding the create ${item.seq} left ${left.length} items of ${item.recordId}`,
      );
    }
  }

  // ---- run ----------------------------------------------------------------------------------

  try {
    const length = r.between(1, MAX_STEPS);
    for (let step = 0; step < length; step += 1) {
      const kind = draw();
      switch (kind) {
        case 'create':
          await userCreate();
          break;
        case 'update':
          await userUpdate();
          break;
        case 'remove':
          await userRemove();
          break;
        case 'send':
          await send('normal');
          break;
        case 'lost':
        case 'timeout':
        case 'cut':
          await send(kind);
          break;
        case 'restart':
          counts.restarts += 1;
          queue = await open();
          log('restart');
          break;
        case 'colleagueUpdate':
          colleagueUpdate();
          break;
        case 'colleagueRemove':
          colleagueRemove();
          break;
        case 'forbid':
          server.refuseNext = true;
          log('the server will refuse the next command (FORBIDDEN)');
          break;
        case 'decide': {
          const waiting = waitingForUser();
          if (waiting.length > 0) await decide(r.pick(waiting), false);
          break;
        }
        case 'refresh':
          refresh();
          break;
        case 'wait':
          clock += r.between(1, 130) * 1000;
          log(`time passes: ${new Date(clock).toISOString()}`);
          break;
        case 'longWait':
          clock += 13 * DAY_MS + r.between(1, 48) * 60 * 60 * 1000;
          log(`time passes: ${new Date(clock).toISOString()} (more than 13 days)`);
          break;
      }
    }

    // ---- the drain: every answer arrives, every decision is taken ---------------------------
    log('drain');
    server.refuseNext = false;
    for (let round = 0; round < DRAIN_ROUNDS && queue.items().length > 0; round += 1) {
      clock += 200_000;
      if (queue.next(clock)) {
        await send('drain');
        continue;
      }
      const waiting = waitingForUser();
      if (waiting.length === 0) {
        model.diverge(
          `the queue cannot drain: ${queue
            .items()
            .map((i) => `${i.seq}:${i.state}`)
            .join(', ')}`,
        );
        break;
      }
      await decide(waiting[0] as QueueItem, true);
    }
    model.finish(server, queue.items().length);
  } catch (error) {
    model.diverge(
      `threw ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`,
    );
  }

  counts.sequences += 1;
  if (model.divergences.length === 0) return null;
  counts.divergences += 1;
  return [
    `seed ${seed} (OFFLINE_MODEL_SEED=${seed}):`,
    ...model.divergences.map((d) => `  ! ${d}`),
    'steps:',
    ...steps.map((s, i) => `  ${i + 1}. ${s}`),
  ].join('\n');
}
