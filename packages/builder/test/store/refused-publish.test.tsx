// A refused publish: the draft is loaded again, and the words name the field as the draft just
// loaded calls it. Every other refusal is said without those words.
import type { ConfigDoc } from '@erp/config';
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { allGrants } from '../../src/access.ts';
import type { DraftSource, DraftState, DraftStore } from '../../src/index.tsx';
import { objectName, useDraftStore } from '../../src/store.ts';
import { i18n, type Mounted, mount } from '../forms/helpers.tsx';

const id = (n: number) => `0190f600-0000-7000-8000-${String(n).padStart(12, '0')}`;
const TYPE = id(1);
const FIELD = id(2);

const state = (rev: number, name: string): DraftState => ({
  open: true,
  baseVersion: 1,
  rev,
  doc: {
    schemaVersion: 1,
    objects: [
      {
        id: TYPE,
        kind: 'record_type',
        key: 'item',
        rev: 1,
        body: { name: { en: 'Item' }, pluralName: { en: 'Items' }, storage: 'json' },
      },
      {
        id: FIELD,
        kind: 'field',
        key: 'x_total',
        rev: 1,
        body: { typeId: TYPE, type: 'number', name: { en: name }, order: 10 },
      },
    ],
  } as ConfigDoc,
  layers: [],
  issues: [],
  grants: allGrants(),
});

const REFUSED = Object.assign(new Error('Invalid input'), {
  data: {
    issues: [{ path: `objects.${FIELD}`, code: 'exceeds_own_rights', message: 'field_shown' }],
  },
});

let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
});

async function open() {
  const out: { store?: DraftStore } = {};
  let loads = 0;
  const refuse = async () => {
    throw REFUSED;
  };
  const source: DraftSource = {
    load: async () => {
      loads += 1;
      return loads === 1 ? state(1, 'Total') : state(2, 'Sum');
    },
    apply: refuse,
    discard: refuse,
    publish: refuse,
  };
  function Probe() {
    out.store = useDraftStore(
      source,
      (issue, objects) =>
        `Not yours: ${objectName(objects, String(issue.path).replace('objects.', ''), i18n.language)}`,
    );
    return null;
  }
  view = mount();
  await view.render(<Probe />);
  return () => out.store as DraftStore;
}

describe('draft store: a refused publish', () => {
  it('says the words for it, with the names of the draft loaded after it', async () => {
    const store = await open();
    let published: boolean | undefined;
    await act(async () => {
      published = await store().publish();
    });
    expect(published).toBe(false);
    expect(store().state?.rev).toBe(2);
    expect(store().error).toBe(`Not yours: Sum (objects.${FIELD}: exceeds_own_rights)`);
  });

  it('a refused change is said as the server says it', async () => {
    const store = await open();
    let applied: boolean | undefined;
    await act(async () => {
      applied = await store().applyOps([{ op: 'remove', id: FIELD }]);
    });
    expect(applied).toBe(false);
    expect(store().error).toBe(`Invalid input (objects.${FIELD}: exceeds_own_rights)`);
  });
});
