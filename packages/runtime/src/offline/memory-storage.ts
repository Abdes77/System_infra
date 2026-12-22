// In-memory QueueStorage for tests and for a device without a grant (design 4.1).
import type { QueueItem, QueueStorage } from './types.ts';

const encoder = new TextEncoder();

/** UTF-8 length of the item's JSON: the stand-in for "5 MB sealed" of design 2.11. */
export function queueItemBytes(item: QueueItem): number {
  return encoder.encode(JSON.stringify(item)).length;
}

export function memoryQueueStorage(initial: readonly QueueItem[] = []): QueueStorage {
  const items = new Map<number, QueueItem>();
  let last = 0;
  for (const item of initial) {
    items.set(item.seq, structuredClone(item));
    last = Math.max(last, item.seq);
  }
  return {
    async load() {
      return [...items.values()].sort((a, b) => a.seq - b.seq).map((i) => structuredClone(i));
    },
    async write(put, remove) {
      const removing = new Set(remove);
      for (const item of put) {
        if (removing.has(item.seq)) {
          throw new TypeError(`seq ${item.seq} is in both put and remove`);
        }
      }
      const copies = put.map((i) => structuredClone(i));
      for (const seq of removing) items.delete(seq);
      for (const item of copies) {
        items.set(item.seq, item);
        last = Math.max(last, item.seq);
      }
    },
    async nextSeq() {
      last += 1;
      return last;
    },
    async bytes() {
      let sum = 0;
      for (const item of items.values()) sum += queueItemBytes(item);
      return sum;
    },
  };
}
