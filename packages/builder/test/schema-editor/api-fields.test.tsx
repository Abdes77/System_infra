// The field editor on fields made through the API, with what the editor does not offer yet: the
// types `multiReference` and `attachment` and the options `unique`, `onDelete` and `autoNumber`.
// Such a field opens in edit mode with its type's catalog name, and a changed name keeps them all.
import type { DraftOp, FieldBody } from '@erp/config';
import { stackIssues } from '@erp/config';
import { afterEach, describe, expect, it } from 'vitest';
import { draftOf, fieldBody } from '../../src/schema-editor/model.ts';
import { click, type Mounted, setValue } from '../forms/helpers.tsx';
import {
  buttonText,
  byName,
  COMPANY,
  id,
  layer,
  live,
  memorySource,
  openSection,
  settle,
} from './helpers.tsx';

const RELATED = id(720);
const FILES = id(721);
const PARENT = id(722);
const NUMBER = id(723);

const bodies: Record<string, { key: string; body: FieldBody }> = {
  [RELATED]: {
    key: 'x_related',
    body: {
      typeId: COMPANY,
      type: 'multiReference',
      name: { en: 'Related' },
      order: 20,
      targetTypeId: COMPANY,
      onDelete: 'block',
    },
  },
  [FILES]: {
    key: 'x_files',
    body: { typeId: COMPANY, type: 'attachment', name: { en: 'Files' }, order: 30 },
  },
  [PARENT]: {
    key: 'x_parent',
    body: {
      typeId: COMPANY,
      type: 'reference',
      name: { en: 'Parent' },
      order: 40,
      targetTypeId: COMPANY,
      onDelete: 'block',
      unique: true,
    },
  },
  [NUMBER]: {
    key: 'x_number',
    body: {
      typeId: COMPANY,
      type: 'text',
      name: { en: 'Number' },
      order: 50,
      required: true,
      autoNumber: { prefix: 'C-', digits: 5 },
    },
  },
};

/** A memory source whose draft already holds the four fields, as the API would have made them. */
async function sourceWithFields() {
  const source = memorySource();
  const ops: DraftOp[] = Object.entries(bodies).map(([fieldId, { key, body }]) => ({
    op: 'add',
    object: { id: fieldId, kind: 'field', key, body },
  }));
  await source.apply(source.state(), ops);
  source.calls.length = 0;
  expect(stackIssues({ layers: [layer], doc: source.state().doc })).toEqual([]);
  return source;
}

let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
});

const form = (host: HTMLElement) => host.querySelector('[data-slot="field-form"]') as HTMLElement;

async function openCompany() {
  const opened = await openSection('data', await sourceWithFields());
  view = opened.view;
  await click(opened.host.querySelector('[data-slot="type-list"] [data-type-key="company"]'));
  await settle();
  return opened;
}

describe('fields made through the API in the field editor', () => {
  const cases = [
    [RELATED, 'Related', 'References to several records'],
    [FILES, 'Files', 'Files'],
    [PARENT, 'Parent', 'Reference to a record'],
    [NUMBER, 'Number', 'Text'],
  ] as const;

  for (const [fieldId, name, typeName] of cases) {
    it(`opens ${name} in edit mode with its type's name, and a new name keeps its options`, async () => {
      const { host, source } = await openCompany();
      await click(byName(host, `Change field ${name}`));
      const f = form(host);
      expect(f.getAttribute('data-mode')).toBe('edit');
      expect(f.querySelector('[data-slot="field-key"]')?.textContent).toBe(bodies[fieldId]?.key);
      const shown = [...f.querySelectorAll('dd')].map((d) => d.textContent);
      expect(shown).toContain(typeName);
      await setValue(f.querySelector('input[aria-label="Text in en"]'), `${name} renamed`);
      await click(buttonText(f, 'Save field'));
      await settle();
      expect(source.calls).toHaveLength(1);
      const after = live(source).find((o) => o.id === fieldId) as { body: FieldBody };
      expect(after.body).toEqual({ ...bodies[fieldId]?.body, name: { en: `${name} renamed` } });
      expect(stackIssues({ layers: [layer], doc: source.state().doc })).toEqual([]);
    });
  }

  it('still offers neither multiReference nor attachment for a new field', async () => {
    const { host } = await openCompany();
    await click(buttonText(host, 'Add a field'));
    const types = [...form(host).querySelectorAll('select option')].map((o) =>
      o.getAttribute('value'),
    );
    expect(types).toContain('reference');
    expect(types).not.toContain('multiReference');
    expect(types).not.toContain('attachment');
  });
});

describe('fieldBody on an edit', () => {
  it('spreads the previous body: target, unique, onDelete and autoNumber stay', () => {
    for (const { key, body } of Object.values(bodies)) {
      const draft = { ...draftOf(key, body), name: { en: 'Changed' } };
      expect(fieldBody(COMPANY, draft, 999, body)).toEqual({ ...body, name: { en: 'Changed' } });
    }
  });
});
