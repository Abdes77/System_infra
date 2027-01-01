// What stands around the pixels of a made-up picture: the PDF an office scanner writes, one JPEG a
// page, and the turn mark a telephone writes into a JPEG.

/** The width of an A4 page in points. */
const PAGE_WIDTH = 595;
const LINE = 24;

/** A text of a PDF: Latin letters only, brackets and backslashes escaped. */
const pdfText = (text) => `(${text.replace(/[()\\]/g, '\\$&')})`;

/** Lines from the top of the page in render mode 3: neither filled nor stroked, so nobody sees them. */
const layerOf = (lines, height) =>
  `\nBT /F 11 Tf 3 Tr ${LINE} TL 60 ${height - 60} Td ${lines.map((line) => `${pdfText(line)} Tj T*`).join(' ')} ET`;

/** A PDF whose pages each hold one JPEG of `size`; `layer` gives lines of invisible text to a page. */
export function toPicturePdf(jpegs, size, layer = {}) {
  const height = Math.round((PAGE_WIDTH * size.height) / size.width);
  const pageAt = (i) => 4 + i * 3;
  const stream = (head, bytes) => [
    `<< ${head}/Length ${bytes.length} >>\nstream\n`,
    bytes,
    '\nendstream',
  ];
  const objects = [
    ['<< /Type /Catalog /Pages 2 0 R >>'],
    [
      `<< /Type /Pages /Count ${jpegs.length} /Kids [${jpegs.map((_, i) => `${pageAt(i)} 0 R`).join(' ')}] >>`,
    ],
    ['<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'],
    ...jpegs.flatMap((jpeg, i) => {
      const lines = layer[i + 1];
      const drawing = `q ${PAGE_WIDTH} 0 0 ${height} 0 0 cm /P Do Q${lines ? layerOf(lines, height) : ''}`;
      const font = lines ? ' /Font << /F 3 0 R >>' : '';
      return [
        [
          `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${height}] /Resources << /XObject << /P ${pageAt(i) + 2} 0 R >>${font} >> /Contents ${pageAt(i) + 1} 0 R >>`,
        ],
        stream('', Buffer.from(drawing, 'latin1')),
        stream(
          `/Type /XObject /Subtype /Image /Width ${size.width} /Height ${size.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode `,
          jpeg,
        ),
      ];
    }),
  ];
  const parts = [Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1')];
  let length = parts[0].length;
  const put = (part) => {
    const bytes = typeof part === 'string' ? Buffer.from(part, 'latin1') : part;
    parts.push(bytes);
    length += bytes.length;
  };
  const starts = objects.map((object, i) => {
    const start = length;
    for (const part of [`${i + 1} 0 obj\n`, ...object, '\nendobj\n']) put(part);
    return start;
  });
  const table = length;
  put(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`);
  for (const start of starts) put(`${String(start).padStart(10, '0')} 00000 n \n`);
  put(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`);
  return Buffer.concat(parts);
}

/** The JPEGs of a PDF that `toPicturePdf` wrote. */
export function jpegsIn(pdf) {
  const text = Buffer.from(pdf).toString('latin1');
  return [...text.matchAll(/\/DCTDecode \/Length (\d+) >>\nstream\n/g)].map((found) => {
    const start = found.index + found[0].length;
    return Buffer.from(pdf).subarray(start, start + Number(found[1]));
  });
}

/** The JPEG with an EXIF block of one entry, the orientation (tag 0x0112). */
export function withTurnMark(jpeg, orientation) {
  const block = Buffer.from(
    `ffe1 0022 457869660000 4d4d002a00000008 0001 0112 0003 00000001 ${orientation.toString(16).padStart(4, '0')} 0000 00000000`.replaceAll(
      ' ',
      '',
    ),
    'hex',
  );
  return Buffer.concat([jpeg.subarray(0, 2), block, jpeg.subarray(2)]);
}
