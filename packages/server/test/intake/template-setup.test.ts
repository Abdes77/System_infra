// The hints of the templates at run time (`src/intake/template-setup.ts`), and that the client's
// deployed function holds those of the CRM template.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildFunctions } from '../../../../tools/build/functions.mjs';
import { templatesDir } from '../../../../tools/seed/templates.mjs';
import { setTemplateSetup, templateHintsOf } from '../../src/intake/template-setup.ts';

/** What the module starts with, for the files after this one. */
afterEach(() => {
  setTemplateSetup({});
  vi.restoreAllMocks();
});

const json = (path: string) => JSON.parse(readFileSync(join(templatesDir, path), 'utf8'));
const pin = (templateId: string) => ({ templateId, version: 1 });
const setup = (types: object) => ({ version: 1, types });

describe('hints:', () => {
  it('gives the registered hints of a pinned template', () => {
    const { version: _, types } = json('crm/intake/setup.json');
    const { id } = json('crm/template.json');
    setTemplateSetup({ [id]: json('crm/intake/setup.json') });
    expect(templateHintsOf([pin(id)])).toEqual({ types });
    expect(types.deal.stage).toBeDefined();
  });

  it('gives none for an unknown template, and before anything is registered', () => {
    expect(templateHintsOf([pin('a')])).toEqual({ types: {} });
    setTemplateSetup({ a: setup({ thing: { tags: 'tags' } }) });
    for (const id of ['b', '__proto__', 'constructor']) {
      expect(templateHintsOf([pin(id)])).toEqual({ types: {} });
    }
    expect(templateHintsOf([])).toEqual({ types: {} });
  });

  it('joins the hints of all pins; the first that names a record type wins', () => {
    setTemplateSetup({
      a: setup({ thing: { tags: 'first' } }),
      b: setup({ thing: { tags: 'second', owner: 'owner' }, other: { tags: 'more' } }),
    });
    const [first, second] = [{ tags: 'first' }, { tags: 'second', owner: 'owner' }];
    const other = { tags: 'more' };
    expect(templateHintsOf([pin('a'), pin('b')])).toEqual({ types: { thing: first, other } });
    expect(templateHintsOf([pin('b'), pin('a')])).toEqual({ types: { thing: second, other } });
  });

  it('leaves a broken entry out with one log line that has none of its text', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const broken = setup({ thing: { tags: 'NOT A KEY', secret: 'text' } });
    expect(() =>
      setTemplateSetup({ a: broken, b: setup({ other: { tags: 'tags' } }) }),
    ).not.toThrow();
    expect(templateHintsOf([pin('a'), pin('b')])).toEqual({ types: { other: { tags: 'tags' } } });
    expect(log.mock.calls).toEqual([['intake.template_setup_invalid', { templateId: 'a' }]]);
    log.mockClear();
    for (const data of [null, 7, [], 'text', undefined, { version: 2, types: {} }]) {
      setTemplateSetup({ a: data });
      expect(templateHintsOf([pin('a')])).toEqual({ types: {} });
    }
    expect(log).toHaveBeenCalledTimes(6);
  });

  it('bundled: the function of the client holds the hints of the CRM template', async () => {
    const outDir = mkdtempSync(join(tmpdir(), 'erp-template-setup-'));
    try {
      const { metafile } = await buildFunctions({ app: 'client', functionsOnly: true, outDir });
      const held = Object.values(metafile.outputs).flatMap(({ inputs }) =>
        Object.entries(inputs)
          .filter(([path]) => path.endsWith('templates/crm/intake/setup.json'))
          .map(([, { bytesInOutput }]) => bytesInOutput),
      );
      expect(held).toHaveLength(1);
      expect(held[0]).toBeGreaterThan(100);
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  }, 60_000);
});
