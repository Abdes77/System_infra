// `email.document` and `emailParts`: settings, the subject's formula needs, the body walked in
// the e-mail's scope, and an e-mail about no record.
import type { BlockNode } from '@erp/config';
import { describe, expect, it } from 'vitest';
import { emailDocument, emailParts, emailScope } from '../../src/blocks/index.ts';
import { collectNeeds } from '../../src/walk.ts';
import { F, fakeCtx, INV1, INVOICE, LINE, printWalk, SCOPE } from './fake-ctx.ts';

const ok = (s: unknown) => emailDocument.settings.safeParse(s).success;
const FEATURES = ['print.templates', 'print.emails'];
const NO_RECORD = { user: { id: null }, now: SCOPE.now, page: { id: INV1 } };

function node(id: string, type: string, settings: object = {}, more: Partial<BlockNode> = {}) {
  return { id, type, v: 1, settings: settings as BlockNode['settings'], ...more } as BlockNode;
}

const body = [
  node('b1', 'print.text', { text: { en: 'Hello' } }),
  node('b2', 'print.field', { fieldId: F.number }),
  node('b3', 'print.barcode', { format: 'qr', source: { fieldId: F.secret } }),
];
const root = (settings: object) => node('e', 'email.document', settings, { slots: { body } });

describe('email.document settings', () => {
  it('accepts a subject with up to 20 formulas, a type and a preheader', () => {
    expect(ok({ subject: { en: 'Your invoice' } })).toBe(true);
    const twenty = Array.from({ length: 20 }, (_, i) => `{= f${i} }`).join('');
    expect(ok({ typeId: INVOICE, subject: { en: twenty }, preheader: { en: 'Thanks' } })).toBe(
      true,
    );
    expect(ok({ subject: { en: 'x'.repeat(200) } })).toBe(true);
    expect(emailDocument.slots).toEqual(['body']);
    expect(emailDocument.feature).toBe('print.emails');
  });

  it('refuses no subject, 21 formulas, a long subject, a bad type or preheader', () => {
    expect(ok({})).toBe(false);
    expect(ok({ subject: {} })).toBe(false);
    const many = Array.from({ length: 21 }, (_, i) => `{= f${i} }`).join('');
    expect(ok({ subject: { en: many } })).toBe(false);
    expect(ok({ subject: { en: 'x'.repeat(201) } })).toBe(false);
    expect(ok({ typeId: 'invoice', subject: { en: 'x' } })).toBe(false);
    expect(ok({ subject: { en: 'x' }, preheader: { en: '' } })).toBe(false);
  });
});

describe('email.document needs and scope', () => {
  it("needs the subject's formulas on the record, every language, once each", () => {
    const s = emailDocument.settings.parse({
      typeId: INVOICE,
      subject: { en: 'Invoice {= number }', nl: 'Factuur {= number } {= total }' },
    });
    expect(emailDocument.needs?.(s, SCOPE)).toEqual([
      { source: 'formula', typeId: INVOICE, id: INV1, formula: 'number' },
      { source: 'formula', typeId: INVOICE, id: INV1, formula: 'total' },
    ]);
    const other = emailDocument.settings.parse({ typeId: LINE, subject: { en: '{= number }' } });
    expect(emailDocument.needs?.(other, SCOPE)).toEqual([]);
    const none = emailDocument.settings.parse({ subject: { en: '{= number }' } });
    expect(emailDocument.needs?.(none, SCOPE)).toEqual([]);
  });

  it('keeps the printed record only for a template of its type', () => {
    const typed = emailDocument.settings.parse({ typeId: INVOICE, subject: { en: 's' } });
    expect(emailScope(typed, SCOPE)).toBe(SCOPE);
    const untyped = emailDocument.settings.parse({ subject: { en: 's' } });
    expect(emailScope(untyped, SCOPE)).toEqual({ ...SCOPE, page: { id: INV1 } });
    const other = emailDocument.settings.parse({ typeId: LINE, subject: { en: 's' } });
    expect(emailScope(other, SCOPE)).toEqual({ ...SCOPE, page: { id: INV1 } });
    expect(emailScope(untyped, NO_RECORD)).toBe(NO_RECORD);
  });

  it('collects the needs of the body under the root', () => {
    const needs = collectNeeds(root({ typeId: INVOICE, subject: { en: '{= x }' } }), {
      ...printWalk(SCOPE, FEATURES),
    });
    expect(needs).toContainEqual({ source: 'formula', typeId: INVOICE, id: INV1, formula: 'x' });
    expect(needs).toContainEqual({
      source: 'records',
      kind: 'record',
      typeId: INVOICE,
      id: INV1,
      fields: [F.number],
    });
  });
});

describe('email.document print and emailParts', () => {
  it('prints the body as a stack', () => {
    const s = emailDocument.settings.parse({ subject: { en: 's' } });
    const children = { body: [{ kind: 'divider' as const }] };
    expect(emailDocument.print(s, fakeCtx(), children)).toEqual({
      kind: 'stack',
      children: [{ kind: 'divider' }],
    });
  });

  it('returns the settings, the body and the notices of a record e-mail', () => {
    const parts = emailParts(
      root({ typeId: INVOICE, subject: { en: 'Invoice' } }),
      printWalk(SCOPE, FEATURES),
      fakeCtx(),
    );
    expect(parts).toEqual({
      settings: { typeId: INVOICE, subject: { en: 'Invoice' } },
      body: {
        kind: 'stack',
        children: [
          { kind: 'text', text: 'Hello' },
          { kind: 'field', label: 'Number', value: 'INV-0042' },
        ],
      },
      notices: [{ nodeId: 'b3', type: 'print.barcode', reason: 'empty' }],
    });
  });

  it('prints no record without typeId: blocks that need one print empty', () => {
    const ctx = fakeCtx();
    const parts = emailParts(root({ subject: { en: 'Hello' } }), printWalk(SCOPE, FEATURES), ctx);
    expect(parts?.body).toEqual({
      kind: 'stack',
      children: [
        { kind: 'text', text: 'Hello' },
        { kind: 'field', label: '', value: '' },
      ],
    });
    expect(ctx.scope).toBe(SCOPE);
    expect(ctx.calls.formulas).toEqual([]);
  });

  it('is null for another root or settings that do not parse', () => {
    const walk = printWalk(SCOPE, FEATURES);
    expect(
      emailParts(node('d', 'print.document', { typeId: INVOICE }), walk, fakeCtx()),
    ).toBeNull();
    expect(emailParts(node('e', 'email.document', { subject: {} }), walk, fakeCtx())).toBeNull();
    expect(
      emailParts(node('e', 'email.document', { subject: { en: 's' } }, { v: 2 }), walk, fakeCtx()),
    ).toBeNull();
  });

  it('walks an empty body', () => {
    const parts = emailParts(
      node('e', 'email.document', { subject: { en: 's' } }),
      printWalk(SCOPE, FEATURES),
      fakeCtx(),
    );
    expect(parts?.body).toEqual({ kind: 'stack', children: [] });
    expect(parts?.notices).toEqual([]);
  });
});
