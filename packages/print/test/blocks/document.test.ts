// `print.document` and `documentParts`: settings and their defaults, the root need, and header,
// body and footer walked separately with a page number in the body left out.
import type { BlockNode } from '@erp/config';
import { describe, expect, it } from 'vitest';
import { documentParts, printDocument } from '../../src/blocks/index.ts';
import type { DocNode } from '../../src/model.ts';
import { buildTree } from '../../src/walk.ts';
import { F, fakeCtx, INV1, INVOICE, printWalk, SCOPE } from './fake-ctx.ts';

const ok = (s: unknown) => printDocument.settings.safeParse(s).success;
const margins = (m: Partial<Record<'top' | 'end' | 'bottom' | 'start', number>>) => ({
  typeId: INVOICE,
  marginsMm: { top: 20, end: 15, bottom: 20, start: 15, ...m },
});

function node(id: string, type: string, settings: object = {}, more: Partial<BlockNode> = {}) {
  return { id, type, v: 1, settings: settings as BlockNode['settings'], ...more } as BlockNode;
}

describe('print.document settings', () => {
  it('fills the defaults: A4, portrait, margins 20, 15, 20, 15', () => {
    expect(printDocument.settings.parse({ typeId: INVOICE })).toEqual({
      typeId: INVOICE,
      paper: 'A4',
      orientation: 'portrait',
      marginsMm: { top: 20, end: 15, bottom: 20, start: 15 },
    });
    expect(printDocument.slots).toEqual(['header', 'body', 'footer']);
    expect(
      printDocument.settings.parse({ typeId: INVOICE, marginsMm: { top: 5 } }).marginsMm,
    ).toEqual({ top: 5, end: 15, bottom: 20, start: 15 });
  });

  it('accepts every paper, orientation, margins 0 to 50 and the optional members', () => {
    for (const paper of ['A4', 'A5', 'Letter', 'Legal']) {
      expect(ok({ typeId: INVOICE, paper, orientation: 'landscape' })).toBe(true);
    }
    expect(ok(margins({ top: 0, end: 50, bottom: 0, start: 50 }))).toBe(true);
    expect(
      ok({
        typeId: INVOICE,
        legal: true,
        fileName: { en: 'Invoice', nl: 'Factuur' },
        accent: '#1A2b3c',
      }),
    ).toBe(true);
  });

  it('refuses a bad type id, paper, orientation, margin, file name or accent', () => {
    expect(ok({})).toBe(false);
    expect(ok({ typeId: 'invoice' })).toBe(false);
    expect(ok({ typeId: 'A0000000-0000-4000-8000-00000000000F' })).toBe(false);
    expect(ok({ typeId: INVOICE, paper: 'A3' })).toBe(false);
    expect(ok({ typeId: INVOICE, orientation: 'sideways' })).toBe(false);
    expect(ok(margins({ top: -1 }))).toBe(false);
    expect(ok(margins({ start: 51 }))).toBe(false);
    expect(ok({ typeId: INVOICE, fileName: {} })).toBe(false);
    expect(ok({ typeId: INVOICE, accent: '#abc' })).toBe(false);
    expect(ok({ typeId: INVOICE, accent: 'red' })).toBe(false);
    expect(ok({ typeId: INVOICE, legal: 'yes' })).toBe(false);
  });
});

describe('print.document', () => {
  const settings = printDocument.settings.parse({ typeId: INVOICE });

  it('needs the printed record itself', () => {
    expect(printDocument.needs?.(settings, SCOPE)).toEqual([
      { source: 'records', kind: 'record', typeId: INVOICE, id: INV1, fields: [] },
    ]);
    expect(printDocument.needs?.(settings, { user: { id: null }, now: SCOPE.now })).toEqual([]);
  });

  it('prints the body as a stack', () => {
    const body: DocNode[] = [{ kind: 'divider' }];
    expect(
      printDocument.print(settings, fakeCtx(), { header: [{ kind: 'pageBreak' }], body }),
    ).toEqual({ kind: 'stack', children: body });
  });
});

describe('documentParts', () => {
  const root = node(
    'root',
    'print.document',
    { typeId: INVOICE, paper: 'Letter' },
    {
      slots: {
        header: [
          node('h1', 'print.text', { text: { en: 'ACME' } }),
          node('h2', 'print.pageNumber'),
        ],
        body: [
          node('b1', 'print.field', { fieldId: F.number }),
          node('b2', 'print.pageNumber'),
          node(
            'b3',
            'print.columns',
            { widths: [1, 1] },
            {
              slots: { c1: [node('b4', 'print.pageNumber')], c2: [node('b5', 'print.divider')] },
            },
          ),
          node('b6', 'print.spacer', { mm: 0 }),
        ],
      },
    },
  );

  it('walks header, body and footer separately', () => {
    const parts = documentParts(root, printWalk(), fakeCtx());
    expect(parts?.settings).toEqual({
      typeId: INVOICE,
      paper: 'Letter',
      orientation: 'portrait',
      marginsMm: { top: 20, end: 15, bottom: 20, start: 15 },
    });
    expect(parts?.header).toEqual({
      kind: 'stack',
      children: [
        { kind: 'text', text: 'ACME' },
        { kind: 'pageNumber', text: 'Page {page} of {pages}' },
      ],
    });
    expect(parts?.footer).toBeNull();
    expect(parts?.body).toEqual({
      kind: 'stack',
      children: [
        { kind: 'field', label: 'Number', value: 'INV-0042' },
        {
          kind: 'columns',
          widths: [1, 1],
          children: [
            { kind: 'stack', children: [] },
            { kind: 'stack', children: [{ kind: 'divider' }] },
          ],
        },
      ],
    });
  });

  it('leaves a page number in the body out with a placement notice, at any depth', () => {
    const parts = documentParts(root, printWalk(), fakeCtx());
    expect(parts?.notices).toEqual([
      { nodeId: 'b2', type: 'print.pageNumber', reason: 'placement' },
      { nodeId: 'b4', type: 'print.pageNumber', reason: 'placement' },
      { nodeId: 'b6', type: 'print.spacer', reason: 'migrate' },
    ]);
  });

  it('prints a footer and an empty body', () => {
    const r = node(
      'r',
      'print.document',
      { typeId: INVOICE },
      {
        slots: { footer: [node('f1', 'print.pageNumber')] },
      },
    );
    const parts = documentParts(r, printWalk(), fakeCtx());
    expect(parts?.body).toEqual({ kind: 'stack', children: [] });
    expect(parts?.header).toBeNull();
    expect(parts?.footer).toEqual({
      kind: 'stack',
      children: [{ kind: 'pageNumber', text: 'Page {page} of {pages}' }],
    });
    expect(parts?.notices).toEqual([]);
  });

  it('is null for another root or settings that do not migrate', () => {
    expect(
      documentParts(node('x', 'print.text', { text: { en: 'x' } }), printWalk(), fakeCtx()),
    ).toBeNull();
    expect(
      documentParts(node('d', 'print.document', { typeId: 'x' }), printWalk(), fakeCtx()),
    ).toBeNull();
    expect(
      documentParts(
        { ...node('d', 'print.document', { typeId: INVOICE }), v: 2 },
        printWalk(),
        fakeCtx(),
      ),
    ).toBeNull();
  });

  it('matches the walk of the whole tree for the body when no page number is in it', () => {
    const r = node(
      'r',
      'print.document',
      { typeId: INVOICE },
      {
        slots: { body: [node('b', 'print.field', { fieldId: F.total })] },
      },
    );
    const parts = documentParts(r, printWalk(), fakeCtx());
    expect(buildTree(r, printWalk(), fakeCtx()).tree).toEqual({
      kind: 'stack',
      children: [parts?.body],
    });
  });
});
