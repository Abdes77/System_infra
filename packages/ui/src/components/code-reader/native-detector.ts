// The browser's own reader, where there is one (Chrome on Android and macOS; not Firefox).
import type { CodeFormat, FoundCode, OpenDetector } from './types.ts';

/** The browser's `BarcodeDetector`, which the types of TypeScript do not have. */
interface NativeReader {
  detect(frame: ImageBitmap): Promise<{ rawValue: string; format: string }[]>;
}
interface NativeReaders {
  new (options: { formats: string[] }): NativeReader;
  getSupportedFormats(): Promise<string[]>;
}

const NATIVE_NAMES: Record<CodeFormat, string> = {
  qr: 'qr_code',
  data_matrix: 'data_matrix',
  code_128: 'code_128',
  code_39: 'code_39',
  ean_13: 'ean_13',
  ean_8: 'ean_8',
  pdf417: 'pdf417',
};

export const openNativeDetector: OpenDetector = async (formats) => {
  const Reader = (globalThis as { BarcodeDetector?: NativeReaders }).BarcodeDetector;
  if (!Reader) return null;
  const known = await Reader.getSupportedFormats();
  if (!formats.every((format) => known.includes(NATIVE_NAMES[format]))) return null;
  const reader = new Reader({ formats: formats.map((format) => NATIVE_NAMES[format]) });
  return {
    async detect(frame) {
      const read = await reader.detect(frame);
      frame.close();
      const codes: FoundCode[] = [];
      for (const { rawValue, format } of read) {
        const own = formats.find((one) => NATIVE_NAMES[one] === format);
        if (own) codes.push({ text: rawValue, format: own });
      }
      return codes;
    },
    close() {
      // It holds nothing.
    },
  };
};
