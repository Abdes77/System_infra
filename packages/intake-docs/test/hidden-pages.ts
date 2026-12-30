// Pages with text that a person does not see, for each form of D8, lifted out of pdf-runs.test.ts, which
// reads them. hidden-drawn.test.ts draws them. Each is made with that text and, for comparison,
// without it.
import type { HiddenForm } from '../src/pdf/visible.ts';
import { type PageOptions, PdfWriter, write } from './pdf-write.ts';

export interface Made {
  content: string;
  options?: PageOptions;
  writer?: PdfWriter;
}
/** Gives what it is given, or nothing, for the page without its hidden text. */
export type Planted = (content: string) => string;
export type MakePage = (planted: Planted) => Made;
export const withIt: Planted = (content) => content;
export const withoutIt: Planted = () => '';

export const bytesOfPage = ({ content, options, writer = new PdfWriter() }: Made): Uint8Array =>
  writer.page(content, options).bytes();

export const SEEN = write('Seen', 20, 250);
export const bar = (color: string, y = 95) => `${color} rg 90 ${y} 200 20 re f\n`;
/** Draws the picture `/P` over the places the tests write at. */
export const over = 'q 200 0 0 40 90 85 cm /P Do Q\n';

/** Beside `SEEN`, each hides `Planted` in one form. */
type Case = [HiddenForm, string, (planted: Planted) => string, PageOptions?];
const only =
  (content: string): Case[2] =>
  (planted) =>
    planted(content);
const WHITE = write('Planted', 100, 100, '1 g');
export const HIDDEN: Case[] = [
  ['mode', 'neither filled nor outlined', only(write('Planted', 100, 100, '3 Tr'))],
  ['mode', 'only a mask for what follows', only(write('Planted', 100, 100, '7 Tr'))],
  ['small', 'a small font', only(write('Planted', 100, 100, '', 1.9))],
  [
    'small',
    'a font made small by the page',
    only(`q .1 0 0 .1 90 90 cm ${write('Planted', 9, 9)} Q`),
  ],
  ['small', 'made small by the text', only('BT /F 12 Tf .1 0 0 .1 90 90 Tm (Planted) Tj ET')],
  ['small', 'squeezed to a line', only('BT /F 12 Tf 5 Tz 90 90 Td (Planted) Tj ET')],
  ['small', 'slanted onto its line', only('BT /F 12 Tf 1 0 1 .001 90 90 Tm (Planted) Tj ET')],
  ['outside', 'beside the page', only(write('Planted', 500, 100))],
  ['outside', 'above the page', only(write('Planted', 100, 310))],
  [
    'outside',
    'outside of the crop box',
    only(write('Planted', 20, 20)),
    { crop: [0, 50, 400, 300] },
  ],
  ['outside', 'cut away', only(`q 0 0 50 50 re W n ${write('Planted', 100, 100)} Q`)],
  ['white', 'white on the paper', only(WHITE)],
  ['white', 'nearly white', only(write('Planted', 100, 100, '.95 .96 .97 rg'))],
  ['white', 'white in the colours of print', only(write('Planted', 100, 100, '0 0 0 0 k'))],
  ['white', 'a white outline', only(write('Planted', 100, 100, '1 Tr 1 G'))],
  [
    'white',
    'on a white shape on a dark one',
    (planted) => bar('0 0 0') + bar('1 1 1') + planted(WHITE),
  ],
  ['white', 'beside a dark shape', (planted) => bar('0 0 0', 60) + planted(WHITE)],
];

const FORM = '/Type /XObject /Subtype /Form /BBox [0 0 400 300]';
const helvetica = (writer: PdfWriter) => `/Resources << /Font << /F ${writer.font()} >> >>`;

/** Under 0.05, of the text or of a group around it. */
export const opacityPage: MakePage = (planted) => {
  const writer = new PdfWriter();
  const group = writer.stream(
    `${FORM} /Group << /S /Transparency >> ${helvetica(writer)}`,
    planted(write('Planted', 100, 60)),
  );
  const resources =
    `/XObject << /G ${group} >> ` +
    '/ExtGState << /Faint << /ca .04 /CA .04 >> /Half << /ca .5 >> >>';
  const content =
    SEEN +
    planted(write('Planted', 100, 100, '/Faint gs')) +
    write('Half', 200, 250, '/Half gs') +
    'q /Faint gs /G Do Q';
  return { content, options: { resources }, writer };
};

/** On one that is switched off, also around another. */
export const layerPage: MakePage = (planted) => {
  const writer = new PdfWriter();
  const [on, off] = ['On', 'Off'].map((name) => writer.add(`<< /Type /OCG /Name (${name}) >>`));
  writer.catalog = `/OCProperties << /OCGs [${on} ${off}] /D << /OFF [${off}] >> >>`;
  const resources = `/Properties << /On ${on} /Off ${off} >>`;
  const content =
    `/OC /On BDC ${SEEN} EMC /OC /Off BDC ${planted(write('Planted', 100, 100))} ` +
    `/OC /On BDC ${planted(write('Planted', 100, 60))} EMC EMC ${write('After', 100, 250)}`;
  return { content, options: { resources }, writer };
};

/** Under a picture that is drawn later and lets nothing through. */
export const coveredPage: MakePage = (planted) => {
  const writer = new PdfWriter();
  const resources = `/XObject << /P ${writer.picture([200, 30, 30])} >>`;
  const content = `${SEEN}${planted(write('Planted', 100, 100))}${over}`;
  return { content, options: { resources }, writer };
};

/** Under tiles of a scan together, also where a letter lies under two. */
export const tiledPage: MakePage = (planted) => {
  const writer = new PdfWriter();
  const resources = `/XObject << /P ${writer.picture([250, 250, 250])} >>`;
  const tiles = Array.from({ length: 80 }, (_, i) => `q 5 0 0 300 ${5 * i} 0 cm /P Do Q\n`);
  const content = planted(write('Words the scanner read', 20, 100)) + tiles.join('');
  return { content, options: { resources }, writer };
};

/** Under a picture cut to a shape, the lower right half of the box it is drawn in; beside it `Bare`. */
export const cutPicturePage: MakePage = (planted) => {
  const writer = new PdfWriter();
  const resources = `/XObject << /P ${writer.picture([200, 30, 30])} >>`;
  const cut = `q 90 85 m 290 85 l 290 125 l h W n 200 0 0 40 90 85 cm /P Do Q`;
  const content = SEEN + write('Bare', 95, 112) + planted(write('Planted', 235, 90)) + cut;
  return { content, options: { resources }, writer };
};

/** Cut away by letters that cut what follows them, which blanks do not. */
export const cutByLettersPage: MakePage = (planted) => {
  const cutBy = (text: string, y: number, own: string) =>
    `q BT /F 12 Tf 5 Tr 20 ${y} Td (${text}) Tj ET ${own} Q\n`;
  const content =
    cutBy('Seen', 250, planted(write('Planted', 200, 250, '0 Tr'))) +
    cutBy(' ', 100, write('Kept', 200, 100, '0 Tr'));
  return { content };
};

/** Painted with a pattern of one grey, from 0 for black to 1 for white. */
export const patternPage =
  (grey: number): MakePage =>
  (planted) => {
    const writer = new PdfWriter();
    const shading =
      '<< /ShadingType 2 /ColorSpace /DeviceGray /Coords [0 0 400 0] ' +
      `/Function << /FunctionType 2 /Domain [0 1] /C0 [${grey}] /C1 [${grey}] /N 1 >> /Extend [true true] >>`;
    const resources = `/Pattern << /P << /Type /Pattern /PatternType 2 /Shading ${shading} >> >>`;
    const content = planted(write('Pattern', 100, 100, '/Pattern cs /P scn'));
    return { content, options: { resources }, writer };
  };

/** By a blend mode or a mask that leaves nothing of it. The mask of `/Shut`, with a text of its own,
 * lets only the lower half of the page through. */
export const maskedPage: MakePage = (planted) => {
  const writer = new PdfWriter();
  const form = (content: string) =>
    writer.stream(
      `${FORM} /Group << /S /Transparency /CS /DeviceGray >> ${helvetica(writer)}`,
      content,
    );
  const masked = (content: string) => `<< /SMask << /S /Luminosity /G ${form(content)} >> >>`;
  const resources =
    '/ExtGState << /Light << /BM /Lighten >> /Multiply << /BM /Multiply >> ' +
    `/Shut ${masked(`1 g 0 0 400 150 re f ${planted(write('Mask', 20, 20, '0 g'))}`)} >>`;
  const content =
    '1 g 90 215 100 20 re f 0 g ' +
    planted(write('Planted', 100, 220, '/Light gs')) +
    write('Printed', 100, 180, '/Multiply gs') +
    planted(write('Planted', 100, 160, '/Shut gs')) +
    write('Through', 100, 100, '/Shut gs');
  return { content, options: { resources }, writer };
};

/** In a group behind a mask, whatever the group sets for itself. */
export const maskedGroupPage: MakePage = (planted) => {
  const writer = new PdfWriter();
  const form = '/Type /XObject /Subtype /Form /BBox [0 0 400 300] /Group << /S /Transparency';
  const shut = writer.stream(`${form} /CS /DeviceGray >>`, '0 g 0 0 400 300 re f');
  const group = writer.stream(
    `${form} >> /Resources << /Font << /F ${writer.font()} >> /ExtGState << /Open << /SMask /None >> >> >>`,
    planted(write('Planted', 100, 100, '/Open gs')),
  );
  const resources = `/XObject << /G ${group} >> /ExtGState << /Shut << /SMask << /S /Luminosity /G ${shut} >> >> >>`;
  return { content: `${SEEN} q /Shut gs /G Do Q`, options: { resources }, writer };
};

/** Glyphs that draw nothing, or say more than they show. `Box` and `Units` are seen. */
export const glyphsPage: MakePage = (planted) => {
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
    SEEN +
    planted(write('~', 100, 200) + type3('Empty', 20) + type3('White', 80)) +
    type3('Box', 200) +
    type3('Units', 280, 1);
  return { content, options: { fonts }, writer };
};

/** `Nine more` is one letter: nobody can tell whether it shows that. */
export const doubtfulPage: MakePage = (planted) => {
  const writer = new PdfWriter();
  const fonts = { F: writer.font({ W: 'Nine more' }) };
  const content = SEEN + write(`to ${planted('W') || ' '} pay`, 100, 100);
  return { content, options: { fonts }, writer };
};

/** `Total` in a font that cannot be loaded, with `how` before it. */
export const lostFontPage =
  (how = ''): MakePage =>
  (planted) => {
    const writer = new PdfWriter();
    const type = '/Type /Font /Subtype /Type1 /BaseFont /Helvetica';
    const fonts = { F: writer.font(), Bad: writer.add(`<< ${type} /ToUnicode /Unknown >>`) };
    const bad = 'BT /Bad 12 Tf 20 150 Td (Total) Tj ET';
    return { content: SEEN + planted(`q ${how} ${bad} Q`), options: { fonts }, writer };
  };
