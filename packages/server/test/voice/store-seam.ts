// A seam of the object store for the tests of kept recordings (TAS3S05): what is written and removed
// can be made to fail, to hang or to end there, as a killed process does. A test file takes it with
//
//   vi.mock('../../src/adapters/object-store.ts', async (original) =>
//     (await import('./store-seam.ts')).storeModule(await original()),
//   );
import type * as ObjectStoreModule from '../../src/adapters/object-store.ts';

type Store = ObjectStoreModule.ObjectStore;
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

export function storeModule(real: typeof ObjectStoreModule): typeof ObjectStoreModule {
  return {
    ...real,
    objectStore: () => {
      const store = real.objectStore();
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
    },
  };
}
