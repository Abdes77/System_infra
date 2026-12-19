// The public names of the offline queue engine (T21AS08, docs/design/part-21.md 4.1 with the
// corrections recorded in docs/DECISIONS.md). Each value export is reached through `@erp/runtime`'s
// own index and its kind is pinned, so T21C binds to names that do not move. The types are pinned
// by the compiler: the assignments at the end use each of them.
import { describe, expect, it } from 'vitest';
import * as runtime from '../../src/index.ts';
import {
  type Connection,
  type ConnectionOptions,
  type ConnectionState,
  createOfflineQueue,
  memoryQueueStorage,
  type OfflineQueue,
  type OfflineQueueOptions,
  type OfflineQueueTextKey,
  type PendingType,
  type PendingView,
  type QueueChange,
  type QueueItem,
  type QueueKind,
  type QueueProblem,
  type QueueProfile,
  type QueueState,
  type QueueStorage,
  type Replayer,
  type ReplayerOptions,
  type SendOutcome,
} from '../../src/index.ts';
import * as offline from '../../src/offline/index.ts';

/** Every value the engine exports, with the `typeof` it must have. */
const VALUES: [name: string, kind: 'function' | 'number' | 'object'][] = [
  ['createOfflineQueue', 'function'],
  ['memoryQueueStorage', 'function'],
  ['queueItemBytes', 'function'],
  ['QueueFullError', 'function'],
  ['QueueRecordGoneError', 'function'],
  ['OFFLINE_QUEUE_TEXT', 'object'],
  ['classify', 'function'],
  ['createReplayer', 'function'],
  ['createConnection', 'function'],
  ['pendingView', 'function'],
  ['overlayRecord', 'function'],
  ['overlayList', 'function'],
  ['overlayLabels', 'function'],
  ['answerList', 'function'],
  ['answerRecord', 'function'],
  ['answerLabels', 'function'],
  ['compareRows', 'function'],
  ['QUEUE_MAX_ITEMS', 'number'],
  ['QUEUE_MAX_BYTES', 'number'],
  ['QUEUE_SEND_AFTER_DAYS', 'number'],
  // Additions of the build (DECISIONS T21AS05): the time-out and the connection's thresholds.
  ['REPLAY_TIMEOUT_MS', 'number'],
  ['CONNECTION_SLOW_MS', 'number'],
  ['CONNECTION_SLOW_COUNT', 'number'],
  ['CONNECTION_PROBE_MS', 'number'],
  ['CONNECTION_PROBE_HIDDEN_MS', 'number'],
];

/** The methods of `OfflineQueue` (design 4.1; `reload` and `next`'s options per DECISIONS). */
const QUEUE_METHODS = [
  'items',
  'subscribe',
  'enqueue',
  'next',
  'markSending',
  'settle',
  'resolveConflict',
  'discard',
  'retry',
  'pending',
  'counts',
  'reload',
];

describe('the exports of @erp/runtime for the offline queue', () => {
  it.each(VALUES)('%s is a %s', (name, kind) => {
    const value = (runtime as Record<string, unknown>)[name];
    expect(typeof value).toBe(kind);
    expect(value).toBe((offline as Record<string, unknown>)[name]);
  });

  it('the engine exports no other value', () => {
    expect(Object.keys(offline).sort()).toEqual(VALUES.map(([name]) => name).sort());
  });

  it('the constants keep the values of design 2.11 and 2.12', () => {
    expect(runtime.QUEUE_MAX_ITEMS).toBe(1000);
    expect(runtime.QUEUE_MAX_BYTES).toBe(5 * 1024 * 1024);
    expect(runtime.QUEUE_SEND_AFTER_DAYS).toBe(13);
    expect(runtime.REPLAY_TIMEOUT_MS).toBe(20_000);
  });

  it('an OfflineQueue has exactly the methods of design 4.1', async () => {
    const queue = await createOfflineQueue({
      storage: memoryQueueStorage(),
      profile: { tenantId: 'ten', userId: 'u' },
      newId: () => 'c1',
      now: () => 0,
    });
    expect(Object.keys(queue).sort()).toEqual([...QUEUE_METHODS].sort());
    for (const method of QUEUE_METHODS) {
      expect(typeof (queue as unknown as Record<string, unknown>)[method]).toBe('function');
    }
  });
});

// The types: each is used once, so renaming or dropping one fails the typecheck.
type Pinned = [
  Connection,
  ConnectionOptions,
  ConnectionState,
  OfflineQueue,
  OfflineQueueOptions,
  OfflineQueueTextKey,
  PendingType,
  PendingView,
  QueueChange,
  QueueItem,
  QueueKind,
  QueueProblem,
  QueueProfile,
  QueueState,
  QueueStorage,
  Replayer,
  ReplayerOptions,
  SendOutcome,
];
const kinds: QueueKind[] = ['create', 'update', 'remove'];
const states: QueueState[] = ['pending', 'sending', 'held', 'conflict', 'refused', 'old'];
const outcomes: SendOutcome['kind'][] = [
  'applied',
  'retry',
  'wait',
  'conflict',
  'refused',
  'verify',
  'auth',
  'refresh',
];
const connectionStates: ConnectionState[] = ['online', 'weak', 'offline'];

describe('the vocabulary of design 4.1', () => {
  it('names every kind, state, outcome and connection state', () => {
    const pinned: Pinned['length'] = 18;
    expect(pinned).toBe(18);
    expect(kinds).toHaveLength(3);
    expect(states).toHaveLength(6);
    expect(outcomes).toHaveLength(8);
    expect(connectionStates).toHaveLength(3);
  });
});
