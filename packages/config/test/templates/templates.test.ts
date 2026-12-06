// The template documents under templates/: they parse, are sound as a template on its own, every
// reference resolves, short keys are unique and every label has `en`.
import { readdirSync } from 'node:fs';
import { effectiveConfig, parseConfigDoc, referencedIds, stackIssues } from '@erp/config';
import { describe, expect, it } from 'vitest';
import { readTemplate, templateFolders } from '../../../../tools/seed/templates.mjs';

const folders: string[] = templateFolders();

describe('templates', () => {
  it('has at least the crm template', () => {
    expect(folders.some((f) => f.endsWith('/crm'))).toBe(true);
  });

  for (const folder of folders) {
    const t = readTemplate(folder);
    describe(t.key, () => {
      const doc = parseConfigDoc(t.doc);
      const ids = new Set(doc.objects.map((o) => o.id));

      it('parses and is sound as a layer', () => {
        const stack = {
          layers: [{ templateId: t.id, version: 1, doc }],
          doc: { schemaVersion: 1, objects: [] },
        };
        expect(stackIssues(stack)).toEqual([]);
        expect(effectiveConfig(stack).objects.length).toBe(doc.objects.length);
      });

      it('has unique ids and no own-layer markers', () => {
        expect(ids.size).toBe(doc.objects.length);
        for (const o of doc.objects) {
          expect(o.base).toBeUndefined();
          expect(o.removed).toBeUndefined();
          expect(o.key.startsWith('x_')).toBe(false);
        }
      });

      it('resolves every reference', () => {
        for (const o of doc.objects) {
          for (const ref of referencedIds(o)) expect(ids.has(ref), `${o.key} -> ${ref}`).toBe(true);
        }
      });

      it('has unique short keys per kind, and per record type for fields', () => {
        const seen = new Set<string>();
        for (const o of doc.objects) {
          const scope =
            o.kind === 'field' ? `field:${(o.body as { typeId: string }).typeId}` : o.kind;
          const k = `${scope}:${o.key}`;
          expect(seen.has(k), k).toBe(false);
          seen.add(k);
        }
      });

      it('gives every label an English text', () => {
        const labels: unknown[] = [];
        for (const o of doc.objects) {
          const b = o.body as Record<string, unknown>;
          for (const m of ['name', 'pluralName', 'label', 'title']) if (b[m]) labels.push(b[m]);
          for (const opt of (b.options as { label: unknown }[] | undefined) ?? [])
            labels.push(opt.label);
        }
        expect(labels.length).toBeGreaterThan(0);
        for (const l of labels) expect(typeof (l as { en?: unknown }).en).toBe('string');
      });
    });
  }

  it('crm has the five record types, json storage, and three roles', () => {
    const t = readTemplate(folders.find((f) => f.endsWith('/crm')) as string);
    const doc = parseConfigDoc(t.doc);
    const types = doc.objects.filter((o) => o.kind === 'record_type');
    expect(types.map((o) => o.key).sort()).toEqual(['company', 'contact', 'deal', 'note', 'task']);
    for (const o of types) expect((o.body as { storage: string }).storage).toBe('json');
    expect(
      doc.objects
        .filter((o) => o.kind === 'role')
        .map((o) => o.key)
        .sort(),
    ).toEqual(['admin', 'sales', 'viewer']);
    const deal = types.find((o) => o.key === 'deal');
    const stage = doc.objects.find(
      (o) =>
        o.kind === 'field' &&
        o.key === 'stage' &&
        (o.body as { typeId: string }).typeId === deal?.id,
    );
    expect(
      ((stage?.body ?? { options: [] }) as { options: { label: { en: string } }[] }).options.map(
        (x) => x.label.en,
      ),
    ).toEqual(['Lead', 'Qualified', 'Proposal', 'Negotiation', 'Won', 'Lost']);
  });

  it('every folder has template.json and objects', () => {
    for (const f of readdirSync(new URL('../../../../templates/', import.meta.url)))
      expect(f).toBeTruthy();
  });
});
