// The rights a check of the draft is judged with (`formulas.check`, `workflows.check`): the holder's
// published ones, which also keep a field hidden that the draft moved or rewrote. A file of its own
// because `procedures/formulas.ts` imports from `procedures/workflows.ts` and both need it.
import {
  CONFIG_SCHEMA_VERSION,
  type ConfigStack,
  type EffectiveConfig,
  effectiveConfig,
  toSchemaView,
} from '@erp/config';
import {
  type AccessPolicy,
  type AccessRule,
  effectivePolicy,
  type SchemaView,
} from '@erp/records/model';
import { entryIds, hiddenFor, type PublishHolder } from './publish-check.ts';

type Hidden = (typeId: string, fieldId: string) => boolean;

const DENY: AccessRule = { allow: false };
const NO_OBJECTS = { schemaVersion: CONFIG_SCHEMA_VERSION, objects: [] };

/**
 * Whether the published configuration keeps a field of the draft schema from a holder of `policy`,
 * on whatever record type the draft has it (`typeId`): a published field by the holder's effective
 * rights on the type it is published on; one whose id stands in the published stack without being
 * a live field (removed, or an object of another kind) unless the template layers have it on this
 * very type: the draft then only took back what the workspace had removed. Also every field the
 * published stack does not hold live when the holder does not read the draft (`builder` false:
 * whether the draft has it is not for them to know, and the stack cannot say that it was hidden in
 * an earlier version, or under another id), and when `published` may not be the version the draft
 * was read on (`settled` false).
 */
function keptBack(
  published: ConfigStack,
  known: ReadonlySet<string>,
  policy: AccessPolicy,
  { builder, settled }: { builder: boolean; settled: boolean },
): Hidden {
  /** The type each live field names, also one whose type is not live. */
  const homes = (effective: EffectiveConfig): Map<string, string> =>
    new Map(effective.objects.flatMap((o) => (o.kind === 'field' ? [[o.id, o.body.typeId]] : [])));
  const live = effectiveConfig(published);
  const hidden = hiddenFor({ policy: effectivePolicy(policy, toSchemaView(live)) });
  const home = homes(live);
  /** The same in the template layers alone; read only for a field that is not live. */
  let below: Map<string, string> | undefined;
  const belowOf = (fieldId: string) => {
    below ??= homes(effectiveConfig({ layers: published.layers, doc: NO_OBJECTS }));
    return below.get(fieldId);
  };
  return (typeId, fieldId) => {
    const at = home.get(fieldId);
    if (at !== undefined) return hidden(at, fieldId);
    if (!builder || !settled) return true;
    return known.has(fieldId) && belowOf(fieldId) !== typeId;
  };
}

/**
 * The holder's policy for a check against the draft schema `all`. Two things differ from the one
 * of the published configuration:
 *
 * - With `builder` (the holder reads the same draft in the builder), a holder of
 *   `config.edit.data` reads each record type that is only in the draft: its id is that of no entry
 *   of the published stack, in the tenant's document (whole bodies, patches and tombstones alike)
 *   or in a template layer, and the holder's published roles have no rule for it. Such an entry
 *   allows reading and nothing else. Not when `settled` is false: `published` may then not be the
 *   version the draft was read on.
 * - A field the published configuration hides from the holder stays hidden on every type, wherever
 *   the draft moved it and whatever formula the draft gave it (`keptBack`). Without `builder` a
 *   field that stands only in the draft is hidden too, as such a type is.
 *
 * Every other type keeps its published entry, or none. Give the result to `effectivePolicy`, which
 * then also hides what is computed from a hidden field. Pure: no I/O.
 */
export function draftPolicy(
  published: ConfigStack,
  all: SchemaView,
  holder: PublishHolder,
  { builder = true, settled = true }: { builder?: boolean; settled?: boolean } = {},
): AccessPolicy {
  const { policy, grants } = holder;
  const known = entryIds(published.doc);
  for (const layer of published.layers) for (const id of entryIds(layer.doc)) known.add(id);
  const types = { ...policy.types };
  let changed = false;
  if (builder && settled && grants['config.edit.data'] === true) {
    for (const { id } of all.types) {
      if (known.has(id) || Object.hasOwn(policy.types, id)) continue;
      types[id] = {
        read: { allow: true },
        create: DENY,
        update: DENY,
        delete: DENY,
        hidden: [],
        readonly: [],
      };
      changed = true;
    }
  }
  let hidden: Hidden | undefined;
  const kept: Hidden = (typeId, fieldId) => {
    hidden ??= keptBack(published, known, policy, { builder, settled });
    return hidden(typeId, fieldId);
  };
  for (const type of all.types) {
    const entry = Object.hasOwn(types, type.id) ? types[type.id] : policy.all;
    if (entry?.read?.allow !== true) continue;
    const more = type.fields
      .map((f) => f.id)
      .filter((id) => !entry.hidden.includes(id) && kept(type.id, id));
    if (more.length === 0) continue;
    types[type.id] = { ...entry, hidden: [...entry.hidden, ...more] };
    changed = true;
  }
  return changed ? { ...policy, types } : policy;
}
