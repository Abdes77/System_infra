// `lastFields` of a publish check (docs/contracts/configuration.md §7.3): the newest versions that
// held an id as a field. Asked under the lock of the write, so its cost must not grow with the size
// of the configuration times the number of versions: one statement reads what every version stores
// under the asked ids and nothing else, and only the versions that are the answer are read whole.
// Server only.
import {
  CONFIG_SCHEMA_VERSION,
  type ConfigLayer,
  effectiveConfig,
  ID_PATTERN,
  type Pin,
} from '../index.ts';
import type { PastStack } from './contract.ts';
import { ROWS_MARKER, readVersionDoc, type TenantTx } from './version-doc.ts';

/**
 * What a version's own document stores under an id: the record type of a live field, `other` for
 * anything that hides the layers below it, `below` for a patch entry, which changes neither the
 * kind nor the record type of the object below it. Nothing stored: the layers alone.
 */
const SAYS = `case when o ? 'patch' then 'below'
       when o ->> 'kind' = 'field' and o -> 'removed' is distinct from 'true'::jsonb
         then o -> 'body' ->> 'typeId'
       else 'other' end`;

interface Version {
  version: number;
  pins: string;
  rows: boolean;
}

const json = <T>(value: unknown): T => (typeof value === 'string' ? JSON.parse(value) : value) as T;

/** The record type of every field a list of template layers has live. */
const fieldTypes = (layers: ConfigLayer[]): Map<string, string> =>
  new Map(
    effectiveConfig({
      layers,
      doc: { schemaVersion: CONFIG_SCHEMA_VERSION, objects: [] },
    }).objects.flatMap((o) => (o.kind === 'field' ? [[o.id, o.body.typeId] as const] : [])),
  );

/**
 * For each id that some version of the tenant had live as a field: the stack of the newest such
 * version for every record type the field ever belonged to, newest first. Another object under the
 * same id is no field, in whichever version it stood.
 */
export function lastFieldsIn(
  tx: TenantTx,
  layersOf: (pins: readonly Pin[]) => Promise<ConfigLayer[]>,
): (ids: readonly string[]) => Promise<Map<string, PastStack[]>> {
  return async (ids) => {
    const asked = [...new Set(ids.filter((id) => ID_PATTERN.test(id)))].sort();
    const found = new Map<string, PastStack[]>();
    if (asked.length === 0) return found;
    const versions = (
      await tx.query(
        `select version, pins::text as pins, doc = $2::jsonb as rows from tenant.config_versions
          where tenant_id = $1::uuid order by version desc`,
        [tx.tenantId, JSON.stringify(ROWS_MARKER)],
      )
    ).map((r): Version => ({ version: Number(r.version), pins: String(r.pins), rows: !!r.rows }));

    // By id: what documents say at a version, and what rows say from a version on, newest first.
    const inDoc = new Map<string, string>();
    for (const r of await tx.query(
      `select v.version, o ->> 'id' as id, ${SAYS} as says
         from tenant.config_versions v
        cross join lateral jsonb_array_elements(
          case when jsonb_typeof(v.doc -> 'objects') = 'array' then v.doc -> 'objects'
               else '[]'::jsonb end) as o
        where v.tenant_id = $1::uuid and o ->> 'id' = any($2::text[])`,
      [tx.tenantId, asked],
    )) {
      inDoc.set(`${r.version}:${r.id}`, String(r.says));
    }
    const inRows = new Map<string, { from: number; says: string }[]>();
    for (const r of await tx.query(
      `select object_id::text as id, from_version, case when o is null then 'below' else ${SAYS} end as says
         from (select object_id, from_version, entry as o from tenant.config_object_revs
                where tenant_id = $1::uuid and object_id = any($2::text[]::uuid[])) as r
        order by object_id, from_version desc`,
      [tx.tenantId, asked],
    )) {
      const id = String(r.id);
      const at = { from: Number(r.from_version), says: String(r.says) };
      inRows.set(id, [...(inRows.get(id) ?? []), at]);
    }

    // A tenant pins few different lists of layers, however many versions it has.
    const layered = new Map<string, Map<string, string>>();
    const below = async (pins: string, id: string): Promise<string | undefined> => {
      let types = layered.get(pins);
      if (types === undefined) {
        types = fieldTypes(await layersOf(json<Pin[]>(pins)));
        layered.set(pins, types);
      }
      return types.get(id);
    };
    const stacks = new Map<number, PastStack>();
    for (const id of asked) {
      const seen = new Set<string>();
      for (const [at, v] of versions.entries()) {
        const says = v.rows
          ? inRows.get(id)?.find((r) => r.from <= v.version)?.says
          : inDoc.get(`${v.version}:${id}`);
        const typeId = says === undefined || says === 'below' ? await below(v.pins, id) : says;
        if (typeId === undefined || typeId === 'other' || seen.has(typeId)) continue;
        seen.add(typeId);
        let stack = stacks.get(v.version);
        if (stack === undefined) {
          const doc = await readVersionDoc(tx, v.version);
          if (doc === null) throw new Error(`config version ${v.version} is missing`);
          stack = {
            layers: await layersOf(json<Pin[]>(v.pins)),
            doc,
            endedBy: versions[at - 1]?.version ?? null,
          };
          stacks.set(v.version, stack);
        }
        found.set(id, [...(found.get(id) ?? []), stack]);
      }
    }
    return found;
  };
}
