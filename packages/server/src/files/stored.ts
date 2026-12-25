// Which rows of `tenant.file_objects` still have bytes that count into the storage limit: the one
// rule behind the daily figure (`usage-sweep.ts`) and the sum of the moment
// (`kept-files/storage.ts`), so the two never count a file differently.
import { UNCHECKABLE_DETAIL } from '@erp/records';

/**
 * SQL, true for a file not deleted whose bytes are kept. A `failed` file loses its bytes, except the
 * one a record keeps because the scanner can never judge it: that one counts like a clean file
 * until its bytes are removed (`deleted_at`). A file still `uploading` is for the caller to decide.
 */
export const KEEPS_BYTES = `deleted_at is null
  and (status <> 'failed' or coalesce(scan_detail, '') = '${UNCHECKABLE_DETAIL}')`;
