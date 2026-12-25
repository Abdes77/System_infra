import type { CodeFormat } from './types.ts';

/** The formats the reader reads. Nothing else says which formats there are. */
export const SUPPORTED_FORMATS: readonly CodeFormat[] = [
  'qr',
  'data_matrix',
  'code_128',
  'code_39',
  'ean_13',
  'ean_8',
  'pdf417',
];
