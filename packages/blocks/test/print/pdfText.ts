// The text drawn on the pages of a PDF made with the standard fonts: inflates the content streams
// and reads the shown strings (hex or literal). Enough to check what a PDF says; not a PDF parser.
import { inflateSync } from 'node:zlib';

export function pdfText(pdf: Buffer): string {
  const latin = pdf.toString('latin1');
  const out: string[] = [];
  for (const m of latin.matchAll(/stream\r?\n/g)) {
    const start = (m.index ?? 0) + m[0].length;
    const end = latin.indexOf('endstream', start);
    if (end < 0) continue;
    let body: Buffer;
    try {
      body = inflateSync(pdf.subarray(start, end));
    } catch {
      continue;
    }
    const content = body.toString('latin1');
    for (const line of content.split(/\r?\n/)) {
      if (!/T[Jj]/.test(line)) continue;
      let text = '';
      for (const piece of line.matchAll(/<([0-9a-fA-F]+)>|\(((?:\\.|[^\\)])*)\)/g)) {
        if (piece[1] !== undefined) text += Buffer.from(piece[1], 'hex').toString('latin1');
        else text += (piece[2] ?? '').replace(/\\(.)/g, '$1');
      }
      out.push(text);
    }
  }
  return out.join('\n');
}
