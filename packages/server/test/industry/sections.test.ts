// What a module reads from the packs of a company (Q48.813; docs/design/part-48.md D13): a company that
// deals in two kinds of units has two packs, and what belongs to a class comes from the pack that brought
// the class, at the version the company has.
import type { RawLayer } from '@erp/config';
import { loadConfigInput } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { defineSection, type IndustryPack, type Section } from '@erp/industry-packs';
import { samplePack } from '@erp/industry-packs/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { packLayer } from '../../../config/test/layers/publish.ts';
import { activePack, packSection, packSections } from '../../src/industry/index.ts';
import { countStatements } from '../support/statements.ts';
import {
  alpha,
  base,
  beta,
  changed,
  publishLayer,
  publishLayers,
  purgeWorkspaces,
  type Workspace,
  type WorkspaceOptions,
  workspace,
} from './support.ts';

const NEUTRAL = { steps: ['look'] };
const schema = (most: number) => () => z.strictObject({ steps: z.array(z.string()).max(most) });
/** A section of a module, which only these tests know. */
const buying = defineSection('buying', 'unit', schema(3), NEUTRAL);
/** One that no pack here has. */
const storage = defineSection('storage', 'unit', schema(3), NEUTRAL);

/** The sample pack for units of another kind: other keys and ids, and the same form. */
function packOf(key: string, prefix: string): IndustryPack {
  const text = JSON.stringify(samplePack()).replaceAll('"sam_', `"${prefix}_`);
  const pack = JSON.parse(text) as IndustryPack;
  return {
    ...pack,
    ...{ key, prefix },
    fields: pack.fields.map((field) => ({ ...field, id: newId() })),
  };
}
const layerOf = (pack: IndustryPack, sections: Record<string, unknown>): RawLayer =>
  packLayer({ ...pack, sections }, `p_${newId().replaceAll('-', '').slice(-12)}`, [alpha, beta]);

const steps = (...names: string[]) => ({ steps: names });
/** The pack the company had first, and the one it took later, which is active. */
const former = layerOf(samplePack(), { buying: steps('measure', 'weigh') });
const active = layerOf(packOf('other', 'oth'), { buying: steps('wash') });
/** As `former`, without the section. */
const silent = layerOf(samplePack(), { suppliers: { register: [] } });
/** A later version of `former`, which no company here has. */
const later = changed(former, 2, (copy) => {
  copy.pack = { ...(copy.pack as IndustryPack), sections: { buying: steps('later') } };
});

beforeAll(async () => {
  await publishLayers(former, active, silent);
  await publishLayer(later);
});
afterEach(() => vi.restoreAllMocks());
afterAll(() => purgeWorkspaces());

const withPacks = (...packs: RawLayer[]): Promise<Workspace> =>
  workspace({ layers: [base, alpha, beta, ...packs], people: [] } satisfies WorkspaceOptions);

describe('the section of a class', () => {
  let both: Workspace;
  let quiet: Workspace;
  beforeAll(async () => {
    both = await withPacks(former, active);
    quiet = await withPacks(silent, active);
  });
  const of = (w: Workspace, classKey: string) => packSection(w, buying, { classKey });

  it('section: a class of the active pack has what that pack says', async () => {
    expect((await activePack(both))?.key).toBe('other');
    expect(await of(both, 'oth_lift')).toEqual(steps('wash'));
  });

  it('section: a class of the earlier pack has what the earlier pack says', async () => {
    expect(await of(both, 'sam_lift')).toEqual(steps('measure', 'weigh'));
  });

  it('section: the earlier pack has none, and it is the neutral value, not that of the active pack', async () => {
    expect(await of(quiet, 'sam_lift')).toEqual(NEUTRAL);
    expect(await of(quiet, 'oth_lift')).toEqual(steps('wash'));
  });

  it('section: a class that is retired keeps what its pack says', async () => {
    const pack = structuredClone(samplePack());
    const retired = layerOf(
      {
        ...pack,
        unit: pack.unit && {
          ...pack.unit,
          classes: pack.unit.classes.map((c) => ({ ...c, retired: true })),
        },
      },
      { buying: steps('measure') },
    );
    await publishLayer(retired);
    expect(await of(await withPacks(retired, active), 'sam_lift')).toEqual(steps('measure'));
  });

  it("section: a class of the company's own counts as the active pack's", async () => {
    for (const own of ['x_thing', 'thing', 'samovar', 'other_lift']) {
      expect(await of(both, own), own).toEqual(steps('wash'));
    }
  });

  it("section: `'*'` is the active pack's", async () => {
    expect(await of(both, '*')).toEqual(steps('wash'));
  });

  it("section: without a class it is the active pack's, by the key of a section too", async () => {
    expect(await packSection(both, buying)).toEqual(steps('wash'));
    expect(await packSection(quiet, 'suppliers', { classKey: 'sam_lift' })).toEqual({
      register: [],
    });
    expect(await packSection(quiet, 'suppliers')).toEqual({});
    await expect(packSection(quiet, 'toString')).rejects.toThrow(TypeError);
  });

  it('section: without a pack it is the neutral value', async () => {
    const w = await withPacks();
    expect(await activePack(w)).toBeNull();
    expect(await packSection(w, buying)).toEqual(NEUTRAL);
    expect(await of(w, 'sam_lift')).toEqual(NEUTRAL);
  });

  it('section: it is that of the pinned version, not of the newest, and asks for the version alone', async () => {
    const w = await withPacks(former);
    const next = await withPacks(later);
    expect(await of(w, 'sam_lift')).toEqual(steps('measure', 'weigh'));
    expect(await of(next, 'sam_lift')).toEqual(steps('later'));
    const reading = await countStatements(async () => void (await packSections(w, buying)));
    const loading = await countStatements(async () => void (await loadConfigInput(w.tenantId)));
    expect(reading).toBe(loading);
  });

  it('section: a stored value that no longer fits is the neutral value, and is reported once', async () => {
    const stored = layerOf(samplePack(), { buying: steps('a', 'b', 'c') });
    await publishLayer(stored);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const [w, second] = [await withPacks(stored), await withPacks(stored, active)];
    expect(await packSection(w, buying)).toEqual(steps('a', 'b', 'c'));
    const narrower: Section<typeof NEUTRAL> = defineSection('buying', 'unit', schema(2), NEUTRAL);
    const broken: Section<typeof NEUTRAL> = {
      ...narrower,
      schema: () => {
        throw new Error('no schema');
      },
    };
    for (const section of [narrower, broken]) {
      log.mockClear();
      expect(await packSection(w, section)).toEqual(NEUTRAL);
      expect(await packSection(w, section)).toEqual(NEUTRAL);
      expect(await packSection(second, section, { classKey: 'sam_lift' })).toEqual(NEUTRAL);
      const { templateId } = stored;
      expect(log.mock.calls.map(([line]) => JSON.parse(String(line)))).toEqual([
        { msg: 'industry.section', templateId, version: 1, section: 'buying' },
      ]);
    }
  });

  it('section: nothing of another company, and nobody can change what companies share', async () => {
    const w = await withPacks(former);
    expect(await of(w, 'oth_lift')).toEqual(steps('measure', 'weigh'));
    expect(JSON.stringify(await packSections(w, buying))).not.toContain('wash');
    const shared = await of(w, 'sam_lift');
    expect(() => shared.steps.push('mine')).toThrow(TypeError);
    expect(await of(both, 'sam_lift')).toEqual(steps('measure', 'weigh'));
  });
});

describe('the section in every pack', () => {
  it('sections: the active pack first, then from the newest to the oldest', async () => {
    const third = layerOf(packOf('third', 'thi'), { buying: steps('third') });
    await publishLayer(third);
    const w = await withPacks(former, third, active);
    expect(await packSections(w, buying)).toEqual([
      { pack: 'other', value: steps('wash') },
      { pack: 'third', value: steps('third') },
      { pack: 'sample', value: steps('measure', 'weigh') },
    ]);
  });

  it('sections: a pack without it is left out', async () => {
    const w = await withPacks(silent, active);
    expect(await packSections(w, buying)).toEqual([{ pack: 'other', value: steps('wash') }]);
  });

  it('sections: no pack has it, or there is no pack, and there is none', async () => {
    expect(await packSections(await withPacks(former, active), storage)).toEqual([]);
    expect(await packSections(await withPacks(), buying)).toEqual([]);
  });
});
