// A seam of the object store for the tests of kept recordings (TAS3S05): what is written and removed
// can be made to fail, to hang or to end there, as a killed process does. A test calls
// `throughSeam()` before each case (or once) and `vi.restoreAllMocks()` in an after hook, so the file
// can share its worker's modules (`nodeIsolationReasons` of vitest.config.ts).
import { vi } from 'vitest';
import * as adapter from '../../src/adapters/object-store.ts';

type Store = adapter.ObjectStore;
type Write = Parameters<Store['write']>[0];
type Ref = Parameters<Store['remove']>[0];

export const seam = {
  /** False: this environment has no object store. */
  configured: true,
  written: [] as Write[],
  removed: [] as Ref[],
  /** In place of a write or a removal; `real` does it. */
  onWrite: null as null | ((input: Write, real: () => Promise<void>) => Promise<void>),
  onRemove: null as null | ((ref: Ref, real: () => Promise<void>) => Promise<void>),
  reset(): void {
    Object.assign(seam, {
      configured: true,
      written: [],
      removed: [],
      onWrite: null,
      onRemove: null,
    });
  },
};

const realStore = adapter.objectStore;

/** Puts the seam in front of the store until the mocks are restored. */
export function throughSeam(): void {
  vi.spyOn(adapter, 'objectStore').mockImplementation(() => {
    const store = realStore();
    if (!store || !seam.configured) return null;
    return {
      ...store,
      write: async (input) => {
        seam.written.push(input);
        const write = () => store.write(input);
        return seam.onWrite ? seam.onWrite(input, write) : write();
      },
      remove: async (ref) => {
        seam.removed.push(ref);
        const remove = () => store.remove(ref);
        return seam.onRemove ? seam.onRemove(ref, remove) : remove();
      },
    };
  });
}
