// Helpers of the country-pack tests: the shapes the four procedures `money.packs.*` answer, and
// fixture registries that hold a changed clone of the pack `XA`. A test that calls `useXa` or
// `useVersion` puts the shipped registry back itself (`usePackRegistryForTests(null)`).
import { type CountryPack, createRegistry } from '@erp/country-packs';
import { FIXTURE_PACKS } from '@erp/country-packs/testing';
import { usePackRegistryForTests } from '../../src/packs/index.ts';

export interface Refusal {
  code: string;
  data?: { issues?: { path: string; code: string }[]; reason?: string };
}
export interface Status {
  legalEntityId: string;
  country: string | null;
  packId: string | null;
  status: string;
  applied: { version: string; parts: Record<string, string>; appliedAt: string } | null;
  latestVersion: string | null;
  rowVersion: number;
}
export interface Applied {
  legalEntityId: string;
  packId: string;
  packVersion: string;
  parts: Record<string, string>;
  appliedAt: string;
  appliedBy: string | null;
  version: number;
}

/** Makes the registry hold `xa` with `change` applied to a clone, beside `xu`. */
export function useXa(change: (pack: CountryPack) => void): void {
  const xa = structuredClone(FIXTURE_PACKS.xa) as CountryPack;
  change(xa);
  usePackRegistryForTests(createRegistry([xa, FIXTURE_PACKS.xu]));
}
export const useVersion = (version: string): void =>
  useXa((pack) => {
    pack.version = version;
  });
