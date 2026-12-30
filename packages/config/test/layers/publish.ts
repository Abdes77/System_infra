// Layers of every kind as published versions of the test database, for the tests of the one door
// (`layersOf`) here and in packages/server and packages/server-admin.

import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { type IndustryPack, type ModuleRef, packObjects } from '@erp/industry-packs';
import { samplePack } from '@erp/industry-packs/testing';
import type { ConfigDoc, LayerManifest, Pin, RawLayer } from '../../src/contract.ts';
import { sampleRaw } from './support.ts';

/** Publishes a layer as erp_admin with raw SQL; a version that is there already stays. */
export async function publishLayer(raw: RawLayer): Promise<Pin> {
  await withConn('admin', 'platform', async (conn) => {
    await conn.query(
      `insert into platform.templates (id, key, name, kind) values ($1::uuid, $2, $2, $3)
       on conflict do nothing`,
      [raw.templateId, raw.key, raw.kind],
    );
    await conn.query(
      `insert into platform.template_versions
         (template_id, version, status, doc, manifest, pack, published_at)
       values ($1::uuid, $2, 'published', $3::text::jsonb, $4::text::jsonb, $5::text::jsonb, now())
       on conflict do nothing`,
      [
        raw.templateId,
        raw.version,
        JSON.stringify(raw.doc),
        raw.manifest && JSON.stringify(raw.manifest),
        raw.pack && JSON.stringify(raw.pack),
      ],
    );
  });
  return pinOf(raw);
}

export const pinOf = ({ templateId, version }: Pin): Pin => ({ templateId, version });

/** A copy with one thing changed: another version, unless `change` gives it another id and key. */
export function changed(
  raw: RawLayer,
  version: number,
  change: (copy: RawLayer) => void,
): RawLayer {
  const copy = { ...structuredClone(raw), version };
  change(copy);
  return copy;
}

/** The object of this key in a layer; a test may change it. */
export function objectOf(raw: { doc: unknown }, key: string) {
  const found = (raw.doc as ConfigDoc).objects.find((o) => o.key === key);
  if (!found) throw new Error(`no object ${key}`);
  // biome-ignore lint/suspicious/noExplicitAny: a test reaches into any JSON to change it.
  return found as unknown as Record<string, any>;
}

/** A base without objects under a key of its own: what every list with a module or a pack starts with. */
export function emptyBase(): RawLayer {
  return {
    templateId: newId(),
    version: 1,
    kind: 'base',
    key: `base_${newId().replaceAll('-', '').slice(-10)}`,
    doc: { schemaVersion: 2, objects: [] },
    manifest: null,
    pack: null,
  };
}

export interface OwnSamples {
  alpha: RawLayer;
  beta: RawLayer;
  pack: RawLayer;
}

const UUID = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g;

/**
 * The two sample modules and the sample pack, version 1, with ids and keys nobody else has: what one
 * file publishes is never what another one finds under the same key. The keys of the objects stay.
 */
export function ownSamples(): OwnSamples {
  const tail = newId().replaceAll('-', '').slice(-10);
  const ids = new Map<string, string>();
  const own = (name: 'alpha' | 'beta'): RawLayer =>
    JSON.parse(
      JSON.stringify(sampleRaw(name))
        .replace(UUID, (id) => {
          const mine = ids.get(id) ?? newId();
          ids.set(id, mine);
          return mine;
        })
        .replace(/"(alpha|beta)"/g, `"$1_${tail}"`),
    );
  const [alpha, beta] = [own('alpha'), own('beta')];
  return { alpha, beta, pack: packLayer(samplePack(), `pack_${tail}`, [alpha, beta]) };
}

/** A pack as a layer under a key of its own, with its fields on the types of these modules. */
export function packLayer(pack: IndustryPack, key: string, modules: readonly RawLayer[]): RawLayer {
  const refs = modules.map((raw): ModuleRef => {
    const { types, extensible } = raw.manifest as LayerManifest;
    return { key: raw.key, types, extensible, roles: [] };
  });
  return {
    templateId: newId(),
    version: 1,
    kind: 'pack',
    key,
    doc: { schemaVersion: 2, objects: packObjects(pack, refs) } as unknown as ConfigDoc,
    manifest: null,
    pack,
  };
}
