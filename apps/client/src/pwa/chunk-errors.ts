// A file of the build that cannot be loaded means the build changed under the open page or the
// network failed: the refresh prompt asks for a reload. Vite reports a failed preload as
// `vite:preloadError` (api.ts); this covers a dynamic import that fails without it.
import { emitAppEvent } from '../api';

const FAILED_IMPORT =
  /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|is not a valid JavaScript MIME type/i;

/**
 * True for the error a failed dynamic import throws. The last form is Safari's, when a page comes in place of
 * the file, as the sign-in page of a public network does.
 */
export function isChunkLoadError(error: unknown): boolean {
  return FAILED_IMPORT.test(error instanceof Error ? error.message : String(error ?? ''));
}

export function watchChunkErrors(): void {
  window.addEventListener('unhandledrejection', (event) => {
    if (isChunkLoadError(event.reason)) emitAppEvent('refresh-required');
  });
}
