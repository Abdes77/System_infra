// Layer merging (design part 14, P3): a pack resolved with the layers it `extends`. Internal to
// the registry (`registry.ts`), which calls it only on packs that passed `validatePack` and whose
// `extends` entries all name layers of the registry without a cycle.
/** A pack as plain data (validated: its members have the types of `CountryPack` / `LayerPack`). */
export type PackData = Record<string, unknown>;

type Entry = Record<string, unknown>;

/**
 * Merges keyed lists in order: the first position of a key is kept, a later entry with the same key
 * replaces it in place, a new key is appended. `undefined` when no list is present.
 */
function mergeKeyed(
  lists: readonly (readonly Entry[] | undefined)[],
  keyOf: (entry: Entry) => string,
): Entry[] | undefined {
  let present = false;
  const out: Entry[] = [];
  const index = new Map<string, number>();
  for (const list of lists) {
    if (list === undefined) continue;
    present = true;
    for (const entry of list) {
      const key = keyOf(entry);
      const at = index.get(key);
      if (at === undefined) {
        index.set(key, out.length);
        out.push(entry);
      } else {
        out[at] = entry;
      }
    }
  }
  return present ? out : undefined;
}

const byCode = (e: Entry): string => String(e.code);
const byId = (e: Entry): string => String(e.id);
const byCountryAndClass = (e: Entry): string => `${String(e.country)}|${String(e.rateClass)}`;

function section(pack: PackData, member: string): Entry | undefined {
  const value = pack[member];
  return typeof value === 'object' && value !== null ? (value as Entry) : undefined;
}

function entries(owner: Entry | undefined, member: string): Entry[] | undefined {
  const value = owner?.[member];
  return Array.isArray(value) ? (value as Entry[]) : undefined;
}

/** Sets `member` of `target` to `value`, or removes it when `value` is undefined. */
function put(target: Entry, member: string, value: unknown): void {
  if (value === undefined) delete target[member];
  else target[member] = value;
}

/**
 * `pack` resolved: the layers of its `extends`, each resolved first (through `resolved`, a cache by
 * id shared across calls), merged in order, then the pack itself; `extends` is dropped.
 *
 * - keyed lists (`tax.codes` by `code`, `tax.exemptions`, `tax.taxClasses` by `id`, `tax.regions`
 *   by `code`, `reports` by `id`, `invoice.legalMentions` by `id`) keep the first position of a key,
 *   a later entry replaces it in place, new keys are appended: the pack's own entry wins;
 * - `tax.foreign` holds the layers' entries only (a layer's own `foreign` counts as a layer's), by
 *   `country` + `rateClass`, a later layer winning, without an entry of a country pack's own country;
 *   a country pack whose merged `foreign` is empty has no `foreign` member;
 * - a layer's `tax` members and `invoice.legalMentions` land in a country pack only when it has its
 *   own `tax` / `invoice` section; a layer without its own section collects its layers' (its `tax`
 *   then takes the regime of the first of them, which the registry made equal to all of theirs);
 * - every other member is the pack's own, in the pack's member order; `sources` are concatenated, the
 *   layers' first, in `extends` order, then the pack's own.
 *
 * Shares the entries of `pack` and of its layers with the result (the registry freezes all of it).
 */
export function resolveLayers(
  pack: PackData,
  packsById: ReadonlyMap<string, PackData>,
  resolved: Map<string, PackData> = new Map(),
): PackData {
  const extendsIds = Array.isArray(pack.extends) ? (pack.extends as string[]) : [];
  const layers = extendsIds.map((id) => {
    const cached = resolved.get(id);
    if (cached !== undefined) return cached;
    const layer = packsById.get(id);
    if (layer === undefined) throw new Error(`resolveLayers: no pack ${id}`);
    const done = resolveLayers(layer, packsById, resolved);
    resolved.set(id, done);
    return done;
  });

  const isLayer = pack.kind === 'layer';
  const countries = Array.isArray(pack.countries) ? (pack.countries as string[]) : [];
  const ownCountry = isLayer ? null : (countries[0] ?? null);

  const out: PackData = { ...pack };
  delete out.extends;

  out.sources = [
    ...layers.flatMap((l) => (Array.isArray(l.sources) ? (l.sources as unknown[]) : [])),
    ...(Array.isArray(pack.sources) ? (pack.sources as unknown[]) : []),
  ];

  put(
    out,
    'reports',
    mergeKeyed([...layers.map((l) => entries(l, 'reports')), entries(pack, 'reports')], byId),
  );

  const ownTax = section(pack, 'tax');
  const layerTaxes = layers
    .map((l) => section(l, 'tax'))
    .filter((t): t is Entry => t !== undefined);
  if (ownTax !== undefined || (isLayer && layerTaxes.length > 0)) {
    const tax: Entry = ownTax !== undefined ? { ...ownTax } : { regime: layerTaxes[0]?.regime };
    const all = [...layerTaxes, ownTax];
    put(
      tax,
      'codes',
      mergeKeyed(
        all.map((t) => entries(t, 'codes')),
        byCode,
      ),
    );
    put(
      tax,
      'exemptions',
      mergeKeyed(
        all.map((t) => entries(t, 'exemptions')),
        byId,
      ),
    );
    put(
      tax,
      'taxClasses',
      mergeKeyed(
        all.map((t) => entries(t, 'taxClasses')),
        byId,
      ),
    );
    put(
      tax,
      'regions',
      mergeKeyed(
        all.map((t) => entries(t, 'regions')),
        byCode,
      ),
    );
    const foreignLists = layerTaxes.map((t) => entries(t, 'foreign'));
    if (isLayer) foreignLists.push(entries(ownTax, 'foreign'));
    const foreign = (mergeKeyed(foreignLists, byCountryAndClass) ?? []).filter(
      (f) => f.country !== ownCountry,
    );
    put(tax, 'foreign', foreign.length > 0 || isLayer ? foreign : undefined);
    out.tax = tax;
  }

  const ownInvoice = section(pack, 'invoice');
  const layerInvoices = layers
    .map((l) => section(l, 'invoice'))
    .filter((i): i is Entry => i !== undefined);
  if (ownInvoice !== undefined || (isLayer && layerInvoices.length > 0)) {
    const invoice: Entry = { ...ownInvoice };
    const all = [...layerInvoices, ownInvoice];
    put(
      invoice,
      'legalMentions',
      mergeKeyed(
        all.map((i) => entries(i, 'legalMentions')),
        byId,
      ),
    );
    out.invoice = invoice;
  }

  return out;
}
