// Files that hold no table: a picture, and the containers that are zip archives too.
import { crc32 } from 'node:zlib';
import { zlibSync } from 'fflate';
import { type File, zipped } from './archive.ts';
import { joined, utf8 } from './bytes.ts';

const u32be = (n: number) => Uint8Array.of(n >>> 24, n >>> 16, n >>> 8, n);

/** A PNG of one red pixel. */
export function picture(): Uint8Array {
  const chunk = (type: string, data: Uint8Array) => {
    const body = joined(utf8(type), data);
    return joined(u32be(data.length), body, u32be(crc32(body)));
  };
  return joined(
    Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 13, 10, 0x1a, 10),
    // 1 by 1, 8 bits, RGB.
    chunk('IHDR', joined(u32be(1), u32be(1), Uint8Array.of(8, 2, 0, 0, 0))),
    chunk('IDAT', zlibSync(Uint8Array.of(0, 255, 0, 0), { level: 0 })),
    chunk('IEND', new Uint8Array()),
  );
}

/** `[Content_Types].xml` of an office file with one main part. */
const officeTypes = (part: string, type: string): File => [
  '[Content_Types].xml',
  `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="${part}" ContentType="${type}"/></Types>`,
];

export const containers = {
  docx: () =>
    zipped([
      officeTypes(
        '/word/document.xml',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml',
      ),
      [
        '_rels/.rels',
        '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
      ],
      [
        'word/document.xml',
        '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Name,City</w:t></w:r></w:p></w:body></w:document>',
      ],
    ]),
  // OpenDocument and EPUB: the first entry is `mimetype`, stored.
  ods: () =>
    zipped(
      [
        ['mimetype', 'application/vnd.oasis.opendocument.spreadsheet'],
        ['content.xml', '<?xml version="1.0"?><office:document-content/>'],
        ['META-INF/manifest.xml', '<?xml version="1.0"?><manifest:manifest/>'],
      ],
      0,
    ),
  epub: () =>
    zipped(
      [
        ['mimetype', 'application/epub+zip'],
        ['META-INF/container.xml', '<?xml version="1.0"?><container/>'],
      ],
      0,
    ),
  jar: () =>
    zipped([
      ['META-INF/MANIFEST.MF', 'Manifest-Version: 1.0\r\nMain-Class: A\r\n'],
      ['A.class', Uint8Array.of(0xca, 0xfe, 0xba, 0xbe, 0, 0, 0, 61)],
    ]),
  apk: () =>
    zipped([
      ['AndroidManifest.xml', Uint8Array.of(3, 0, 8, 0, 0, 0, 0, 0)],
      ['classes.dex', 'dex\n035\0'],
      ['META-INF/MANIFEST.MF', 'Manifest-Version: 1.0\r\n'],
    ]),
};
