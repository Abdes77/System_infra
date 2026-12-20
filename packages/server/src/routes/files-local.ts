// The links of the local object store (design part 3, section 4.5), mounted only while that
// stand-in is the active store: never in production and never with a bucket.
//
// - `PUT /api/files/local/upload/:token`: one upload of the signed object. The token must be an
//   upload token whose HMAC holds, not expired, of the host's tenant; the body must be exactly
//   the signed size (larger: 413), hash to the signed SHA-256 and carry the signed type; a
//   second upload of the same file is `CONFLICT`. The app gives this path alone a body limit of
//   MAX_ATTACHMENT_BYTES (app.ts); the route reads no byte past the signed size.
// - `GET /api/files/local/download/:token`: the object, with the signed type and disposition,
//   `Cache-Control: private, no-store` and `X-Content-Type-Options: nosniff`.
// A refused token answers `FORBIDDEN`, as S3 does for a bad or expired presigned link.
import { createHash } from 'node:crypto';
import type { Context } from 'hono';
import {
  LOCAL_DOWNLOAD_PATH,
  LOCAL_UPLOAD_PATH,
  type LocalLinkFacts,
  localObjectStore,
  ObjectStoreError,
  readLocalToken,
} from '../adapters/object-store.ts';
import type { AppEnv } from '../middleware/context.ts';
import { fail, tooLarge } from '../middleware/errors.ts';
import type { RouteModule } from './types.ts';

type AppContext = Context<AppEnv>;

/** The token's facts when it is valid for `purpose` on this host's tenant; null otherwise. */
function factsOf(c: AppContext, purpose: LocalLinkFacts['purpose']): LocalLinkFacts | null {
  const facts = readLocalToken(c.req.param('token') ?? '', purpose);
  const tenant = c.get('host').tenant;
  if (!facts || !tenant || tenant.id !== facts.tenantId) return null;
  return facts;
}

/** The body, or null as soon as it grows past `max` bytes (nothing more is read). */
async function bodyUpTo(request: Request, max: number): Promise<Uint8Array | null> {
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  return new Uint8Array(Buffer.concat(chunks, size));
}

const invalid = (c: AppContext, path: string, code: string) =>
  fail(c, 'VALIDATION', { issues: [{ path, code }] });

export const filesLocalRoute: RouteModule = {
  name: 'files-local',
  stage: 'host',
  mount(app) {
    // Refuses to mount in production or with a bucket: the routes then do not exist.
    if (!localObjectStore()) return;

    app.put(`${LOCAL_UPLOAD_PATH}:token`, async (c) => {
      const store = localObjectStore();
      if (!store) return fail(c, 'NOT_FOUND');
      const facts = factsOf(c, 'upload');
      if (!facts) return fail(c, 'FORBIDDEN');
      const size = facts.size as number;
      const type = c.req.header('content-type');
      if (type !== undefined && type.trim().toLowerCase() !== facts.contentType) {
        return invalid(c, 'contentType', 'file_type');
      }
      const declared = c.req.header('content-length');
      if (declared !== undefined && Number(declared) > size) return tooLarge(c.get('requestId'));
      const bytes = await bodyUpTo(c.req.raw, size);
      if (!bytes) return tooLarge(c.get('requestId'));
      if (bytes.byteLength !== size) return invalid(c, 'body', 'file_size');
      if (createHash('sha256').update(bytes).digest('hex') !== facts.sha256) {
        return invalid(c, 'body', 'file_hash');
      }
      try {
        await store.writeOnce({
          tenantId: facts.tenantId,
          fileId: facts.fileId,
          contentType: facts.contentType,
          bytes,
        });
      } catch (e) {
        if (e instanceof ObjectStoreError && e.code === 'exists') {
          return fail(c, 'CONFLICT', { reason: 'file_exists' });
        }
        throw e;
      }
      return c.body(null, 200);
    });

    app.get(`${LOCAL_DOWNLOAD_PATH}:token`, async (c) => {
      const store = localObjectStore();
      if (!store) return fail(c, 'NOT_FOUND');
      const facts = factsOf(c, 'download');
      if (!facts) return fail(c, 'FORBIDDEN');
      const bytes = await store.read({ tenantId: facts.tenantId, fileId: facts.fileId });
      if (!bytes) return fail(c, 'NOT_FOUND');
      return new Response(bytes as BodyInit, {
        status: 200,
        headers: {
          'content-type': facts.contentType,
          'content-length': String(bytes.byteLength),
          'content-disposition': facts.disposition as string,
          'cache-control': 'private, no-store',
          'x-content-type-options': 'nosniff',
          'x-request-id': c.get('requestId'),
        },
      });
    });
  },
};
