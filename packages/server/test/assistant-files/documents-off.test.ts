// Documents for the assistant while no reader is registered, as in production (TAS12S02, question
// D12): every document is `reading_off`, also in a workspace with `intake.documents`, and not a byte
// of it leaves the store. Only of a page kept as text its start is read, to know it for one.
import { readdirSync, readFileSync } from 'node:fs';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { documentReading } from '../../src/adapters/document-reader.ts';
import type { ObjectStore } from '../../src/adapters/object-store.ts';
import { startsAsPage } from '../../src/assistant/files/documents.ts';
import { attachmentForModel, fileForModel } from '../../src/assistant/files/index.ts';
import { addFile, fileStatus } from '../../src/assistant/files/store.ts';
import { TEXT_READ_BYTES } from '../../src/assistant/files/text.ts';
import { bytesOf, useLocalStore } from '../files/support.ts';
import {
  DOCX,
  type DocumentSpace,
  documentSpace,
  EML,
  HTML,
  madeUp,
  ON,
  PDF,
  textsOf,
} from './documents-support.ts';
import { BOTH_FEATURES, givenRow, type Space, type Upload } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

/** What was read from the store. */
const probe = vi.hoisted(() => ({ reads: [] as string[] }));
vi.mock('../../src/adapters/object-store.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/adapters/object-store.ts')>();
  return {
    ...real,
    objectStore: () => {
      const store = real.objectStore();
      if (!store) return store;
      const probed: ObjectStore = Object.create(store);
      probed.read = (ref) => {
        probe.reads.push('all');
        return store.read(ref);
      };
      probed.readRange = (range) => {
        probe.reads.push(`${range.from}-${range.to}`);
        return store.readRange(range);
      };
      return probed;
    },
  };
});

let space: DocumentSpace;
beforeAll(async () => {
  useLocalStore();
  space = await documentSpace(ON);
}, 120_000);
beforeEach(async () => {
  await space.clear();
  probe.reads = [];
});
afterAll(() => vi.unstubAllEnvs());
afterEach(() => expect(documentReading()).toBeUndefined());

const OFF = { kind: 'other', code: 'reading_off' };
const START = `0-${TEXT_READ_BYTES}`;

/** The file by every way there is, with and without the key; it answers what was read of it. */
async function expectOff(spec: Partial<Upload>, label: string): Promise<string[]> {
  probe.reads = [];
  const id = await space.upload(spec);
  const held = await space.attached(spec);
  for (const features of [ON, BOTH_FEATURES]) {
    const ctx = space.as(features);
    const told = { state: 'unreadable', kind: 'document', code: 'reading_off' };
    const nothing = { pages: null, lines: null, notices: [] };
    expect(await addFile(ctx, id), label).toMatchObject({ ...told, ...nothing });
    expect(await fileStatus(ctx, id), label).toMatchObject({ ...told, ...nothing });
    expect(await fileForModel(ctx, id), label).toEqual(OFF);
    expect(await attachmentForModel(ctx, held), label).toEqual(OFF);
  }
  expect(await space.call('add', id)).toEqual({
    state: 'unreadable',
    kind: 'document',
    code: 'reading_off',
  });
  expect(await space.call('get', id)).toMatchObject({ code: 'reading_off', pages: null });
  expect(await givenRow(space.ws as unknown as Space, id)).toMatchObject({
    kind: 'document',
    lines: null,
    notices: [],
  });
  return probe.reads;
}

describe('without a reader', () => {
  it('each document kind is reading_off and no byte is read, own upload and attachment', async () => {
    const kinds: [string, string, string][] = [
      ['clean-01.pdf', PDF, 'offer.pdf'],
      ['clean-07.docx', DOCX, 'offer.docx'],
      ['text-16.eml', EML, 'mail.eml'],
      ['clean-09.html', HTML, 'page.html'],
    ];
    for (const [file, contentType, name] of kinds) {
      expect(await expectOff({ contentType, name, bytes: madeUp(file) }, name), name).toEqual([]);
    }
  }, 60_000);

  it('the other kinds of documents stay kind_not_readable', async () => {
    const office = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
    for (const contentType of [
      office,
      'application/vnd.oasis.opendocument.text',
      'application/msword',
    ]) {
      const id = await space.upload({ contentType, bytes: bytesOf('PK') });
      expect(await addFile(space.as(ON), id)).toMatchObject({
        kind: 'document',
        code: 'kind_not_readable',
      });
    }
    expect(probe.reads).toEqual([]);
  });

  it('a page kept as text is reading_off, by its name and by its first characters', async () => {
    const hidden = bytesOf('<p style="display:none">KTAS12-HIDDEN</p>');
    for (const name of ['page.html', 'PAGE.HTM', 'page.html.txt', 'page.htm.csv']) {
      const contentType = name.endsWith('csv') ? 'text/csv' : 'text/plain';
      expect(await expectOff({ contentType, name, bytes: hidden }, name), name).toEqual([]);
    }
    // Its start is read once for the own upload, then the row knows it, and at each call for the
    // attachment, of which nothing is kept.
    const bytes = bytesOf('\uFEFF \n<!-- a --><?xml version="1.0"?><!-- b --><HTML><p hidden>x');
    for (const contentType of ['text/plain', 'text/csv']) {
      expect(await expectOff({ contentType, bytes }, contentType)).toEqual([START, START, START]);
    }
  }, 60_000);

  it('a page is known behind everything that may stand before it', () => {
    const pages = [
      '<!doctype html>',
      '<!DOCTYPE\n HTML PUBLIC "x">',
      '<html lang="en">',
      '\t\r\n <HeAd>',
      '<body>',
      '<!--><html>',
      '<!---><html>',
      '<!-- > --!><html>',
      '<!-- one -->\n<!-- two --><body>',
      '<?XML version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>',
    ];
    for (const page of pages) expect(startsAsPage(bytesOf(page), true), page).toBe(true);
    const utf16 = Buffer.from('\uFEFF<html>', 'utf16le');
    expect(startsAsPage(utf16, true)).toBe(true);
    // The comment goes on where the bytes were cut: what follows it is not known.
    expect(startsAsPage(bytesOf('<!-- long'), false)).toBe(true);
    expect(startsAsPage(bytesOf('<!-- long'), true)).toBe(false);
    const many = bytesOf('<!-- -->'.repeat(130_000));
    const start = performance.now();
    expect(startsAsPage(many, true)).toBe(false);
    expect(performance.now() - start).toBeLessThan(1000);
  });

  it('plain text that only speaks of html stays text', async () => {
    const texts = [
      'Our page starts with <html> and <!doctype html>.',
      '"<html>"',
      '<p>one tag</p>',
      '<!-- a remark --> then text',
      '<?xml version="1.0"?><invoice/>',
      '',
    ];
    for (const text of texts) {
      expect(startsAsPage(bytesOf(text), true), text).toBe(false);
      const id = await space.upload({ name: 'about-html.txt', bytes: bytesOf(text) });
      await addFile(space.as(BOTH_FEATURES), id);
      const file = textsOf(await fileForModel(space.as(BOTH_FEATURES), id));
      expect(file).toMatchObject({ kind: 'text', count: text ? 1 : 0, notices: [] });
    }
  });

  it('no source can start the reader', () => {
    const root = new URL('../../../../', import.meta.url);
    const adapter = 'packages/server/src/adapters/document-reader.ts';
    const sources = ['packages', 'apps'].flatMap((folder) =>
      readdirSync(new URL(`${folder}/`, root)).flatMap((name) => {
        if (name === 'intake-docs') return [];
        const src = `${folder}/${name}/src/`;
        try {
          return readdirSync(new URL(src, root), { recursive: true, encoding: 'utf8' })
            .filter((file) => /\.[cm]?[jt]sx?$/.test(file) && !/\.(test|spec)\./.test(file))
            .map((file) => src + file);
        } catch {
          return []; // No folder of sources.
        }
      }),
    );
    expect(sources).toContain(adapter);
    expect(sources.length).toBeGreaterThan(1000);
    for (const file of sources) {
      const text = readFileSync(new URL(file, root), 'utf8');
      if (!/intake-docs|registerDocumentReading|processRunner/.test(text)) continue;
      expect(text, file).not.toMatch(/intake-docs\/(src\/)?process|\bprocessRunner\b/);
      if (file !== adapter) expect(text, file).not.toContain('registerDocumentReading');
      // Every module path of the package belongs to a statement that takes only types.
      const mentions = text.match(/['"]@erp\/intake-docs[^'"]*['"]/g) ?? [];
      const typed =
        text.match(/^(import|export) type\s[^;'"]*['"]@erp\/intake-docs[^'"]*['"]/gm) ?? [];
      expect(typed.length, file).toBe(mentions.length);
    }
  }, 30_000);
});
