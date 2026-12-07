// `GET /api/files/:id`: a stored file (a logo) of the host's tenant, also before login. A file
// of another tenant, an unknown id and an id that is not a uuid are all `404`.
import { getTenantDb } from '@erp/db';
import { readFile } from '../adapters/files.ts';
import { fail } from '../middleware/errors.ts';
import type { RouteModule } from './types.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const filesRoute: RouteModule = {
  name: 'files',
  stage: 'host',
  mount(app) {
    app.get('/api/files/:id', async (c) => {
      const tenant = c.get('host').tenant;
      const id = c.req.param('id');
      if (!tenant || !UUID.test(id)) return fail(c, 'NOT_FOUND');
      const file = await readFile(getTenantDb(tenant.id), id);
      // Only the logo is public; other kinds get a signed-in route of their own (F-14).
      if (file?.kind !== 'logo') return fail(c, 'NOT_FOUND');
      return new Response(file.bytes as BodyInit, {
        status: 200,
        headers: {
          'content-type': file.contentType,
          'content-length': String(file.size),
          'cache-control': 'public, max-age=300',
          'x-content-type-options': 'nosniff',
          'x-request-id': c.get('requestId'),
        },
      });
    });
  },
};
