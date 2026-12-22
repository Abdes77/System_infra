// Fixtures of the design pack tests: a valid pack built from the `default` pack, and a helper that
// returns a changed deep copy.
import defaultPack from '../../src/design/packs/default.json' with { type: 'json' };

export type Json = Record<string, unknown>;

/** A deep copy of the `default` pack under another key. */
export function validPack(key = 'fixture'): Json {
  const pack = structuredClone(defaultPack) as Json;
  pack.key = key;
  pack.nameKey = `common:design.packs.${key}`;
  return pack;
}

/** A valid pack changed by `edit`. */
export function packWith(
  edit: (pack: Json & { colors: { light: Json; dark: Json } }) => void,
): Json {
  const pack = validPack() as Json & { colors: { light: Json; dark: Json } };
  edit(pack);
  return pack;
}
