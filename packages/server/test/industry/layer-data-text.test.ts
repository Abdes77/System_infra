// The sentence of a refused rollback (configuration.md §7.15; design part 48, D2): which one for which
// layer, in whose language, and that everybody who hands such a refusal on to a person makes it.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { RawLayer } from '@erp/config';
import { commitVersion, getPublished, type LayerData, LayerHasDataError } from '@erp/config/server';
import { ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { insertRawRecord } from '@erp/records/testing';
import { describe, expect, it } from 'vitest';
import {
  changed,
  objectOf,
  ownSamples,
  pinOf,
  publishLayer,
} from '../../../config/test/layers/publish.ts';
import { layerHasDataText } from '../../src/industry/index.ts';
import { testApp } from '../../src/testing.ts';
import { crmWorkspace, type Member } from '../procedures/support.ts';

const orders: LayerData = {
  ...{ key: 'orders', name: { en: 'Orders', sv: 'Order' }, kind: 'module', count: 12 },
};
const machines: LayerData = {
  ...{ key: 'machines', name: { en: 'Machines' }, kind: 'pack', count: 14 },
};
const said = (layer: LayerData, languages?: string[]): (string | undefined)[] =>
  (layerHasDataText(new LayerHasDataError([layer]), languages) as LayerHasDataError).issues.map(
    (issue) => issue.message,
  );

describe('the sentence of a refused rollback', () => {
  it('sentence: a module', () => {
    const sentence = (count: string) =>
      `You cannot go back to this version. It is from before Orders was added, and it has ${count}. Choose a later version, or switch Orders off. Nothing is deleted then.`;
    expect(said(orders)).toEqual([sentence('12 entries')]);
    expect(said({ ...orders, count: 1 })).toEqual([sentence('1 entry')]);
    expect(said({ ...orders, count: 1000 })).toEqual([sentence('1,000 entries')]);
    expect(said({ ...orders, count: 1001 })).toEqual([sentence('more than 1,000 entries')]);
  });

  it('sentence: a lowered module', () => {
    const lowered = { ...orders, lowered: true as const };
    expect(said(lowered)).toEqual([
      'You cannot go back to this version. It has no place for 12 entries of Orders. Choose a later version.',
    ]);
    // To choose a pack again that is still there would not help.
    expect(said({ ...machines, lowered: true })).toEqual([
      'You cannot go back to this version. It has no place for 14 entries of Machines. Choose a later version.',
    ]);
  });

  it('sentence: a pack', () => {
    expect(said(machines)).toEqual([
      'Going back would hide 14 entries. Choose Machines again instead.',
    ]);
  });

  it('sentence: without a number', () => {
    expect(said({ ...orders, count: null })).toEqual([
      'You cannot go back to this version. It is from before Orders was added, and it has entries. Choose a later version, or switch Orders off. Nothing is deleted then.',
    ]);
    expect(said({ ...orders, count: null, lowered: true })).toEqual([
      'You cannot go back to this version. It has no place for some entries of Orders. Choose a later version.',
    ]);
    expect(said({ ...machines, count: null })).toEqual([
      'Going back would hide entries. Choose Machines again instead.',
    ]);
  });

  it('takes the name in the first language it has, else in English, else in any, else the key', () => {
    const nameIn = (name: Record<string, string>, ...languages: string[]) =>
      /Choose (.*) again/.exec(said({ ...machines, name }, languages)[0] ?? '')?.[1];
    const names = { en: 'Machines', sv: 'Maskiner', 'pt-BR': 'Máquinas' };
    expect(nameIn(names, 'sv-SE')).toBe('Maskiner');
    expect(nameIn(names, 'pt-BR', 'sv')).toBe('Máquinas');
    expect(nameIn(names, 'fi', 'constructor')).toBe('Machines');
    expect(nameIn({ sv: 'Maskiner' }, 'fi')).toBe('Maskiner');
    expect(nameIn({}, 'fi')).toBe('machines');
    // What a name holds is never read as a place for a value.
    expect(nameIn({ en: '{{count}} $& x' })).toBe('{{count}} $& x');
  });

  it('gives each layer its own sentence, keeps the rest and touches no other error', () => {
    const refusal = new LayerHasDataError([orders, machines]);
    const told = layerHasDataText(refusal) as LayerHasDataError;
    expect(told).toBeInstanceOf(LayerHasDataError);
    expect(told.issues.map(({ message: _message, ...issue }) => issue)).toEqual(refusal.issues);
    expect(told.issues.map((issue) => issue.path)).toEqual(['pins.orders', 'pins.machines']);
    expect(new Set(told.issues.map((issue) => issue.message)).size).toBe(2);
    expect(refusal.issues.every((issue) => issue.message === undefined)).toBe(true);
    for (const error of [new ValidationError([{ path: 'a', code: 'b' }]), new Error('x'), null]) {
      expect(layerHasDataText(error)).toBe(error);
    }
  });
});

const CALLERS = [
  'packages/server-admin/src/config/upgrade.ts',
  'packages/server-admin/src/fleet/rollouts/control.ts',
  'packages/server-admin/src/procedures/tenant-config.ts',
  'packages/server/src/procedures/publishing.ts',
];

it('callers: the four, and no other place rolls a configuration back', () => {
  const root = join(import.meta.dirname, '../../../..');
  const sources = ['packages', 'apps'].flatMap((folder) =>
    readdirSync(join(root, folder), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .flatMap((entry) => {
        const src = join(root, folder, entry.name, 'src');
        try {
          return readdirSync(src, { recursive: true, encoding: 'utf8' }).map((f) => join(src, f));
        } catch {
          return [];
        }
      }),
  );
  const texts = sources
    .filter((file) => /\.tsx?$/.test(file))
    .map((file) => [relative(root, file), readFileSync(file, 'utf8')] as const);
  const having = (what: RegExp) =>
    texts.filter(([, text]) => what.test(text)).map(([file]) => file);
  const own = 'packages/server/src/industry/layer-data-text.ts';
  expect(
    having(/\blayerHasDataText\(/)
      .filter((file) => file !== own)
      .sort(),
  ).toEqual(CALLERS);
  // Who takes `rollback` from the store is a caller; the others go through one of these.
  const importing = /import \{[^}]*\brollback\b[^}]*\} from '@erp\/config\/server'/;
  const rolling = having(importing);
  expect(rolling.length).toBeGreaterThan(0);
  expect(CALLERS).toEqual(expect.arrayContaining(rolling));
});

describe('builder.rollback', () => {
  it('says it in words, only to a person who may roll back', async () => {
    const { alpha } = ownSamples();
    const named: RawLayer = changed(alpha, 1, (copy) => {
      (copy.manifest as { name: object }).name = { en: 'Orders', sv: 'Order' };
    });
    await publishLayer(named);
    const ws = await crmWorkspace();
    const actor = { userId: null, staffId: null, requestId: 'layer-data-text' };
    const doc = (await getPublished(ws.db))?.doc;
    await commitVersion(ws.db, actor, {
      ...{ source: 'upgrade', expectedVersion: 1, pins: [ws.pin, pinOf(named)], doc },
    });
    const typeId = objectOf(named, 'alpha_unit').id as string;
    const type = { id: typeId, key: 'alpha_unit', storage: 'json' as const, fields: [] };
    await insertRawRecord(ws.db, typeId, {}, { id: newId(), schema: { types: [type] } });

    const app = testApp();
    const rollBack = async (m: Member) => {
      const res = await app.fetch(
        new Request(`https://${ws.host}/api/rpc/builder/rollback`, {
          method: 'POST',
          headers: {
            ...{ origin: `https://${ws.host}`, cookie: m.session.cookie },
            ...{ 'content-type': 'application/json', 'accept-language': 'sv-SE,sv;q=0.9' },
          },
          body: JSON.stringify({ json: { toVersion: 1 } }),
        }),
      );
      return { status: res.status, text: await res.text() };
    };
    const refused = await rollBack(ws.members.admin);
    expect(refused.status).toBe(422);
    expect(JSON.parse(refused.text).json).toMatchObject({
      code: 'VALIDATION',
      data: {
        issues: [
          {
            path: `pins.${named.key}`,
            code: 'layer_has_data',
            message: expect.stringContaining('from before Order was added, and it has 1 entry.'),
          },
        ],
      },
    });
    const other = await rollBack(ws.members.viewer);
    expect(other.status).toBe(403);
    expect(other.text).not.toContain('layer_has_data');
    expect(await getPublished(ws.db)).toMatchObject({ version: 2 });
  });
});
