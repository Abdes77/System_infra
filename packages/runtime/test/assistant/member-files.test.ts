// @vitest-environment node
// TAS12S03: e-mails and web pages, made ready in the browser as `files.uploadStart` takes them.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { asUpload, prepareFile } from '../../src/assistant/files.ts';

const file = (bytes: string | Uint8Array<ArrayBuffer>, name: string, type = ''): File =>
  new File([bytes], name, { type });
const latin1 = (text: string) => new Uint8Array(Buffer.from(text, 'latin1'));
const bytesOf = async (blob: Blob): Promise<Buffer> => Buffer.from(await blob.arrayBuffer());
/** The text behind the byte order mark, which has to be there. */
async function markedText(blob: Blob): Promise<string> {
  const bytes = await bytesOf(blob);
  expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes.subarray(3));
}

describe('files of a member', () => {
  it('the three kinds', async () => {
    for (const [name, type, contentType] of [
      ['a.eml', '', 'message/rfc822'],
      ['A.EML', 'application/octet-stream', 'message/rfc822'],
      ['page.html', 'text/html', 'text/plain'],
      ['PAGE.HTM', 'text/html', 'text/plain'],
    ] as const) {
      const original = file('Subject: Tack för köket', name, type);
      const expected = { blob: original, name, contentType };
      expect(await asUpload(original)).toEqual(expected);
      const sha256 = createHash('sha256')
        .update(await bytesOf(original))
        .digest('hex');
      expect(await prepareFile(original)).toEqual({ ...expected, sha256 });
    }
    // Any other file goes as it is, and a name of an ending alone gets one the server takes.
    const pdf = file('%PDF-', 'a.pdf', 'application/pdf');
    expect(await asUpload(pdf)).toEqual({
      blob: pdf,
      name: 'a.pdf',
      contentType: 'application/pdf',
    });
    expect((await asUpload(file('x', '.html'))).name).toBe('text.html');
    expect((await asUpload(file('x', '.eml'))).name).toBe('text.eml');
  });

  it('a page in windows-1252', async () => {
    const page = (label: string) => `<html><head>${label}</head><p>Räksmörgås</p></html>`;
    for (const label of [
      '',
      '<meta charset="windows-1252">',
      '<meta charset=utf-8>',
      '<meta charset="utf-16">',
      '<meta charset="no-such-one">',
    ]) {
      const { blob, contentType, name } = await prepareFile(
        file(latin1(page(label)), 'page.html', 'text/html'),
      );
      expect([name, contentType, blob.type]).toEqual(['page.html', 'text/plain', 'text/plain']);
      expect(await markedText(blob), label).toBe(page(label));
    }
    // A page that names other letters is read with them, as a browser does.
    const http = '<meta http-equiv="Content-Type" content="text/html; charset=windows-1256">';
    const arabic = Buffer.concat([latin1(http), Buffer.from([0xe3, 0xd1, 0xcd, 0xc8, 0xc7])]);
    const { blob } = await prepareFile(file(new Uint8Array(arabic), 'page.htm'));
    expect(await markedText(blob)).toBe(`${http}مرحبا`);
  });

  it('a page with a broken byte stays the UTF-8 it is', async () => {
    const broken = (start: string) =>
      new Uint8Array(Buffer.concat([Buffer.from(`${start}<p>Räksmörgås `), Buffer.from([0xc3])]));
    for (const start of ['<meta charset="utf-8">', '<meta charset="no-such-one">', '', '\uFEFF']) {
      const { blob } = await prepareFile(file(broken(start), 'a.html'));
      const said = start.replace('\uFEFF', '');
      expect(await markedText(blob), start).toBe(`${said}<p>Räksmörgås \ufffd`);
    }
  });

  it('only the encoding a browser would find is taken', async () => {
    const cyrillic = Buffer.from([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2]);
    for (const other of [
      '<!-- <meta charset="utf-8"> -->',
      '<!--\n<meta charset="shift_jis">\n-->',
      '<meta charset="no-such-one">',
      '<meta data-charset="shift_jis">',
    ]) {
      const start = `${other}<meta charset="windows-1251">`;
      const page = new Uint8Array(Buffer.concat([latin1(start), cyrillic]));
      const { blob } = await prepareFile(file(page, 'a.html'));
      expect(await markedText(blob)).toBe(`${start}Привет`);
    }
  });

  it('a page in ISO-2022-JP, whose bytes are all ASCII, is written as UTF-8', async () => {
    const start = '<meta charset="iso-2022-jp"><p>';
    const page = latin1(`${start}\x1b$B$3$s$K$A$O\x1b(B`);
    const { blob } = await prepareFile(file(page, 'a.html'));
    expect(await markedText(blob)).toBe(`${start}こんにちは`);
    // Without such letters it is UTF-8 already.
    const plain = file(`${start}Hello`, 'a.html');
    expect((await prepareFile(plain)).blob).toBe(plain);
  });

  it('a page in UTF-16 gets the mark, one in UTF-8 stays as it is', async () => {
    const utf16 = new Uint8Array(Buffer.from('\uFEFF<p>Räk</p>', 'utf16le'));
    expect(await markedText((await prepareFile(file(utf16, 'a.html'))).blob)).toBe('<p>Räk</p>');
    const utf8 = file('<meta charset="iso-8859-1"><p>Räk</p>', 'a.html');
    expect((await prepareFile(utf8)).blob).toBe(utf8);
  });

  it('a mail with 8-bit bytes is untouched', async () => {
    const original = file(latin1('Subject: Tack för köket\r\n\r\nHej då\r\n'), 'old.eml');
    const { blob, contentType } = await prepareFile(original);
    expect(blob).toBe(original);
    expect(contentType).toBe('message/rfc822');
  });
});
