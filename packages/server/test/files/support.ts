// Helpers of the object-store tests: a fresh folder for the local stand-in, hashes, and a
// presigned URL taken apart.
import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { vi } from 'vitest';

/** Makes the local stand-in the active store, on a folder of its own; answers the folder. */
export function useLocalStore(): string {
  const dir = mkdtempSync(join(tmpdir(), 'erp-objects-'));
  vi.stubEnv('FILES_S3_BUCKET', '');
  vi.stubEnv('FILES_SCAN', 'eicar');
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('APP_ENV', 'test');
  vi.stubEnv('FILES_DIR', dir);
  return dir;
}

/** Makes S3 the active store with fake credentials (presigning needs no network). */
export function useS3Store(bucket = 'erp-files-test'): void {
  vi.stubEnv('FILES_S3_BUCKET', bucket);
  vi.stubEnv('FILES_S3_REGION', 'eu-central-1');
  vi.stubEnv('FILES_S3_ACCESS_KEY_ID', 'AKIAIOSFODNN7EXAMPLE');
  vi.stubEnv('FILES_S3_SECRET_ACCESS_KEY', 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY');
}

export const sha256Hex = (bytes: Uint8Array): string =>
  createHash('sha256').update(bytes).digest('hex');

export const bytesOf = (text: string): Uint8Array => new TextEncoder().encode(text);

/** The query parameters of a URL, decoded. */
export function queryOf(url: string): Record<string, string> {
  return Object.fromEntries(new URL(url).searchParams.entries());
}
