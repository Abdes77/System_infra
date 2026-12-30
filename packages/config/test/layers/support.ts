// The two sample modules of `fixtures/modules` for the tests of the layers: read from their files,
// as parsed layers, with the lists they are judged against, and a copy with one thing changed.
import { readdirSync, readFileSync } from 'node:fs';
import { TENANT_TABLES } from '@erp/db';
import type { RawLayer } from '../../src/contract.ts';
import { FEATURE_KEYS } from '../../src/feature-keys.ts';
import { type ModuleRefs, type ParsedModule, parseModule } from '../../src/module-file.ts';

export type SampleName = 'alpha' | 'beta';

/** A sample as its files hold it; a test may change it. */
export interface Sample {
  // Any JSON may stand anywhere: the parser is what judges it.
  file: Record<string, unknown>;
  objects: Record<string, unknown>[];
}

const folder = (name: SampleName): URL =>
  new URL(`../../fixtures/modules/${name}/`, import.meta.url);
const readJson = (url: URL) => JSON.parse(readFileSync(url, 'utf8'));

/** The `module.json` and the entries of every objects file; a new value on every call. */
export function sampleModule(name: SampleName): Sample {
  const objects = new URL('objects/', folder(name));
  return {
    file: readJson(new URL('module.json', folder(name))),
    objects: readdirSync(objects)
      .sort()
      .flatMap((f) => readJson(new URL(f, objects)).objects),
  };
}

export const sampleRefs: ModuleRefs = {
  ranks: { alpha: 11, beta: 12 },
  features: FEATURE_KEYS,
  tables: Object.keys(TENANT_TABLES),
  requires: { alpha: {}, beta: { alpha: 1 } },
};

export function parsed(name: SampleName, sample: Sample = sampleModule(name)): ParsedModule {
  const result = parseModule(sample, sampleRefs);
  if ('faults' in result) throw new Error(JSON.stringify(result.faults));
  return result;
}

/** A sample as `composeLayers` takes it. */
export function sampleRaw(name: SampleName, version = 1): RawLayer {
  const { module, doc, words } = parsed(name);
  return {
    templateId: module.id,
    version,
    kind: 'module',
    key: module.key,
    doc,
    manifest: { ...module, words },
    pack: null,
  };
}

/** A copy of a sample with one thing changed. */
export function changedSample(name: SampleName, change: (sample: Sample) => void): Sample {
  const sample = sampleModule(name);
  change(sample);
  return sample;
}
