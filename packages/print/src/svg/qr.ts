// A QR code as an SVG tree. The encoder is the MIT library `qrcode-generator`, used as
// apps/admin/src/qr.tsx uses it: byte mode, error correction M, the library picks the version
// (refused above version 10) and the mask; a quiet zone of four modules; the dark modules are
// drawn as one `path`. The value goes in as UTF-8: the bytes are turned into a byte string
// here, so the library's global `stringToBytes` is never replaced.
import qrcode from 'qrcode-generator';
import type { SvgNode } from '../model.ts';

export const QR_MAX_VERSION = 10;
/** Bytes that version 10 holds in byte mode at level M. */
export const QR_MAX_BYTES = 213;
export const QR_QUIET_MODULES = 4;

/** The dark modules of the QR code of `value`, row by row, or null when it needs over version 10. */
export function qrMatrix(value: string): boolean[][] | null {
  const bytes = new TextEncoder().encode(value);
  if (bytes.length > QR_MAX_BYTES) return null;
  let byteString = '';
  for (const b of bytes) byteString += String.fromCharCode(b);
  const code = qrcode(0, 'M');
  code.addData(byteString, 'Byte');
  try {
    code.make();
  } catch {
    return null;
  }
  const size = code.getModuleCount();
  if (size > 17 + 4 * QR_MAX_VERSION) return null;
  const rows: boolean[][] = [];
  for (let row = 0; row < size; row++) {
    const line: boolean[] = [];
    for (let col = 0; col < size; col++) line.push(code.isDark(row, col));
    rows.push(line);
  }
  return rows;
}

/** A QR code as an SVG tree `sizeMm` square, or null when the value does not fit version 10. */
export function qrSvg(value: string, sizeMm = 25): SvgNode | null {
  const matrix = qrMatrix(value);
  if (!matrix) return null;
  const side = matrix.length + QR_QUIET_MODULES * 2;
  let d = '';
  matrix.forEach((line, row) => {
    line.forEach((dark, col) => {
      if (dark) d += `M${col + QR_QUIET_MODULES},${row + QR_QUIET_MODULES}h1v1h-1z`;
    });
  });
  const size = Number.isFinite(sizeMm) && sizeMm > 0 ? sizeMm : 25;
  return {
    tag: 'svg',
    attrs: {
      role: 'img',
      viewBox: `0 0 ${side} ${side}`,
      width: `${size}mm`,
      height: `${size}mm`,
      'shape-rendering': 'crispEdges',
    },
    children: [
      { tag: 'title', attrs: {}, text: value },
      { tag: 'rect', attrs: { x: 0, y: 0, width: side, height: side, fill: '#ffffff' } },
      { tag: 'path', attrs: { d, fill: '#000000' } },
    ],
  };
}
