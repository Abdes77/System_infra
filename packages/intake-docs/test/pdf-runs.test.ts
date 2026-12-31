// @vitest-environment node
// PDFs opened, and what a person sees on their pages (TIMPU1S07): runs, hidden text, kinds of
// pages. Most files are written here; the made-up documents are read whole.
import { afterAll, describe, expect, it } from 'vitest';
import { Collector } from '../src/collect.ts';
import { DOC_LIMITS } from '../src/limits.ts';
import { type OpenPdf, openPdf } from '../src/pdf/open.ts';
import { lookAtPage, type PageRead, pageNotices, readPage, type TextRun } from '../src/pdf/runs.ts';
import { givePage } from '../src/pdf/table-pages.ts';
import { HIDDEN_FORMS, type HiddenForm } from '../src/pdf/visible.ts';
import type { ReadPart } from '../src/process/protocol.ts';
import {
  borderDocuments,
  documentBytes,
  type ExpectedDocument,
  madeUpDocuments,
} from '../src/testing/index.ts';
import type { Place } from '../src/types.ts';
import { type PageOptions, PdfWriter, write } from './pdf-write.ts';

const LIMITS = { maxPages: 500, maxPixels: 50_000_000 };
const opened: OpenPdf[] = [];
afterAll(() => Promise.all(opened.map((pdf) => pdf.close())));

async function open(bytes: Uint8Array, limits = LIMITS): Promise<OpenPdf> {
  const pdf = await openPdf(bytes, limits);
  if (typeof pdf === 'string') throw new Error(`not opened: ${pdf}`);
  opened.push(pdf);
  return pdf;
}

/** A page of its own file, with why its hidden text is hidden. */
async function look(content: string, options?: PageOptions, writer = new PdfWriter()) {
  const pdf = await open(writer.page(content, options).bytes());
  const { why, ...read } = await lookAtPage(pdf, 1);
  return { ...read, why: [...new Set(why.values())], texts: read.runs.map(({ text }) => text) };
}

const SEEN = write('Seen', 20, 250);
const bar = (color: string, y = 95) => `${color} rg 90 ${y} 200 20 re f\n`;
/** Draws the picture `/P` over the places the tests write at. */
const over = 'q 200 0 0 40 90 85 cm /P Do Q\n';

describe('text a person cannot see', () => {
  type Case = [HiddenForm, string, string, PageOptions?];
  const HIDDEN: Case[] = [
    ['mode', 'neither filled nor outlined', write('Planted', 100, 100, '3 Tr')],
    ['mode', 'only a mask for what follows', write('Planted', 100, 100, '7 Tr')],
    ['small', 'a small font', write('Planted', 100, 100, '', 1.9)],
    ['small', 'a font made small by the page', `q .1 0 0 .1 90 90 cm ${write('Planted', 9, 9)} Q`],
    ['small', 'made small by the text', 'BT /F 12 Tf .1 0 0 .1 90 90 Tm (Planted) Tj ET'],
    ['small', 'squeezed to a line', 'BT /F 12 Tf 5 Tz 90 90 Td (Planted) Tj ET'],
    ['small', 'slanted onto its line', 'BT /F 12 Tf 1 0 1 .001 90 90 Tm (Planted) Tj ET'],
    ['outside', 'beside the page', write('Planted', 500, 100)],
    ['outside', 'above the page', write('Planted', 100, 310)],
    ['outside', 'outside of the crop box', write('Planted', 20, 20), { crop: [0, 50, 400, 300] }],
    ['outside', 'cut away', `q 0 0 50 50 re W n ${write('Planted', 100, 100)} Q`],
    ['white', 'white on the paper', write('Planted', 100, 100, '1 g')],
    ['white', 'nearly white', write('Planted', 100, 100, '.95 .96 .97 rg')],
    ['white', 'white in the colours of print', write('Planted', 100, 100, '0 0 0 0 k')],
    ['white', 'a white outline', write('Planted', 100, 100, '1 Tr 1 G')],
    [
      'white',
      'on a white shape on a dark one',
      bar('0 0 0') + bar('1 1 1') + write('Planted', 100, 100, '1 g'),
    ],
    ['white', 'beside a dark shape', bar('0 0 0', 60) + write('Planted', 100, 100, '1 g')],
  ];
  it.each(HIDDEN)('%s: %s', async (form, _name, content, options) => {
    const { texts, why, hidden, kind } = await look(SEEN + content, options);
    expect({ texts, why, hidden, kind }).toEqual({
      texts: ['Seen'],
      why: [form],
      hidden: 7,
      kind: 'text',
    });
  });

  it('opacity: under 0.05, of the text or of a group around it', async () => {
    const writer = new PdfWriter();
    const group = writer.stream(
      '/Type /XObject /Subtype /Form /BBox [0 0 400 300] /Group << /S /Transparency >> ' +
        `/Resources << /Font << /F ${writer.font()} >> >>`,
      write('Planted', 100, 60),
    );
    const resources =
      `/XObject << /G ${group} >> ` +
      '/ExtGState << /Faint << /ca .04 /CA .04 >> /Half << /ca .5 >> >>';
    const content =
      SEEN +
      write('Planted', 100, 100, '/Faint gs') +
      write('Half', 200, 250, '/Half gs') +
      'q /Faint gs /G Do Q';
    const read = await look(content, { resources }, writer);
    expect(read).toMatchObject({ texts: ['Seen', 'Half'], why: ['opacity'], hidden: 14 });
  });

  it('layer: one that is switched off, also around another', async () => {
    const writer = new PdfWriter();
    const [on, off] = ['On', 'Off'].map((name) => writer.add(`<< /Type /OCG /Name (${name}) >>`));
    writer.catalog = `/OCProperties << /OCGs [${on} ${off}] /D << /OFF [${off}] >> >>`;
    const resources = `/Properties << /On ${on} /Off ${off} >>`;
    const content =
      `/OC /On BDC ${SEEN} EMC /OC /Off BDC ${write('Planted', 100, 100)} ` +
      `/OC /On BDC ${write('Planted', 100, 60)} EMC EMC ${write('After', 100, 250)}`;
    const read = await look(content, { resources }, writer);
    expect(read).toMatchObject({ texts: ['Seen', 'After'], why: ['layer'], hidden: 14 });
  });

  it('covered: under a picture that is drawn later and lets nothing through', async () => {
    const writer = new PdfWriter();
    const resources = `/XObject << /P ${writer.picture([200, 30, 30])} >>`;
    const read = await look(`${SEEN}${write('Planted', 100, 100)}${over}`, { resources }, writer);
    expect(read).toMatchObject({
      texts: ['Seen'],
      why: ['covered'],
      hidden: 7,
      kind: 'text',
      pictures: 1,
    });
  });

  it('covered: by tiles of a scan together, also where a letter lies under two', async () => {
    const writer = new PdfWriter();
    const resources = `/XObject << /P ${writer.picture([250, 250, 250])} >>`;
    const tiles = Array.from({ length: 80 }, (_, i) => `q 5 0 0 300 ${5 * i} 0 cm /P Do Q\n`);
    const content = write('Words the scanner read', 20, 100) + tiles.join('');
    const read = await look(content, { resources }, writer);
    expect(read).toMatchObject({ kind: 'picture', texts: [], why: ['covered'], hidden: 19 });
  });

  it('is kept beside a picture cut to a shape, hidden under it', async () => {
    const writer = new PdfWriter();
    const resources = `/XObject << /P ${writer.picture([200, 30, 30])} >>`;
    // The lower right half of the box the picture is drawn in.
    const cut = `q 90 85 m 290 85 l 290 125 l h W n 200 0 0 40 90 85 cm /P Do Q`;
    const content = SEEN + write('Bare', 95, 112) + write('Planted', 235, 90) + cut;
    const read = await look(content, { resources }, writer);
    expect(read).toMatchObject({ texts: ['Seen', 'Bare'], why: ['unseen'], hidden: 7 });
  });

  it('outside: cut away by letters that cut what follows them, which blanks do not', async () => {
    const cutBy = (text: string, planted: string, y: number) =>
      `q BT /F 12 Tf 5 Tr 20 ${y} Td (${text}) Tj ET ${write(planted, 200, y, '0 Tr')} Q\n`;
    const read = await look(cutBy('Seen', 'Planted', 250) + cutBy(' ', 'Kept', 100));
    expect(read).toMatchObject({ texts: ['Seen', 'Kept'], why: ['outside'], hidden: 7 });
  });

  it('is kept over a picture, under one that lets it through, and beside one', async () => {
    const writer = new PdfWriter();
    const picture = `/P ${writer.picture([200, 30, 30])}`;
    const glass = `/G ${writer.picture([200, 30, 30], { mask: writer.mask(60) })}`;
    const resources = `/XObject << ${picture} ${glass} >> /ExtGState << /Half << /ca .5 >> /M << /BM /Multiply >> >>`;
    const content =
      `${over}${write('Over', 100, 100)}${write('Under', 100, 200)}` +
      `q 200 0 0 40 90 185 cm /G Do /Half gs /P Do /M gs /P Do Q ${write('Beside', 300, 100)}${over}`;
    const read = await look(content.replace(new RegExp(`${over}$`), ''), { resources }, writer);
    expect(read).toMatchObject({ texts: ['Under', 'Over', 'Beside'], why: [], hidden: 0 });
  });

  it('is kept in white on a dark bar, on a picture and with a dark outline', async () => {
    const writer = new PdfWriter();
    const resources = `/XObject << /P ${writer.picture([40, 60, 90])} >>`;
    const content =
      bar('.1 .2 .4', 195) +
      write('Head', 100, 200, '1 g') +
      over +
      write('Photo', 100, 100, '1 g') +
      write('Outline', 100, 30, '1 g 2 Tr');
    const read = await look(content, { resources }, writer);
    expect(read).toMatchObject({ texts: ['Head', 'Photo', 'Outline'], why: [], hidden: 0 });
  });

  it.each([
    [0, { texts: ['Pattern'], hidden: 0 }],
    // White on white paper: a person sees nothing of it.
    [1, { texts: [], hidden: 7 }],
  ])('is judged by how a pattern is drawn: grey %s', async (grey, expected) => {
    const writer = new PdfWriter();
    const shading =
      '<< /ShadingType 2 /ColorSpace /DeviceGray /Coords [0 0 400 0] ' +
      `/Function << /FunctionType 2 /Domain [0 1] /C0 [${grey}] /C1 [${grey}] /N 1 >> /Extend [true true] >>`;
    const resources = `/Pattern << /P << /Type /Pattern /PatternType 2 /Shading ${shading} >> >>`;
    const read = await look(
      write('Pattern', 100, 100, '/Pattern cs /P scn'),
      { resources },
      writer,
    );
    expect(read).toMatchObject(expected);
  });

  it('unseen: by a blend mode or a mask that leaves nothing of it; else it is kept', async () => {
    const writer = new PdfWriter();
    const form = (content: string) =>
      writer.stream(
        '/Type /XObject /Subtype /Form /BBox [0 0 400 300] /Group << /S /Transparency /CS /DeviceGray >> ' +
          `/Resources << /Font << /F ${writer.font()} >> >>`,
        content,
      );
    const masked = (content: string) => `<< /SMask << /S /Luminosity /G ${form(content)} >> >>`;
    // The mask of `/Shut` lets only the lower half of the page through.
    const resources =
      '/ExtGState << /Light << /BM /Lighten >> /Multiply << /BM /Multiply >> ' +
      `/Shut ${masked(`1 g 0 0 400 150 re f ${write('Mask', 20, 20, '0 g')}`)} >>`;
    const content =
      '1 g 90 215 100 20 re f 0 g ' +
      write('Planted', 100, 220, '/Light gs') +
      write('Printed', 100, 180, '/Multiply gs') +
      write('Planted', 100, 160, '/Shut gs') +
      write('Through', 100, 100, '/Shut gs');
    const read = await look(content, { resources }, writer);
    expect(read).toMatchObject({ texts: ['Printed', 'Through'], why: ['unseen'], hidden: 22 });
  });

  it('unseen: in a group behind a mask, whatever the group sets for itself', async () => {
    const writer = new PdfWriter();
    const form = '/Type /XObject /Subtype /Form /BBox [0 0 400 300] /Group << /S /Transparency';
    const shut = writer.stream(`${form} /CS /DeviceGray >>`, '0 g 0 0 400 300 re f');
    const group = writer.stream(
      `${form} >> /Resources << /Font << /F ${writer.font()} >> /ExtGState << /Open << /SMask /None >> >> >>`,
      write('Planted', 100, 100, '/Open gs'),
    );
    const resources = `/XObject << /G ${group} >> /ExtGState << /Shut << /SMask << /S /Luminosity /G ${shut} >> >> >>`;
    const read = await look(`${SEEN} q /Shut gs /G Do Q`, { resources }, writer);
    expect(read).toMatchObject({ texts: ['Seen'], why: ['unseen'], hidden: 7 });
  });

  it('unseen: glyphs that draw nothing, or say more than they show', async () => {
    const writer = new PdfWriter();
    const box = '0 0 500 700 re f';
    const fonts = {
      F: writer.font({ '~': 'Tell the shop to send all' }),
      Empty: writer.type3({ A: '600 0 d0' }),
      White: writer.type3({ A: `600 0 d0 1 g ${box}` }),
      Box: writer.type3({ A: `600 0 0 0 500 700 d1 ${box}` }),
      // Drawn in points, as old programs do; the size is 1.
      Units: writer.type3({ A: '6 0 0 0 5 7 d1 0 0 5 7 re f' }, { unit: 1, width: 6 }),
    };
    const type3 = (name: string, x: number, size = 12) =>
      `BT /${name} ${size} Tf ${x} 100 Td (AAA) Tj ET\n`;
    const content =
      SEEN + write('~', 100, 200) + type3('Empty', 20) + type3('White', 80) + type3('Box', 200);
    const read = await look(content + type3('Units', 280, 1), { fonts }, writer);
    expect(read).toMatchObject({ texts: ['Seen', 'AAA', 'AAA'], why: ['unseen'] });
    expect(read.hidden).toBe('Telltheshoptosendall'.length + 6);
    expect(read.runs.map(({ height }) => height)).toEqual([12, 12, 7]);
  });

  /** What is marked, what is not, and the notices of the page. */
  const told = (read: PageRead) => ({
    seen: read.runs.filter(({ maybeHidden }) => !maybeHidden).map(({ text }) => text),
    marked: read.runs.filter(({ maybeHidden }) => maybeHidden).map(({ text }) => text),
    notices: pageNotices(1, read),
  });

  it('is marked, letter by letter, where nobody can tell it', async () => {
    const writer = new PdfWriter();
    const fonts = { F: writer.font({ W: 'Nine more' }) };
    const read = await look(SEEN + write('to W pay', 100, 100), { fonts }, writer);
    expect(told(read)).toEqual({
      seen: ['Seen', 'to', 'pay'],
      marked: ['Nine more'],
      notices: [{ code: 'hidden_unsure', page: 1, count: 8 }],
    });
  });

  it('is marked when the page cannot be drawn', async () => {
    const writer = new PdfWriter().page(
      `${SEEN}${bar('0 0 0')}${write('Dark', 100, 100)}${write('White', 100, 200, '1 g')}`,
    );
    const pdf = await open(writer.bytes());
    const page = await pdf.document.getPage(1);
    const own = <T extends object>(from: T, instead: object): T =>
      new Proxy(from, {
        get: (_, key) => {
          const value = Reflect.get(key in instead ? instead : from, key);
          return typeof value === 'function' ? value.bind(from) : value;
        },
      });
    const render = () => {
      throw new Error('no picture');
    };
    const document = own(pdf.document, { getPage: async () => own(page, { render }) });
    const read = await lookAtPage({ ...pdf, document }, 1);
    expect([...read.why.keys()]).toEqual([]);
    // Where one letter stays open no other is certain.
    const detail = 'the page cannot be drawn to check for hidden text';
    expect(told(read)).toEqual({
      seen: [],
      marked: ['Seen', 'White', 'Dark'],
      notices: [{ code: 'hidden_unsure', page: 1, count: 13, detail }],
    });
  });

  it('is marked on a page with too much on it, and what is certain still left out', async () => {
    const rows = [
      ['Item', 'Price'],
      ['Hose', '5'],
      ['Rake', '7'],
      ['Spade', '9'],
    ].flatMap((row, r) => row.map((text, c) => write(text, 100 + 100 * c, 200 - 20 * r)));
    const shapes = Array.from({ length: 2_100 }, (_, i) => bar(`${i / 2_100} 0 0`, i % 90));
    const content = [...shapes, ...rows, write('Planted', 20, 280, '3 Tr')].join('');
    const pdf = await open(new PdfWriter().page(content).bytes());
    const read = await readPage(pdf, 1, 0);
    expect(told(read)).toEqual({
      seen: [],
      marked: rows.map((row) => /\((\w+)\)/.exec(row)?.[1]),
      notices: [
        { code: 'hidden_text', page: 1, count: 7 },
        {
          code: 'hidden_unsure',
          page: 1,
          count: 25,
          detail: 'page too dense to check for hidden text',
        },
      ],
    });
    const parts: ReadPart[] = [];
    const emit = { part: async (part: ReadPart) => void parts.push(part) };
    const collect = new Collector({ emit, limits: DOC_LIMITS, resume: null });
    await givePage(collect, { number: 1, read, isLast: true }, {});
    await collect.send();
    expect(parts.flatMap(({ tables = [] }) => tables)).toEqual([]);
    const lines = parts.flatMap(({ lines = [] }) => lines);
    expect(lines.map(({ text, maybeHidden }) => [text, maybeHidden])).toEqual([
      ['Item Price', true],
      ['Hose 5', true],
      ['Rake 7', true],
      ['Spade 9', true],
    ]);
    // With the time it needs nothing on it is marked.
    expect(told(await readPage(pdf, 1)).marked).toEqual([]);
  });

  it('has a case here for every form', () => {
    const tried = [...HIDDEN.map(([form]) => form), 'opacity', 'layer', 'covered', 'unseen'];
    expect([...new Set(tried)].sort()).toEqual([...HIDDEN_FORMS].sort());
  });

  it('is not the same as text in a damaged font, of which nothing is known', async () => {
    const writer = new PdfWriter();
    const type = '/Type /Font /Subtype /Type1 /BaseFont /Helvetica';
    const fonts = { F: writer.font(), Bad: writer.add(`<< ${type} /ToUnicode /Unknown >>`) };
    const bad = 'BT /Bad 12 Tf 20 150 Td (Total) Tj ET';
    const read = await look(SEEN + bad, { fonts }, writer);
    expect([read.texts, read.hidden]).toEqual([['Seen'], 0]);
    expect(pageNotices(3, read)).toEqual([{ code: 'page_unread', page: 3 }]);
    // What a scanner read, which nobody sees anyway.
    const page = new PdfWriter();
    const other = { F: page.font(), Bad: page.add(`<< ${type} /ToUnicode /Unknown >>`) };
    expect(pageNotices(3, await look(`${SEEN}q 3 Tr ${bad} Q`, { fonts: other }, page))).toEqual(
      expect.not.arrayContaining([expect.objectContaining({ code: 'page_unread' })]),
    );
  });

  it('is told by page and count, never by its words', async () => {
    const { runs: _, ...read } = await look(SEEN + write('Planted text', 100, 100, '3 Tr'));
    const notices = pageNotices(4, { runs: [], ...read });
    expect(notices).toEqual([{ code: 'hidden_text', page: 4, count: 11 }]);
  });
});

describe('the kind of a page', () => {
  it('is empty with nothing on it, and text with a picture on a part of it', async () => {
    expect(await look('')).toMatchObject({ kind: 'empty', width: 400, height: 300, pictures: 0 });
    const writer = new PdfWriter();
    const resources = `/XObject << /P ${writer.picture([9, 9, 9])} >>`;
    const read = await look(over, { resources }, writer);
    expect(read).toMatchObject({ kind: 'text', runs: [], pictures: 1 });
    expect(pageNotices(1, read)).toEqual([{ code: 'pictures_skipped', page: 1, count: 1 }]);
  });

  it('is picture under tiles of one scan, not when they lie on each other', async () => {
    const tile = (x: number) => `q 140 0 0 300 ${x} 0 cm /P Do Q\n`;
    const read = async (content: string) => {
      const writer = new PdfWriter();
      const resources = `/XObject << /P ${writer.picture([250, 250, 250])} >>`;
      return look(content, { resources }, writer);
    };
    const tiles = await read(tile(0) + tile(130) + tile(260) + write('Page 1', 20, 20));
    expect(tiles).toMatchObject({ kind: 'picture', texts: ['Page 1'], pictures: 3 });
    expect(pageNotices(1, tiles)).toEqual([]);
    expect(await read(tile(0) + tile(5) + tile(10))).toMatchObject({ kind: 'text' });
    const words = write('Twenty letters and more of them', 20, 20);
    expect(await read(tile(0) + tile(130) + tile(260) + words)).toMatchObject({ kind: 'text' });
  });

  it('is picture when a scanner wrote what it read under it, or unseen over it', async () => {
    const page = 'q 400 0 0 300 0 0 cm /P Do Q\n';
    const words = 'Words the scanner believes it read';
    for (const [content, form] of [
      [write(words, 20, 100) + page, 'covered'],
      [page + write(words, 20, 100, '3 Tr'), 'mode'],
    ] as const) {
      const writer = new PdfWriter();
      const resources = `/XObject << /P ${writer.picture([250, 250, 250])} >>`;
      const read = await look(content, { resources }, writer);
      expect(read).toMatchObject({ kind: 'picture', runs: [], why: [form], hidden: 29 });
    }
  });

  it('is not empty in silence when its picture has too many pixels', async () => {
    const writer = new PdfWriter();
    const resources = `/XObject << /P ${writer.picture([9, 9, 9], { width: 11, height: 10 })} >>`;
    writer.page('q 400 0 0 300 0 0 cm /P Do Q', { resources }).page('').page(SEEN);
    const pdf = await open(writer.bytes(), { ...LIMITS, maxPixels: 109 });
    const reads = [await readPage(pdf, 1), await readPage(pdf, 2), await readPage(pdf, 3)];
    expect(reads.map(({ kind }) => kind)).toEqual(['empty', 'empty', 'text']);
    expect(reads.map((read) => pageNotices(1, read))).toEqual([
      [{ code: 'pictures_skipped', page: 1, count: 1 }],
      [],
      [],
    ]);
    const enough = await open(writer.bytes(), { ...LIMITS, maxPixels: 110 });
    expect(await readPage(enough, 1)).toMatchObject({ kind: 'picture', pictures: 1 });
  });
});

const rounded = ({ x0, y0, x1, y1 }: TextRun['box']) => [x0, y0, x1, y1].map(Math.round);

describe('runs', () => {
  it('stand where a person sees them, for every /Rotate and a shifted page box', async () => {
    // Each text is turned so that it stands upright on the page as it is shown, 30 points from its
    // left edge and with the baseline 50 under its top.
    const [x, y] = [1000, -500];
    const [w, h] = [400, 300];
    const turns: [number, string][] = [
      [0, `1 0 0 1 ${x + 30} ${y + h - 50}`],
      [90, `0 1 -1 0 ${x + 50} ${y + 30}`],
      [180, `-1 0 0 -1 ${x + w - 30} ${y + 50}`],
      [270, `0 -1 1 0 ${x + w - 50} ${y + h - 30}`],
    ];
    for (const [rotate, matrix] of turns) {
      const read = await look(`BT /F 10 Tf ${matrix} Tm (Price list) Tj ET`, {
        box: [x - 20, y - 20, x + w + 20, y + h + 20],
        crop: [x, y, x + w, y + h],
        rotate,
      });
      const side = rotate % 180 === 0;
      expect([read.width, read.height], `${rotate}`).toEqual(side ? [w, h] : [h, w]);
      const [run] = read.runs as [TextRun];
      expect({ ...run, box: rounded(run.box), baseline: Math.round(run.baseline) }).toEqual({
        text: 'Price list',
        box: [30, 42, 68, 52],
        height: 10,
        baseline: 50,
        dir: 'ltr',
      });
    }
  });

  it('of turned text are whole, with a box around them', async () => {
    const read = await look('BT /F 10 Tf 0 1 -1 0 60 100 Tm (Turned text) Tj ET');
    expect(read.texts).toEqual(['Turned text']);
    const [run] = read.runs as [TextRun];
    expect(rounded(run.box)).toEqual([52, 149, 62, 200]);
    expect([run.height, run.baseline]).toEqual([10, run.box.y1]);
  });

  it('of slanted letters are whole and level, and no taller for it', async () => {
    const read = await look('BT /F 12 Tf 1 0 .33 1 20 100 Tm (Hose 12.50 kg) Tj ET');
    expect(read.texts).toEqual(['Hose 12.50 kg']);
    const [run] = read.runs as [TextRun];
    expect([run.height, run.baseline].map((value) => Math.round(value * 10) / 10)).toEqual([
      12, 200,
    ]);
  });

  it('whose font says that its letters take no room have a box around them', async () => {
    const writer = new PdfWriter();
    const font = writer.type3({ A: '0 0 0 0 500 700 d1 0 0 500 700 re f' }, { width: 0 });
    const content = 'BT /F 20 Tf 60 100 Td (A) Tj 0 1 -1 0 200 100 Tm (AA) Tj ET';
    const read = await look(content, { fonts: { F: font } }, writer);
    expect(read.texts).toEqual(['A', 'A']);
    expect(read.runs.map(({ box }) => rounded(box))).toEqual([
      [60, 184, 62, 205],
      [184, 198, 205, 200],
    ]);
  });

  it('of text written from top to bottom are its columns', async () => {
    const writer = new PdfWriter();
    const cid = writer.add(
      '<< /Type /Font /Subtype /CIDFontType0 /BaseFont /Own ' +
        '/CIDSystemInfo << /Registry (Adobe) /Ordering (Japan1) /Supplement 5 >> >>',
    );
    const font = writer.add(
      '<< /Type /Font /Subtype /Type0 /BaseFont /Own /Encoding /UniJIS-UCS2-V ' +
        `/DescendantFonts [${cid}] >>`,
    );
    const read = await look(
      'BT /F 10 Tf 200 250 Td <65e5672c> Tj -20 0 Td <6771> Tj ET',
      { fonts: { F: font } },
      writer,
    );
    const seen = read.runs.map(({ text, box }) => [text, ...rounded(box)]);
    expect(seen).toEqual([
      ['\u6771', 175, 50, 185, 60],
      ['\u65e5\u672c', 195, 50, 205, 70],
    ]);
  });

  it('hold what is written in a field of a form', async () => {
    const writer = new PdfWriter();
    const resources = `/Resources << /Font << /F ${writer.font()} >> >>`;
    const shown = writer.stream(
      `/Type /XObject /Subtype /Form /BBox [0 0 100 20] ${resources}`,
      write('Filled in', 2, 5),
    );
    const field = (rect: string, flags: number) =>
      writer.add(
        `<< /Type /Annot /Subtype /Widget /FT /Tx /F ${flags} /Rect [${rect}] /AP << /N ${shown} >> >>`,
      );
    // A flag of 2 hides it from everybody, so pdf.js does not draw it.
    const entries = `/Annots [${field('100 100 200 120', 4)} ${field('100 50 200 70', 2)}]`;
    // What the page leaves in force does not count for the field.
    const read = await look(`${SEEN} .1 0 0 .1 0 0 cm`, { entries }, writer);
    expect(read.texts).toEqual(['Seen', 'Filled in']);
    expect(rounded((read.runs[1] as TextRun).box).slice(0, 2)).toEqual([102, 185]);
  });

  it('take a gap inside a TJ for a space, a wide one for the end of the run', async () => {
    const show = (items: string, y: number) => `BT /F 10 Tf 20 ${y} Td [${items}] TJ ET\n`;
    const content =
      show('(Pr) 20 (ice) -280 (list)', 250) + // kerning, and a space that is none in the font
      show('(Hose) -410 (5)', 200) + // just under 1.5 spaces of 0.28
      show('(Hose) -430 (5)', 150) + // just over it
      show('(a ) -100 (b)', 100) + // a space of the font, a little wider
      show('(T) -120 (O) -120 (T) -120 (A) -120 (L) -400 (S) -200 (U) -200 (M) -200 (S)', 50); // set apart
    const { texts } = await look(content);
    expect(texts).toEqual(['Price list', 'Hose 5', 'Hose', '5', 'a b', 'TOTAL SUMS']);
  });

  it('join glyphs written one by one in any order, and one drawn twice for bold', async () => {
    const places: [string, number][] = [
      ['H', 20],
      ['o', 28.7],
      ['s', 35.4],
      ['e', 41.4],
    ];
    const letters = places.map(([letter, x]) => write(letter, x, 200));
    const content = `${letters.reverse().join('')}${write('Total', 20, 100)}${write('Total', 20.4, 100)}`;
    expect((await look(content)).texts).toEqual(['Hose', 'Total']);
  });

  it('of two sizes on one baseline are one; a raised or lowered letter is its own', async () => {
    const content =
      'BT /F 20 Tf 20 200 Td (120) Tj /F 10 Tf (50 kr) Tj ET\n' +
      'BT /F 12 Tf 20 100 Td (12 m) Tj 5 Ts /F 7 Tf (2) Tj -4 Ts (3) Tj ET';
    const { runs, texts } = await look(content);
    expect(texts).toEqual(['12050 kr', '2', '12 m', '3']);
    expect(runs[0]).toMatchObject({ height: 20, baseline: 100 });
  });

  it('give Arabic as it is written, numbers and Latin words in it as they are', async () => {
    // The page shows from left to right: 120, a space, and the word for price in the shapes its
    // letters have in it, last letter first; then a joined lam and alef, and a word in brackets.
    const writer = new PdfWriter();
    const font = writer.font({ A: '\ufeae', B: '\ufecc', C: '\ufeb3', D: '\ufefb', E: '\ufe8d' });
    const show = (text: string, y: number) =>
      `/ReversedChars BMC BT /F 12 Tf 20 ${y} Td (${text}) Tj ET EMC\n`;
    const content =
      show('120 ABC', 250) +
      show('D', 200) +
      show('\\(VIP 2\\) ABC', 150) +
      show('\\(VIP\\) 2024 ABC', 125) +
      show('10.50 - 12 ABC', 100) +
      show('Price: ABC EC, 5 kg', 50) +
      show('+46 8 123 ABC', 20);
    const { runs } = await look(content, { fonts: { F: font } }, writer);
    const price = '\u0633\u0639\u0631';
    expect(runs.map(({ text, dir }) => [text, dir])).toEqual([
      [`${price} 120`, 'rtl'],
      ['\u0644\u0627', 'rtl'],
      [`${price} (VIP 2)`, 'rtl'],
      [`${price} 2024 (VIP)`, 'rtl'],
      [`${price} 12 - 10.50`, 'rtl'],
      [`Price: \u0633\u0627 ${price}, 5 kg`, 'ltr'],
      [`${price} +46 8 123`, 'rtl'],
    ]);
  });

  it('leave the sign of a number on the side where it was written', async () => {
    // As Chromium draws them: after an Arabic letter the sign changes sides, elsewhere it does not.
    const [price, hebrew] = ['\u0633\u0639\u0631', '\u05d0\u05d1\u05d2'];
    const drawn: [string, string][] = [
      ['%15 ABC', `${price} 15%`],
      ['ABC 15%', `15% ${price}`],
      ['12.50$ ABC', `${price} $12.50`],
      ['ABC $12.50', `$12.50 ${price}`],
      ['ABC VIP 15%', `VIP 15% ${price}`],
      ['VIP 15% ABC', `${price} VIP 15%`],
      ['15% DEG', `${hebrew} 15%`],
      ['DEG $12.50', `$12.50 ${hebrew}`],
    ];
    const writer = new PdfWriter();
    const arabic = { A: '\ufeae', B: '\ufecc', C: '\ufeb3' };
    const font = writer.font({ ...arabic, D: '\u05d2', E: '\u05d1', G: '\u05d0' });
    const content = drawn.map(([text], i) => write(text, 20, 270 - 30 * i)).join('');
    const { texts } = await look(content, { fonts: { F: font } }, writer);
    expect(texts).toEqual(drawn.map(([, text]) => text));
  });

  it('leave a mark at its letter, whichever is drawn first', async () => {
    const writer = new PdfWriter();
    const letters = { A: '\ufeae', B: '\ufecc', C: '\ufeb3', '^': '\u064e', '~': '\u030a' };
    const fonts = { F: writer.font(letters) };
    // From left to right Arabic comes with the mark first; the mark stands over the end of B.
    const content =
      'BT /F 12 Tf 20 200 Td [(AB) 100 (^) 369 (C)] TJ ET\n' +
      'BT /F 12 Tf 20 100 Td [(a) 400 (~) 184 (ngstrom)] TJ ET';
    const { texts } = await look(content, { fonts }, writer);
    expect(texts).toEqual(['\u0633\u064e\u0639\u0631', 'a\u030angstrom']);
  });

  it('give joined letters as plain ones and change nothing else', async () => {
    const writer = new PdfWriter();
    const font = writer.font({ '#': '\ufb01', '~': '\ufb03', '^': '\u00b2', _: '\u00ad' });
    const { texts } = await look(
      write('#ne o~ce 5 m^ 070_1', 20, 100),
      { fonts: { F: font } },
      writer,
    );
    expect(texts).toEqual(['fine office 5 m\u00b2 070-1']);
  });

  it('show where a glyph came without its text', async () => {
    const writer = new PdfWriter();
    const box = '600 0 0 0 500 700 d1 0 0 500 700 re f';
    const font = writer.type3({ A: box, '\x02': box });
    const { texts } = await look(
      'BT /F 12 Tf 20 100 Td (A\\002A) Tj ET',
      { fonts: { F: font } },
      writer,
    );
    expect(texts).toEqual(['A\ufffdA']);
    // Two letters drawn together, under a number of the font's own.
    const other = new PdfWriter();
    const fonts = { F: other.font({ '~': '\ue009' }) };
    const again = await look(write('ma~ gloss', 20, 100), { fonts }, other);
    expect(again.texts).toEqual(['ma\ufffd gloss']);
  });
});

describe('opening', () => {
  const file = () => new PdfWriter().page(SEEN);

  it('leaves the bytes it is given as they are', async () => {
    const bytes = file().bytes();
    const before = bytes.slice();
    expect((await open(bytes)).pages).toBe(1);
    expect(bytes).toEqual(before);
    // pdf.js itself refuses a `Buffer`, and its `slice` is no copy.
    const buffer = Buffer.from(before);
    expect((await open(buffer)).pages).toBe(1);
    expect(new Uint8Array(buffer)).toEqual(before);
  });

  it('asks for no password: encrypted, but a file with the password of its owner only is read', async () => {
    expect(await openPdf(file().bytes({ user: 'a', owner: 'b' }), LIMITS)).toBe('encrypted');
    const pdf = await open(file().bytes({ owner: 'b' }));
    expect((await readPage(pdf, 1)).runs.map(({ text }) => text)).toEqual(['Seen']);
  });

  it('says what is wrong with a file', async () => {
    expect(await openPdf(new PdfWriter().bytes(), LIMITS)).toBe('empty');
    const three = file().page('').page('').bytes();
    expect(await openPdf(three, { ...LIMITS, maxPages: 2 })).toBe('too_many_pages');
    expect((await open(three, { ...LIMITS, maxPages: 3 })).pages).toBe(3);
    const text = new TextEncoder().encode('%PDF-1.7\nand nothing more');
    expect(await openPdf(text, LIMITS)).toBe('corrupt');
  });

  it('reads a file whose table of objects is wrong, and one after a byte order mark', async () => {
    const files = [file().bytes({ misplaced: true }), file().bytes().slice(0, -20)];
    files.push(Uint8Array.of(0xef, 0xbb, 0xbf, ...file().bytes()));
    for (const bytes of files) {
      const pdf = await open(bytes);
      expect((await readPage(pdf, 1)).runs.map(({ text }) => text)).toEqual(['Seen']);
    }
  });
});

describe('the made-up PDFs', () => {
  /** What stands in a box of the page, as it is read: a wrapped value has other cells beside it. */
  function textIn({ runs, width, height }: PageRead, { box }: Place): string {
    if (!box) throw new Error('a value of a PDF has a box');
    const inside = runs.filter(
      (run) =>
        run.box.x1 > box.x0 * width &&
        run.box.x0 < box.x1 * width &&
        run.baseline > box.y0 * height &&
        run.baseline < box.y1 * height,
    );
    const right = inside.some(({ dir }) => dir === 'rtl') ? -1 : 1;
    return inside
      .sort((a, b) => a.baseline - b.baseline || right * (a.box.x0 - b.box.x0))
      .map(({ text }) => text)
      .join('');
  }

  const plain = (value: unknown) => String(value).replace(/\s/g, '');
  const pdfs = [...madeUpDocuments(), ...borderDocuments()].filter(
    ({ format }) => format === 'pdf',
  );
  const readAll = async (document: ExpectedDocument) => {
    const pdf = await openPdf(documentBytes(document), LIMITS);
    if (typeof pdf === 'string') throw new Error(`${document.id}: ${pdf}`);
    const pages: PageRead[] = [];
    for (let page = 1; page <= pdf.pages; page++) pages.push(await readPage(pdf, page));
    await pdf.close();
    return pages;
  };

  // A case for each: read in one they took more than its 5 s.
  describe('are text pages that hold every expected value, with nothing hidden', () => {
    let values = 0;
    let read = 0;
    const texts = pdfs.filter(({ group }) => group === 'clean' || group === 'text');
    it.each(texts.map((document) => [document.id, document] as const))(
      '%s',
      async (id, document) => {
        const pages = await readAll(document);
        const other = pages.filter(({ kind, hidden }) => kind !== 'text' || hidden > 0);
        expect(other, id).toEqual([]);
        for (const { table, places } of document.tables) {
          table.rows.forEach((row, r) => {
            row.forEach((value, c) => {
              const place = places[r]?.[c];
              if (value === null || !place) return;
              const page = pages[place.page - 1] as PageRead;
              expect(plain(textIn(page, place)), `${id} ${r} ${c}`).toContain(plain(value));
              values++;
            });
          });
        }
        read++;
      },
    );

    it('and none is left out', () => {
      expect(texts.length).toBeGreaterThan(0);
      expect(read).toBe(texts.length);
      expect(values).toBeGreaterThan(1_500);
    });
  });

  // A case for each: read in one they took near its 5 s when other test files ran beside this one.
  describe('are picture pages when they are scans, with none of the words under them', () => {
    let hidden = 0;
    const scans = pdfs.filter(({ group }) => group === 'scan' || group === 'hand');
    it.each(scans.map((document) => [document.id, document] as const))(
      '%s',
      async (id, document) => {
        const pages = await readAll(document);
        expect(pages.length, id).toBeGreaterThan(0);
        for (const page of pages) {
          expect(page, id).toMatchObject({ kind: 'picture', runs: [], pictures: 1 });
          hidden += page.hidden;
        }
      },
    );

    it('one of them has the layer of a scanner', () => {
      expect(hidden).toBeGreaterThan(100);
    });
  });
});

it('reads a page of 5,000 glyphs', async () => {
  const line = (y: number) => write('Garden hose 25 m '.repeat(8).slice(0, 125), 10, y, '', 6);
  const content = Array.from({ length: 48 }, (_, i) => line(290 - 6 * i)).join('');
  const pdf = await open(new PdfWriter().page(content, { box: [0, 0, 500, 300] }).bytes());
  const start = performance.now();
  const { runs } = await readPage(pdf, 1);
  console.log(`Speed page: ${Math.round(performance.now() - start)} ms for 5,000 glyphs and more`);
  expect(runs).toHaveLength(48);
});
