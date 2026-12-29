// The download links of the ops store's local stand-in (design part 11, 2.15):
// `GET /api/ops/local/<token>` on the admin host. The admin app mounts it before the staff
// sign-in and the gate, and only while the local stand-in is the active ops store; the handler
// asks again on every request, so in production or with a bucket it answers 404. The token is
// the link itself (an HMAC-SHA-256 of key, expiry and file name with OPS_SIGNING_SECRET): it opens
// exactly its key until it expires; a tampered, expired or unknown token answers 404, as does a
// file that is not there. The file is streamed, never read whole into memory.
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { contentDisposition } from '@erp/server/adapters';
import type { Hono } from 'hono';
import { adminErrorResponse } from '../gate.ts';
import {
  type LocalOpsStore,
  localOpsStore,
  OPS_CONTENT_TYPE,
  OPS_LOCAL_PATH,
} from './ops-store.ts';

export interface OpsLocalRouteOptions {
  /** The local stand-in of a request; default `localOpsStore()` (null in production). */
  store?: () => LocalOpsStore | null;
}

// biome-ignore lint/suspicious/noExplicitAny: the route serves any app whose variables hold `requestId`.
type AnyApp = Hono<any>;

/** Mounts the route on `app` when the stand-in is active; answers whether it did. */
export function mountOpsLocalRoute(app: AnyApp, options: OpsLocalRouteOptions = {}): boolean {
  const storeOf = options.store ?? localOpsStore;
  if (!storeOf()) return false;
  app.get(`${OPS_LOCAL_PATH}:token`, async (c) => {
    const requestId: string | undefined = c.get('requestId');
    const notFound = () => adminErrorResponse('NOT_FOUND', requestId);
    const store = storeOf();
    if (!store) return notFound();
    const link = store.openLink(c.req.param('token') ?? '');
    if (!link) return notFound();
    const path = join(store.dir, link.key);
    let size: number;
    try {
      const s = await stat(path);
      if (!s.isFile()) return notFound();
      size = s.size;
    } catch {
      return notFound();
    }
    const body = Readable.toWeb(createReadStream(path)) as ReadableStream<Uint8Array>;
    return new Response(body, {
      status: 200,
      headers: {
        'content-type': OPS_CONTENT_TYPE,
        'content-length': String(size),
        'content-disposition': contentDisposition('attachment', link.fileName),
        'cache-control': 'private, no-store',
        'x-content-type-options': 'nosniff',
      },
    });
  });
  return true;
}
