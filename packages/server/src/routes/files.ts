// `GET /api/files/:id`: a stored file of the host's tenant, also before login: a logo or an app
// icon, the only kinds the sign-in page and the install manifest show. A file of another tenant,
// a file of any other kind, an unknown id and an id that is not a uuid are all `404`.
import { getTenantDb } from '@erp/db';
import { readFile, type StoredFile } from '../adapters/files.ts';
import { fail } from '../middleware/errors.ts';
import type { RouteModule } from './types.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The kinds served before sign-in (F-14); every other kind gets a signed-in route of its own. */
export const PUBLIC_FILE_KINDS: readonly string[] = ['logo', 'app_icon'];

/**
 * The answer of a stored file: its bytes with its type and size, cacheable for 5 minutes, never
 * sniffed. The member route and the portal's logo route both answer through this.
 */
export function fileAnswer(file: StoredFile, requestId: string): Response {
  return new Response(file.bytes as BodyInit, {
    status: 200,
    headers: {
      'content-type': file.contentType,
      'content-length': String(file.size),
      'cache-control': 'public, max-age=300',
      'x-content-type-options': 'nosniff',
      'x-request-id': requestId,
    },
  });
}

export const filesRoute: RouteModule = {
  name: 'files',
  stage: 'host',
  mount(app) {
    app.get('/api/files/:id', async (c) => {
      const tenant = c.get('host').tenant;
      const id = c.req.param('id');
      if (!tenant || !UUID.test(id)) return fail(c, 'NOT_FOUND');
      const file = await readFile(getTenantDb(tenant.id), id);
      if (!file || !PUBLIC_FILE_KINDS.includes(file.kind)) return fail(c, 'NOT_FOUND');
      return fileAnswer(file, c.get('requestId'));
    });
  },
};
