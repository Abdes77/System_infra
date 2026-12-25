// Loaded into a reading process before its entry: the reader of PDFs with both halves of pdf.js. So
// loading them is over when the process says it is ready, and the clock of a page does not count it.
import 'pdfjs-dist/legacy/build/pdf.worker.mjs';
import 'pdfjs-dist/legacy/build/pdf.mjs';
import '../../src/pdf/read-pdf.ts';
