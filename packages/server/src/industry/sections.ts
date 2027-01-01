// What the packs of a company say to a module (docs/design/part-48.md D13, Q48.813). Everything is read
// from the pins of the published version, never from a preview, so a newer version of a pack counts once
// the company has it. What belongs to a class comes from the pack that brought the class; without a pack,
// or when that pack says nothing, the module's neutral value holds, never what another pack says.
import { deepFreeze, layersOf, loadConfigInput } from '@erp/config/server';
import type { TenantDb } from '@erp/db';
import { type IndustryPack, packRefs, SECTIONS, type Section } from '@erp/industry-packs';

/** The context of a request or of a job. */
export interface PackContext {
  db: Pick<TenantDb, 'tenantId'>;
}

/** A pack with the version that is pinned; the objects are shared between companies and frozen. */
interface PinnedPack {
  templateId: string;
  version: number;
  pack: IndustryPack;
}

/** The packs of the company, the active one first, then from the newest to the oldest. */
async function packsOf({ db }: PackContext): Promise<PinnedPack[]> {
  const { pins } = await loadConfigInput(db.tenantId);
  return (await layersOf(pins))
    .flatMap(({ templateId, version, kind, pack }) =>
      kind === 'pack' && pack !== null ? [{ templateId, version, pack }] : [],
    )
    .reverse();
}

/** The values of the sections of a pack, each read once; a pack is one object per version. */
const values = new WeakMap<IndustryPack, Map<Section, unknown>>();

/**
 * The value of a section the pack has. One that no longer fits the schema, which a later release may
 * have changed, is the neutral value, and is reported once per version of the pack.
 */
function valueIn<T>({ templateId, version, pack }: PinnedPack, section: Section<T>): T {
  const known = values.get(pack) ?? new Map<Section, unknown>();
  values.set(pack, known);
  if (!known.has(section)) {
    const read = readSection(pack, section);
    if (!read) {
      const { key } = section;
      console.error(JSON.stringify({ msg: 'industry.section', templateId, version, section: key }));
    }
    known.set(section, read ? deepFreeze(read.value) : section.neutral);
  }
  return known.get(section) as T;
}

/** Null: the stored value does not fit, or the schema could not read it. */
function readSection<T>(pack: IndustryPack, section: Section<T>): { value: T } | null {
  try {
    const parsed = section.schema(packRefs(pack)).safeParse(pack.sections[section.key]);
    return parsed.success ? { value: parsed.data } : null;
  } catch {
    return null;
  }
}

const has = ({ pack }: PinnedPack, { key }: Section): boolean => Object.hasOwn(pack.sections, key);

/** The active pack of the company as it is pinned; null: it has none. */
export async function activePack(ctx: PackContext): Promise<IndustryPack | null> {
  return (await packsOf(ctx))[0]?.pack ?? null;
}

/**
 * The value of a section for a class: of the pack that brought the class, also when another one is
 * active by now and when the class is retired. A class of the company's own and `'*'` count as the active
 * pack's, and so does a call without a class. The neutral value without a pack, and when that pack does
 * not have the section. By key the value is `unknown`; a key that no section has throws.
 */
export function packSection<T>(
  ctx: PackContext,
  section: Section<T>,
  of?: { classKey: string },
): Promise<T>;
export function packSection(
  ctx: PackContext,
  key: string,
  of?: { classKey: string },
): Promise<unknown>;
export async function packSection(
  ctx: PackContext,
  asked: Section | string,
  of?: { classKey: string },
): Promise<unknown> {
  const section = typeof asked === 'string' ? sectionOf(asked) : asked;
  const packs = await packsOf(ctx);
  // Every key a pack defines begins with its prefix.
  const from = packs.find(({ pack }) => of?.classKey.startsWith(`${pack.prefix}_`)) ?? packs[0];
  return from && has(from, section) ? valueIn(from, section) : section.neutral;
}

function sectionOf(key: string): Section {
  const section = Object.hasOwn(SECTIONS, key) ? SECTIONS[key] : undefined;
  if (!section) throw new TypeError(`no section has the key ${key}`);
  return section;
}

/**
 * The value of a section in every pack of the company that has it, by the key of the pack: the active
 * one first, then from the newest to the oldest. For a list over all classes.
 */
export async function packSections<T>(
  ctx: PackContext,
  section: Section<T>,
): Promise<{ pack: string; value: T }[]> {
  return (await packsOf(ctx))
    .filter((pinned) => has(pinned, section))
    .map((pinned) => ({ pack: pinned.pack.key, value: valueIn(pinned, section) }));
}
