// @erp/print/svg: charts and barcodes as SVG trees, and the one serializer that turns an
// `SvgNode` into text (design part 10, section 4.1).
import type { SvgNode } from '../model.ts';
import { code128Svg } from './code128.ts';
import { qrSvg } from './qr.ts';

export { chartSvg } from './chart.ts';
export { SVG_ATTRIBUTES, SVG_TAGS, svgToString } from './serialize.ts';

/**
 * A barcode as an SVG tree, or null when the value cannot be encoded: empty, for Code 128 a
 * character outside ASCII 32 to 126 or over 80 characters, for QR more than version 10 holds.
 * `heightMm` is the bar height of Code 128 (default 15) and the side of a QR code (default 25).
 */
export function barcodeSvg(input: {
  format: 'code128' | 'qr';
  value: string;
  heightMm?: number;
}): SvgNode | null {
  if (typeof input.value !== 'string' || input.value === '') return null;
  if (input.format === 'code128') return code128Svg(input.value, input.heightMm);
  if (input.format === 'qr') return qrSvg(input.value, input.heightMm);
  return null;
}
