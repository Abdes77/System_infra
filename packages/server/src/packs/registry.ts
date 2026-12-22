// The pack registry the server answers from (design part 14, P2 and P10): the packs shipped with
// the code, the same for every tenant. It holds no tenant data. `money/entities.ts` imports this
// file (T14KS04), so it imports nothing from `src/money/`, `./apply.ts` or `./index.ts`.
import { createRegistry, PACKS, type PackRegistry } from '@erp/country-packs';

let shipped: PackRegistry | null = null;
let replaced: PackRegistry | null = null;

/** The registry of the shipped packs, created and checked on first use (no work at load). */
export function packRegistry(): PackRegistry {
  if (replaced) return replaced;
  shipped ??= createRegistry(PACKS);
  return shipped;
}

/** Replaces the registry in a test; `null` puts the shipped one back. Not exported from the package. */
export function usePackRegistryForTests(registry: PackRegistry | null): void {
  replaced = registry;
}
