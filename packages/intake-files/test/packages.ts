// Loads every npm package of `dependencies` by the static specifier the readers use and calls one
// function of each on a small real sample. Run by `packages.test.ts`, in plain `node`, and as an
// esbuild bundle like the hosted function's: a package that fails in one of them cannot be used.
import assert from 'node:assert/strict';
import chardet from 'chardet';
import { parse as parseCsv } from 'csv-parse/sync';
import { strToU8, zipSync } from 'fflate';
import { fileTypeFromBuffer } from 'file-type';
import iconv from 'iconv-lite';
import { isDateFormat, TOKEN_DURATION, tokenize } from 'numfmt';
import Papa from 'papaparse';
import readWorkbook from 'read-excel-file/universal-single-thread';
import { Parser } from 'saxen';
import VCard from 'vcf';
import yauzl from 'yauzl';

const SHEET_XML =
  '<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t xml:space="preserve"> Name</t></is></c><c r="B1"><v>12.5</v></c></row></sheetData></worksheet>';

const WORKBOOK = zipSync({
  '[Content_Types].xml': strToU8(
    '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
  ),
  '_rels/.rels': strToU8(
    '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
  ),
  'xl/workbook.xml': strToU8(
    '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Clients" sheetId="1" r:id="rId1"/></sheets></workbook>',
  ),
  'xl/_rels/workbook.xml.rels': strToU8(
    '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
  ),
  'xl/worksheets/sheet1.xml': strToU8(SHEET_XML),
});

/** Names and sizes of the entries of an archive, counted while unpacking. */
function unpack(bytes: Uint8Array): Promise<[name: string, size: number][]> {
  return new Promise((resolve, reject) => {
    const out: [string, number][] = [];
    const options = { lazyEntries: true, decodeStrings: false, validateEntrySizes: false };
    yauzl.fromBuffer(Buffer.from(bytes), options, (error, zip) => {
      if (error) return reject(error);
      zip.on('error', reject);
      zip.on('end', () => resolve(out));
      zip.on('entry', (entry) => {
        zip.openReadStream(entry, (failed, stream) => {
          if (failed) return reject(failed);
          let size = 0;
          stream.on('error', reject);
          stream.on('data', (piece: Buffer) => {
            size += piece.length;
          });
          stream.on('end', () => {
            out.push([entry.fileName.toString(), size]);
            zip.readEntry();
          });
        });
      });
      zip.readEntry();
    });
  });
}

/** One trial per package, by the package's name; each throws when the package fails its job. */
export const trials: Record<string, () => void | Promise<void>> = {
  chardet: () => {
    const bytes = iconv.encode('Name;Ort\nJürgen Müller;Köln\nJosé;Zürich\n', 'windows-1252');
    assert.equal(chardet.detect(bytes), 'ISO-8859-1');
  },
  'csv-parse': () => {
    const rows = parseCsv('a;b\r\n"x;1";"p\nq"\ny;a "loose" quote;more\rz', {
      delimiter: ';',
      record_delimiter: ['\r\n', '\n', '\r'],
      relax_quotes: true,
      relax_column_count: true,
    });
    assert.deepEqual(rows, [['a', 'b'], ['x;1', 'p\nq'], ['y', 'a "loose" quote', 'more'], ['z']]);
  },
  fflate: async () => {
    const archive = zipSync({ 'a/b.csv': strToU8('a,b\n1,2\n') });
    assert.deepEqual(await unpack(archive), [['a/b.csv', 8]]);
  },
  'file-type': async () => {
    assert.equal((await fileTypeFromBuffer(WORKBOOK))?.ext, 'xlsx');
  },
  'iconv-lite': () => {
    assert.equal(iconv.decode(Buffer.from([0x4b, 0xf6, 0x6c, 0x6e, 0x80]), 'win1252'), 'Köln€');
  },
  numfmt: () => {
    const isElapsed = (code: string) => tokenize(code).some(({ type }) => type === TOKEN_DURATION);
    for (const code of ['yyyy\\-mm\\-dd', '[$-407]d\\. mmmm;@', 'h:mm AM/PM', '[h]:mm'])
      assert.ok(isDateFormat(code));
    for (const code of [
      'General',
      '0.00" days"',
      '[Red]0.00',
      '0\\h',
      '#,##0 [$MDH-1]',
      '0.0E+00',
      '@',
    ])
      assert.ok(!isDateFormat(code));
    assert.deepEqual(['[h]:mm', '[$-407]h:mm'].map(isElapsed), [true, false]);
  },
  papaparse: () => {
    const options = { delimitersToGuess: [',', ';', '\t', '|'], preview: 10 };
    assert.equal(Papa.parse('a;b;c\n1,5;2;3\n', options).meta.delimiter, ';');
  },
  'read-excel-file': async () => {
    const sheets = await readWorkbook(Buffer.from(WORKBOOK), { trim: false });
    assert.deepEqual(sheets, [{ sheet: 'Clients', data: [[' Name', 12.5]] }]);
  },
  saxen: () => {
    const cells: (string | undefined)[] = [];
    const parser = new Parser();
    parser.on('openTag', (name, getAttrs) => {
      if (name === 'c') cells.push(getAttrs().r);
    });
    parser.parse(SHEET_XML);
    assert.deepEqual(cells, ['A1', 'B1']);
    // Attribute values come undecoded, while `read-excel-file` decodes them.
    const rows: (string | undefined)[][] = [];
    const raw = new Parser();
    raw.on('openTag', (_name, getAttrs, decodeEntities) => {
      const { r = '' } = getAttrs();
      rows.push([r, decodeEntities(r)]);
    });
    raw.parse('<row r="&#51;0"/>');
    assert.deepEqual(rows, [['&#51;0', '30']]);
  },
  vcf: () => {
    const lines = {
      '2.1': 'TEL;HOME;VOICE:+49 30 1',
      '3.0': 'item1.TEL;TYPE=HOME;TYPE=VOICE:+49 30 1',
      '4.0': 'TEL;TYPE="home,voice":+49 30 1',
    };
    for (const [version, tel] of Object.entries(lines)) {
      const text = `BEGIN:VCARD\r\nVERSION:${version}\r\nORG:A\\; B;C\r\n${tel}\r\nEND:VCARD\r\n`;
      const { org, tel: phone } = new VCard().parse(text).data;
      assert.ok(org && phone && !Array.isArray(org) && !Array.isArray(phone));
      assert.equal(org.valueOf(), 'A\\; B;C');
      assert.equal(phone.valueOf(), '+49 30 1');
      assert.ok(phone.is('home') && phone.is('voice'));
    }
  },
  yauzl: async () => {
    const entries = await unpack(WORKBOOK);
    assert.equal(entries.length, 5);
    assert.deepEqual(entries.at(-1), ['xl/worksheets/sheet1.xml', SHEET_XML.length]);
  },
};

for (const trial of Object.values(trials)) await trial();
